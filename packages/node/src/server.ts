import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
import { WebSocketServer } from 'ws';
import { localizeApiError, randomHex, resolveAcceptLocale } from '@texmesh/protocol';
import { CasBlobStore } from './blobs/cas.js';
import { CompileBroker } from './compile/broker.js';
import { LatexCompileRunner, UnsafePathError } from './compile/runner.js';
import { detectLocalTexlive, loadNodeConfigFromEnv, type NodeConfig } from './config.js';
import { NodeStore } from './db/store.js';
import { gcOrphanBlobs, type BlobGcResult } from './features/blobs/gc.js';
import { MAX_BLOB_BYTES, registerBlobRoutes } from './features/blobs/routes.js';
import { registerCompileRoutes } from './features/compile/routes.js';
import { registerDocumentRoutes } from './features/documents/routes.js';
import { registerHistoryRoutes } from './features/history/routes.js';
import { registerZipRoutes } from './features/zip/routes.js';
import { formatErr, logger } from './logger.js';
import { registerOfflineSyncRoutes } from './mesh/offline-sync.js';
import { ReplicaClient } from './mesh/replica-client.js';
import { ReplicaHub } from './mesh/replica-hub.js';
import { ClusterRoleManager } from './mesh/role-manager.js';
import { CompileWorkerClient } from './mesh/worker-client.js';
import { attachServerWsKeepalive } from './mesh/ws-keepalive.js';
import { createNodeAuthHelpers, NodeHttpError, type NodeAuthHelpers } from './middleware/auth.js';
import { YjsHub } from './sync/yjs-hub.js';

export { MAX_BLOB_BYTES };

function buildCorsOrigin(allowedOrigins?: string[]) {
  if (!allowedOrigins || allowedOrigins.length === 0) return '*';
  const allowSet = new Set(allowedOrigins.map((o) => o.replace(/\/+$/, '')));
  return (origin: string) => {
    if (!origin) return '*';
    const clean = origin.replace(/\/+$/, '');
    if (allowSet.has(clean)) return origin;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return origin;
    return '';
  };
}

export class TexMeshNodeServer {
  public readonly config: NodeConfig;
  public readonly store: NodeStore;
  public readonly cas: CasBlobStore;
  public readonly hub: YjsHub;
  public readonly runner: LatexCompileRunner;
  public readonly broker: CompileBroker;
  public readonly replicaClient: ReplicaClient;
  public readonly workerClient: CompileWorkerClient;
  public readonly roleManager: ClusterRoleManager;

  private readonly hasTexlive: boolean;
  private readonly auth: NodeAuthHelpers;
  private readonly replicaHub: ReplicaHub;
  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private stopWsKeepalive: (() => void) | null = null;
  private gcTimer: ReturnType<typeof setInterval> | null = null;
  private boundPort = 0;

  constructor(overrides: Partial<NodeConfig> = {}) {
    this.config = loadNodeConfigFromEnv(overrides);
    fs.mkdirSync(this.config.dataDir, { recursive: true });

    const caps = detectLocalTexlive();
    this.hasTexlive =
      this.config.forceHasTexlive !== undefined
        ? this.config.forceHasTexlive
        : caps.hasPdflatex || caps.hasXelatex || caps.hasLualatex || caps.hasLatexmk;

    this.store = new NodeStore(path.join(this.config.dataDir, 'node.db'));
    this.cas = new CasBlobStore(path.join(this.config.dataDir, 'blobs'));
    this.hub = new YjsHub(this.store, { flushIntervalMs: this.config.flushIntervalMs });

    this.runner = new LatexCompileRunner({
      workRoot: path.join(this.config.dataDir, 'work'),
      cas: this.cas,
      sandboxDriver: this.config.sandboxDriver,
      dockerTexliveImage: this.config.dockerTexliveImage,
      timeoutMs: this.config.compileTimeoutMs,
      allowLocalFallbackForTests: this.config.allowLocalFallbackForTests,
    });

    this.broker = new CompileBroker({
      selfNodeId: this.config.nodeId,
      selfHasTexlive: () => this.hasTexlive,
      runner: this.runner,
      getLeaderPublicUrl: () => this.getPublicUrl(),
      maxLocalConcurrent: this.config.maxConcurrentCompiles,
    });

    this.replicaClient = new ReplicaClient({
      nodeId: this.config.nodeId,
      edgeUrl: this.config.edgeUrl,
      authToken: this.config.authToken,
      store: this.store,
      cas: this.cas,
      hub: this.hub,
    });

    this.workerClient = new CompileWorkerClient({
      nodeId: this.config.nodeId,
      authToken: this.config.authToken,
      maxJobs: this.config.maxConcurrentCompiles,
      cas: this.cas,
      runner: this.runner,
    });

    this.roleManager = new ClusterRoleManager({
      config: this.config,
      store: this.store,
      getHasTexlive: () => this.hasTexlive,
      getActiveJobs: () => this.broker.getActiveLocalJobs(),
      replicaClient: this.replicaClient,
      workerClient: this.workerClient,
    });

    this.auth = createNodeAuthHelpers({
      config: this.config,
      store: this.store,
      hub: this.hub,
      broker: this.broker,
      roleManager: this.roleManager,
    });

    this.replicaHub = new ReplicaHub({
      config: this.config,
      store: this.store,
      hub: this.hub,
    });
  }

