import type { WebSocket } from 'ws';
import {
  WireChannel,
  WorkerSubType,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  randomHex,
  type CompileResult,
  type LatexCompiler,
  type WorkerJobPayload,
  type WorkerJobResult,
} from '@texmesh/protocol';
import type { LatexCompileRunner } from './runner.js';

interface ConnectedWorker {
  nodeId: string;
  ws: WebSocket;
  maxJobs: number;
  activeJobs: number;
  cachedProjects: Set<string>;
}

interface PendingRemoteJob {
  workerNodeId: string;
  resolve: (res: WorkerJobResult) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class CompileBroker {
  private readonly selfNodeId: string;
  private readonly selfHasTexlive: () => boolean;
  private readonly runner: LatexCompileRunner;
  private readonly getLeaderPublicUrl: () => string;
  private readonly maxLocalConcurrent: number;
  private readonly workers = new Map<string, ConnectedWorker>();
  private readonly pendingJobs = new Map<string, PendingRemoteJob>();
  private readonly activeJobTokens = new Map<string, { projectId: string; expiresAt: number }>();
  private localActiveJobs = 0;

  constructor(options: {
    selfNodeId: string;
    selfHasTexlive: () => boolean;
    runner: LatexCompileRunner;
    getLeaderPublicUrl: () => string;
    maxLocalConcurrent: number;
  }) {
    this.selfNodeId = options.selfNodeId;
    this.selfHasTexlive = options.selfHasTexlive;
    this.runner = options.runner;
    this.getLeaderPublicUrl = options.getLeaderPublicUrl;
    this.maxLocalConcurrent = options.maxLocalConcurrent;
  }

  public getActiveLocalJobs(): number {
    return this.localActiveJobs;
  }

  public getConnectedWorkerIds(): string[] {
    return Array.from(this.workers.keys());
  }

  public validateJobToken(token: string): boolean {
    const entry = this.activeJobTokens.get(token);
    if (!entry) return false;
    if (entry.expiresAt < Date.now()) {
      this.activeJobTokens.delete(token);
      return false;
    }
    return true;
  }

  public attachWorkerSocket(nodeId: string, ws: WebSocket, maxJobs: number = 2): void {
    const existing = this.workers.get(nodeId);
    if (existing && existing.ws !== ws) {
      try {
        existing.ws.close(1000, 'replaced');
      } catch {}
    }

    const worker: ConnectedWorker = {
      nodeId,
      ws,
      maxJobs: Math.max(1, maxJobs),
      activeJobs: 0,
      cachedProjects: new Set(),
    };
    this.workers.set(nodeId, worker);

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      try {
        const frame = decodeWireFrame(bytes);
        if (frame.channel !== WireChannel.WORKER_RPC) return;

        if (frame.subType === WorkerSubType.REGISTER) {
          const info = decodeJsonPayload<{ maxJobs?: number }>(frame.payload);
          if (info.maxJobs) worker.maxJobs = Math.max(1, info.maxJobs);
          return;
        }

        if (frame.subType === WorkerSubType.JOB_RESULT) {
          const result = decodeJsonPayload<WorkerJobResult>(frame.payload);
          const pending = this.pendingJobs.get(result.jobId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingJobs.delete(result.jobId);
            worker.activeJobs = Math.max(0, worker.activeJobs - 1);
            pending.resolve(result);
          }
        }
      } catch {}
    });

