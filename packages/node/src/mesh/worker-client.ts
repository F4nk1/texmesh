import WebSocket from 'ws';
import {
  WireChannel,
  WorkerSubType,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  type WorkerJobPayload,
  type WorkerJobResult,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../blobs/cas.js';
import type { LatexCompileRunner } from '../compile/runner.js';
import { formatErr, logger } from '../logger.js';
import { attachClientWsKeepalive } from './ws-keepalive.js';

export class CompileWorkerClient {
  private readonly nodeId: string;
  private readonly authToken: string;
  private readonly maxJobs: number;
  private readonly cas: CasBlobStore;
  private readonly runner: LatexCompileRunner;

  private ws: WebSocket | null = null;
  private targetLeaderUrl: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopKeepalive: (() => void) | null = null;
  private stopped = false;

  constructor(options: {
    nodeId: string;
    authToken: string;
    maxJobs: number;
    cas: CasBlobStore;
    runner: LatexCompileRunner;
  }) {
    this.nodeId = options.nodeId;
    this.authToken = options.authToken;
    this.maxJobs = options.maxJobs;
    this.cas = options.cas;
    this.runner = options.runner;
  }

  public connectToLeader(leaderUrl: string): void {
    const normalized = leaderUrl.replace(/\/+$/, '');
    if (this.targetLeaderUrl === normalized && this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    this.disconnect();
    this.stopped = false;
    this.targetLeaderUrl = normalized;
    this.openSocket();
  }

  public disconnect(): void {
    this.stopped = true;
    this.targetLeaderUrl = null;
    if (this.stopKeepalive) {
      this.stopKeepalive();
      this.stopKeepalive = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'worker disconnect');
      } catch {}
      this.ws = null;
    }
  }

  private openSocket(): void {
    if (this.stopped || !this.targetLeaderUrl) return;
    const leaderUrl = this.targetLeaderUrl;
    const wsBase = leaderUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const url = `${wsBase}/ws/worker?nodeId=${encodeURIComponent(this.nodeId)}&token=${encodeURIComponent(this.authToken)}`;

    const ws = new WebSocket(url);
    this.ws = ws;
    this.stopKeepalive = attachClientWsKeepalive(ws);

    ws.on('open', () => {
      ws.send(
        encodeWireFrame({
          channel: WireChannel.WORKER_RPC,
          subType: WorkerSubType.REGISTER,
          scope: this.nodeId,
          payload: encodeJsonPayload({ maxJobs: this.maxJobs }),
        })
      );
    });

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const bytes =
        data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      try {
        const frame = decodeWireFrame(bytes);
        if (frame.channel !== WireChannel.WORKER_RPC) return;
        if (frame.subType === WorkerSubType.JOB_DISPATCH) {
          const job = decodeJsonPayload<WorkerJobPayload>(frame.payload);
          void this.handleJob(ws, job);
        } else if (frame.subType === WorkerSubType.JOB_CANCEL) {
          const cancelInfo = decodeJsonPayload<{ jobId?: string; projectId?: string }>(frame.payload);
          if (cancelInfo.jobId) this.runner.abortJob(cancelInfo.jobId);
          else if (cancelInfo.projectId) this.runner.abortProjectCompiles(cancelInfo.projectId);
        }
      } catch (err) {
        logger.warn('worker', `Error procesando mensaje RPC del líder: ${formatErr(err)}`);
      }
    });

    const scheduleReconnect = () => {
      if (this.ws === ws) this.ws = null;
      if (this.stopped || !this.targetLeaderUrl) return;
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.openSocket(), 2000);
      this.reconnectTimer.unref();
    };

    ws.on('close', scheduleReconnect);
    ws.on('error', (err) => {
      logger.warn('worker', `Error en socket de worker hacia ${leaderUrl}: ${formatErr(err)}`);
      scheduleReconnect();
    });
  }

  private async uploadBlobToLeader(
    leaderBaseUrl: string,
    hash: string,
    headers: Record<string, string>
  ): Promise<void> {
    const bytes = this.cas.get(hash);
    if (!bytes) return;
    await fetch(`${leaderBaseUrl}/api/blobs/${hash}`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(bytes),
      signal: AbortSignal.timeout(30_000),
    });
  }

  private async handleJob(ws: WebSocket, job: WorkerJobPayload): Promise<void> {
    try {
      const headers = { 'X-TexMesh-Job-Token': job.jobToken };

      for (const blobHash of Object.values(job.blobs)) {
        if (!this.cas.has(blobHash)) {
          const res = await fetch(`${job.leaderBaseUrl}/api/blobs/${blobHash}`, {
            headers,
            signal: AbortSignal.timeout(30_000),
          });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            await this.cas.putVerified(blobHash, bytes);
          }
        }
      }

      const out = await this.runner.compile({
        jobId: job.jobId,
        projectId: job.projectId,
        mainFile: job.mainFile,
        compiler: job.compiler,
        docs: job.docs,
        blobs: job.blobs,
        forceFull: job.forceFull,
        draft: job.draft,
        stopOnFirstError: job.stopOnFirstError,
        isSharedJob: true,
      });

      const hashesToUpload = new Set<string>();
      if (out.pdfBlobHash) hashesToUpload.add(out.pdfBlobHash);
      if (out.synctexBlobHash) hashesToUpload.add(out.synctexBlobHash);
      for (const f of out.outputFiles ?? []) {
        hashesToUpload.add(f.blobHash);
      }
      for (const hash of hashesToUpload) {
        await this.uploadBlobToLeader(job.leaderBaseUrl, hash, headers);
      }

      const result: WorkerJobResult = {
        jobId: job.jobId,
        status: out.status,
        stopped: out.stopped,
        pdfBlobHash: out.pdfBlobHash,
        synctexBlobHash: out.synctexBlobHash,
        outputFiles: out.outputFiles,
        logText: out.logText,
        logTruncated: out.logTruncated,
        durationMs: out.durationMs,
      };

      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          encodeWireFrame({
            channel: WireChannel.WORKER_RPC,
            subType: WorkerSubType.JOB_RESULT,
            scope: job.jobId,
            payload: encodeJsonPayload(result),
          })
        );
      }
    } catch (err) {
      logger.warn('worker', `Fallo ejecutando job ${job.jobId}: ${formatErr(err)}`);
      const result: WorkerJobResult = {
        jobId: job.jobId,
        status: 'error',
        logText: err instanceof Error ? err.message : String(err),
        logTruncated: false,
        durationMs: 0,
      };
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          encodeWireFrame({
            channel: WireChannel.WORKER_RPC,
            subType: WorkerSubType.JOB_RESULT,
            scope: job.jobId,
            payload: encodeJsonPayload(result),
          })
        );
      }
    }
  }
}