  public getPublicUrl(): string {
    if (this.config.publicUrl.includes(':0') && this.boundPort > 0) {
      return this.config.publicUrl.replace(':0', `:${this.boundPort}`);
    }
    return this.config.publicUrl;
  }

  public getLocalUrl(): string {
    const h = this.config.host === '0.0.0.0' ? '127.0.0.1' : this.config.host;
    return `http://${h}:${this.boundPort}`;
  }

  public runBlobGc(minAgeMs?: number): BlobGcResult {
    return gcOrphanBlobs({
      cas: this.cas,
      store: this.store,
      hub: this.hub,
      minAgeMs: minAgeMs ?? this.config.blobGcMinAgeMs,
    });
  }

  public async start(): Promise<{ port: number; url: string }> {
    const app = this.buildHttpApp();

    this.httpServer = await new Promise<Server>((resolve) => {
      const s = serve(
        {
          fetch: app.fetch,
          port: this.config.port,
          hostname: this.config.host,
        },
        (info: AddressInfo) => {
          this.boundPort = info.port;
          if (this.config.port === 0 && this.config.publicUrl.endsWith(':0')) {
            this.config.publicUrl = this.config.publicUrl.replace(':0', `:${info.port}`);
          }
          resolve(s as unknown as Server);
        }
      ) as unknown as Server;
    });

    this.wss = new WebSocketServer({ noServer: true });
    this.stopWsKeepalive = attachServerWsKeepalive(this.wss);
    this.httpServer.on('upgrade', (req, socket, head) => {
      void this.handleWsUpgrade(req, socket, head);
    });

    const gcInterval = this.config.blobGcIntervalMs ?? 0;
    if (gcInterval > 0) {
      this.gcTimer = setInterval(() => {
        try {
          this.runBlobGc();
        } catch (err) {
          logger.warn('gc', `Error en GC periódico de blobs: ${formatErr(err)}`);
        }
      }, gcInterval);
      this.gcTimer.unref();
    }

    await this.roleManager.start();
    return { port: this.boundPort, url: this.getLocalUrl() };
  }