    const cleanup = () => {
      if (this.workers.get(nodeId) === worker) {
        this.workers.delete(nodeId);
      }
      for (const [jobId, pending] of this.pendingJobs.entries()) {
        if (pending.workerNodeId === nodeId) {
          clearTimeout(pending.timer);
          this.pendingJobs.delete(jobId);
          pending.reject(new Error(`Compile Worker '${nodeId}' desconectado durante el trabajo`));
        }
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  }

  public async executeCompile(input: {
    projectId: string;
    mainFile: string;
    compiler: LatexCompiler;
    forceFull: boolean;
    docs: Record<string, string>;
    blobs: Record<string, string>;
    preferLocalOwn: boolean;
    timeoutMs: number;
  }): Promise<CompileResult> {
    const jobId = `job_${randomHex(8)}`;

    // 1. Si el nodo tiene TeXLive local y el usuario pide compilación propia (o no hay workers remotos)
    const worker = this.selectWorker(input.projectId);
    const canRunLocal = this.selfHasTexlive() && this.localActiveJobs < this.maxLocalConcurrent;

    if ((input.preferLocalOwn && canRunLocal) || (!worker && canRunLocal)) {
      this.localActiveJobs++;
      try {
        const res = await this.runner.compile({
          projectId: input.projectId,
          mainFile: input.mainFile,
          compiler: input.compiler,
          docs: input.docs,
          blobs: input.blobs,
          forceFull: input.forceFull,
          isSharedJob: !input.preferLocalOwn,
        });
        return {
          jobId,
          projectId: input.projectId,
          status: res.status,
          compiler: input.compiler,
          mainFile: input.mainFile,
          executedOnNodeId: this.selfNodeId,
          delegated: false,
          pdfBlobHash: res.pdfBlobHash,
          synctexBlobHash: res.synctexBlobHash,
          logText: res.logText,
          logTruncated: res.logTruncated,
          durationMs: res.durationMs,
          createdAt: Date.now(),
        };
      } finally {
        this.localActiveJobs = Math.max(0, this.localActiveJobs - 1);
      }
    }

    // 2. Delegar a un Compile Worker conectado
    if (worker) {
      const jobToken = `jt_${randomHex(16)}`;
      this.activeJobTokens.set(jobToken, {
        projectId: input.projectId,
        expiresAt: Date.now() + input.timeoutMs + 30_000,
      });

      const payload: WorkerJobPayload = {
        jobId,
        projectId: input.projectId,
        mainFile: input.mainFile,
        compiler: input.compiler,
        forceFull: input.forceFull,
        docs: input.docs,
        blobs: input.blobs,
        leaderBaseUrl: this.getLeaderPublicUrl(),
        jobToken,
      };

      try {
        const res = await this.dispatchToWorker(worker, payload, input.timeoutMs + 15_000);
        worker.cachedProjects.add(input.projectId);
        return {
          jobId,
          projectId: input.projectId,
          status: res.status,
          compiler: input.compiler,
          mainFile: input.mainFile,
          executedOnNodeId: worker.nodeId,
          delegated: true,
          pdfBlobHash: res.pdfBlobHash,
          synctexBlobHash: res.synctexBlobHash,
          logText: res.logText,
          logTruncated: res.logTruncated,
          durationMs: res.durationMs,
          createdAt: Date.now(),
        };
      } finally {
        this.activeJobTokens.delete(jobToken);
      }
    }

    return {
      jobId,
      projectId: input.projectId,
      status: 'error',
      compiler: input.compiler,
      mainFile: input.mainFile,
      executedOnNodeId: this.selfNodeId,
      delegated: false,
      logText:
        '[TeXMesh Compile] No hay ningún compilador LaTeX disponible (ni en este nodo ni en Compile Workers conectados).',
      logTruncated: false,
      durationMs: 0,
      createdAt: Date.now(),
    };
  }

  private selectWorker(projectId: string): ConnectedWorker | null {
    const candidates = Array.from(this.workers.values()).filter(
      (w) => w.ws.readyState === 1 && w.activeJobs < w.maxJobs
    );
    if (candidates.length === 0) return null;

    // Priorizar afinidad de caché por projectId, luego menor carga activa
    candidates.sort((a, b) => {
      const aCached = a.cachedProjects.has(projectId) ? 0 : 1;
      const bCached = b.cachedProjects.has(projectId) ? 0 : 1;
      if (aCached !== bCached) return aCached - bCached;
      return a.activeJobs - b.activeJobs;
    });
    return candidates[0] ?? null;
  }

  private dispatchToWorker(
    worker: ConnectedWorker,
    payload: WorkerJobPayload,
    timeoutMs: number
  ): Promise<WorkerJobResult> {
    worker.activeJobs++;
    return new Promise<WorkerJobResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingJobs.delete(payload.jobId);
        worker.activeJobs = Math.max(0, worker.activeJobs - 1);
        reject(new Error(`Timeout esperando resultado del Compile Worker '${worker.nodeId}'`));
      }, timeoutMs);
      timer.unref();

      this.pendingJobs.set(payload.jobId, {
        workerNodeId: worker.nodeId,
        resolve,
        reject,
        timer,
      });

      worker.ws.send(
        encodeWireFrame({
          channel: WireChannel.WORKER_RPC,
          subType: WorkerSubType.JOB_DISPATCH,
          scope: payload.jobId,
          payload: encodeJsonPayload(payload),
        })
      );
    });
  }

  public close(): void {
    for (const pending of this.pendingJobs.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('CompileBroker cerrado'));
    }
    this.pendingJobs.clear();
    for (const w of this.workers.values()) {
      try {
        w.ws.close(1001, 'broker shutdown');
      } catch {}
    }
    this.workers.clear();
  }
}
