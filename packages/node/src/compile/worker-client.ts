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
import type { LatexCompileRunner } from './runner.js';

export class CompileWorkerClient {
  private readonly nodeId: string;
  private readonly authToken: string;
  private readonly maxJobs: number;
  private readonly cas: CasBlobStore;
  private readonly runner: LatexCompileRunner;

  private ws: WebSocket | null = null;
  private targetLeaderUrl: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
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
    const wsBase = this.targetLeaderUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const url = `${wsBase}/ws/worker?nodeId=${encodeURIComponent(this.nodeId)}&token=${encodeURIComponent(this.authToken)}`;

    const ws = new WebSocket(url);
    this.ws = ws;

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
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      try {
        const frame = decodeWireFrame(bytes);
        if (frame.channel === WireChannel.WORKER_RPC && frame.subType === WorkerSubType.JOB_DISPATCH) {
          const job = decodeJsonPayload<WorkerJobPayload>(frame.payload);
          void this.handleJob(ws, job);
        }
      } catch {}
    });

    const scheduleReconnect = () => {
      if (this.ws === ws) this.ws = null;
      if (this.stopped || !this.targetLeaderUrl) return;
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.openSocket(), 2000);
      this.reconnectTimer.unref();
    };

    ws.on('close', scheduleReconnect);
    ws.on('error', scheduleReconnect);
  }

  private async handleJob(ws: WebSocket, job: WorkerJobPayload): Promise<void> {
    try {
      const headers = { 'X-TexMesh-Job-Token': job.jobToken };

      // 1. Descargar blobs faltantes desde el Líder por HTTP binario
      for (const blobHash of Object.values(job.blobs)) {
        if (!this.cas.has(blobHash)) {
          const res = await fetch(`${job.leaderBaseUrl}/api/blobs/${blobHash}`, { headers });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            await this.cas.putVerified(blobHash, bytes);
          }
        }
      }

      // 2. Compilar en sandbox OBLIGATORIO (isSharedJob: true)
      const out = await this.runner.compile({
        projectId: job.projectId,
        mainFile: job.mainFile,
        compiler: job.compiler,
        docs: job.docs,
        blobs: job.blobs,
        forceFull: job.forceFull,
        isSharedJob: true,
      });

      // 3. Subir PDF y SyncTeX resultantes al CAS del Líder
      if (out.pdfBlobHash) {
        const pdfBytes = this.cas.get(out.pdfBlobHash);
        if (pdfBytes) {
          await fetch(`${job.leaderBaseUrl}/api/blobs/${out.pdfBlobHash}`, {
            method: 'PUT',
            headers: { ...headers, 'Content-Type': 'application/octet-stream' },
            body: Buffer.from(pdfBytes),
          });
        }
      }
      if (out.synctexBlobHash) {
        const stBytes = this.cas.get(out.synctexBlobHash);
        if (stBytes) {
          await fetch(`${job.leaderBaseUrl}/api/blobs/${out.synctexBlobHash}`, {
            method: 'PUT',
            headers: { ...headers, 'Content-Type': 'application/octet-stream' },
            body: Buffer.from(stBytes),
          });
        }
      }

      const result: WorkerJobResult = {
        jobId: job.jobId,
        status: out.status,
        pdfBlobHash: out.pdfBlobHash,
        synctexBlobHash: out.synctexBlobHash,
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