  public async stop(options: { gracefulStepDown?: boolean } = {}): Promise<void> {
    if (this.gcTimer) {
      clearInterval(this.gcTimer);
      this.gcTimer = null;
    }
    if (this.stopWsKeepalive) {
      this.stopWsKeepalive();
      this.stopWsKeepalive = null;
    }
    await this.roleManager.stop(options.gracefulStepDown ?? true);
    this.broker.close();
    this.hub.close();
    this.replicaHub.clear();
    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
      this.httpServer = null;
    }
    this.store.close();
  }

  private buildHttpApp(): Hono {
    const app = new Hono();

    app.use(
      '*',
      cors({
        origin: buildCorsOrigin(this.config.allowedOrigins),
        allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowHeaders: ['Authorization', 'Content-Type', 'Accept-Language', 'X-TexMesh-Job-Token'],
        maxAge: 86400,
      })
    );

    app.use('*', async (c, next) => {
      await next();
      c.header('Access-Control-Allow-Private-Network', 'true');
    });

    app.onError((err, c) => {
      const locale = resolveAcceptLocale(c.req.header('accept-language'));
      if (err instanceof NodeHttpError) {
        return c.json({ error: err.message, code: err.code }, err.status as 400);
      }
      if (err instanceof UnsafePathError) {
        return c.json({ error: err.message, code: 'FORBIDDEN_PROJECT' }, 400);
      }
      logger.error('http', `Error no controlado en ${c.req.method} ${c.req.path}: ${formatErr(err)}`);
      return c.json(
        {
          error: err instanceof Error ? err.message : localizeApiError('INTERNAL_ERROR', locale),
          code: 'INTERNAL_ERROR',
        },
        500
      );
    });

    app.get('/health', (c) =>
      c.json({
        ok: true,
        service: 'texmesh-node',
        nodeId: this.config.nodeId,
        role: this.roleManager.getRole(),
        hasTexlive: this.hasTexlive,
        shareCompiler: this.config.shareCompiler,
        connectedWorkers: this.broker.getConnectedWorkerIds(),
        leader: this.roleManager.getLeaderInfo(),
        edgeUrl: this.config.edgeUrl,
        lastHeartbeatAt: this.roleManager.getLastHeartbeatAt(),
        lastHeartbeatError: this.roleManager.getLastHeartbeatError(),
      })
    );

    app.get('/api/node/status', (c) =>
      c.json({
        nodeId: this.config.nodeId,
        role: this.roleManager.getRole(),
        publicUrl: this.getPublicUrl(),
        edgeUrl: this.config.edgeUrl,
        hasTexlive: this.hasTexlive,
        shareCompiler: this.config.shareCompiler,
        sandboxDriver: this.config.sandboxDriver,
        connectedWorkers: this.broker.getConnectedWorkerIds(),
        replicaConnected: this.replicaClient.isConnected(),
        leader: this.roleManager.getLeaderInfo(),
        lastHeartbeatAt: this.roleManager.getLastHeartbeatAt(),
        lastHeartbeatError: this.roleManager.getLastHeartbeatError(),
        localProjects: this.store.listLocalProjects(),
      })
    );

    // ─── CAPA QUIRÚRGICA MESH (MODO OFFLINE / RECONCILIACIÓN) ────────────────
    registerOfflineSyncRoutes(app, {
      config: this.config,
      store: this.store,
      hub: this.hub,
      auth: this.auth,
      announceProjectToReplicas: (pid) => this.replicaHub.announceProjectToReplicas(pid),
    });

    // ─── FEATURES DE DOMINIO OVERLEAF ────────────────────────────────────────
    registerBlobRoutes(app, {
      cas: this.cas,
      store: this.store,
      auth: this.auth,
    });

    registerDocumentRoutes(app, {
      store: this.store,
      hub: this.hub,
      runner: this.runner,
      roleManager: this.roleManager,
      auth: this.auth,
      announceProjectToReplicas: (pid) => this.replicaHub.announceProjectToReplicas(pid),
    });

    registerHistoryRoutes(app, {
      store: this.store,
      cas: this.cas,
      hub: this.hub,
      auth: this.auth,
      broadcastSnapshotToReplicas: (pid, snap) =>
        this.replicaHub.broadcastSnapshotToReplicas(pid, snap),
    });

    registerZipRoutes(app, {
      store: this.store,
      cas: this.cas,
      hub: this.hub,
      auth: this.auth,
      announceProjectToReplicas: (pid) => this.replicaHub.announceProjectToReplicas(pid),
    });

    registerCompileRoutes(app, {
      config: this.config,
      hasTexlive: this.hasTexlive,
      store: this.store,
      hub: this.hub,
      runner: this.runner,
      broker: this.broker,
      roleManager: this.roleManager,
      auth: this.auth,
      broadcastCompileResultToReplicas: (pid, res) =>
        this.replicaHub.broadcastCompileResultToReplicas(pid, res),
      broadcastSnapshotToReplicas: (pid, snap) =>
        this.replicaHub.broadcastSnapshotToReplicas(pid, snap),
    });

    // ─── SERVICIO ESTÁTICO DE SPA PARA MODO LOCAL OFFLINE (localhost:3000) ───
    const webDist = this.resolveWebDistDir();
    if (webDist) {
      app.get('*', (c) => {
        const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
        const safeRel = reqPath.replace(/^\/+/, '');
        const candidate = path.resolve(webDist, safeRel);
        const insideWebDist =
          candidate === webDist || candidate.startsWith(webDist + path.sep);
        const target =
          insideWebDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
            ? candidate
            : path.join(webDist, 'index.html');

        if (!fs.existsSync(target)) {
          return c.text('TeXMesh Node running (build packages/web to serve local UI)', 404);
        }
        return new Response(fs.readFileSync(target), {
          status: 200,
          headers: { 'Content-Type': guessStaticMime(target) },
        });
      });
    }

    return app;
  }

  private resolveWebDistDir(): string | null {
    const candidates = [
      this.config.webDistDir,
      path.resolve(process.cwd(), '../web/dist'),
      path.resolve(process.cwd(), 'packages/web/dist'),
    ].filter((p): p is string => Boolean(p));

    for (const dir of candidates) {
      if (fs.existsSync(path.join(dir, 'index.html'))) return path.resolve(dir);
    }
    return null;
  }

  private async handleWsUpgrade(
    req: IncomingMessage,
    socket: import('node:stream').Duplex,
    head: Buffer
  ): Promise<void> {
    if (!this.wss) {
      socket.destroy();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const token = url.searchParams.get('token') ?? '';
    const claims = token ? await this.roleManager.verifyJwt(token) : null;

    if (!claims) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    // 1. Conexión de navegador a sala de proyecto: /ws/project/:projectId
    const projectMatch = url.pathname.match(/^\/ws\/project\/([^/]+)$/);
    if (projectMatch) {
      const projectId = decodeURIComponent(projectMatch[1]!);
      const role = this.auth.resolveProjectRole(claims, projectId);
      if (!role) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss!.emit('connection', ws, req);
        const client = this.hub.attachClient(projectId, {
          id: `cli_${randomHex(6)}`,
          ws,
          userId: claims.sub,
          email: claims.email,
          alias: claims.alias,
          role,
          isReplica: false,
        });

        ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
          const bytes =
            data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
          try {
            this.hub.handleClientFrame(projectId, client, bytes);
          } catch (err) {
            logger.warn('ws', `Frame inválido en sala ${projectId}: ${formatErr(err)}`);
          }
        });

        ws.on('close', () => this.hub.detachClient(projectId, client));
        ws.on('error', () => this.hub.detachClient(projectId, client));
      });
      return;
    }

    // 2. Conexión de nodo Réplica hacia este Líder: /ws/replica
    if (url.pathname === '/ws/replica') {
      const hostAllowed = await this.auth.verifyHostTokenNotRevoked(token, claims);
      if (!hostAllowed) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const replicaNodeId = url.searchParams.get('nodeId') ?? `rep_${randomHex(4)}`;
      const allowedProjects = await this.replicaHub.fetchReplicableProjectSetForReplica(token);
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss!.emit('connection', ws, req);
        this.replicaHub.attachReplicaSocket(replicaNodeId, claims, token, allowedProjects, ws);
      });
      return;
    }

    // 3. Conexión de Compile Worker saliente hacia este Líder: /ws/worker
    if (url.pathname === '/ws/worker') {
      const hostAllowed = await this.auth.verifyHostTokenNotRevoked(token, claims);
      if (!hostAllowed) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const workerNodeId = url.searchParams.get('nodeId') ?? `wrk_${randomHex(4)}`;
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss!.emit('connection', ws, req);
        this.broker.attachWorkerSocket(workerNodeId, ws);
      });
      return;
    }

    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  }
}

function guessStaticMime(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'application/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.ico':
      return 'image/x-icon';
    case '.woff2':
      return 'font/woff2';
    case '.woff':
      return 'font/woff';
    case '.ttf':
      return 'font/ttf';
    case '.otf':
      return 'font/otf';
    case '.pdf':
      return 'application/pdf';
    case '.json':
    case '.map':
      return 'application/json; charset=utf-8';
    case '.wasm':
      return 'application/wasm';
    default:
      return 'application/octet-stream';
  }
}
