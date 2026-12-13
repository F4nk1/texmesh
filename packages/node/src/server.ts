import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  ReplicaSubType,
  SyncSubType,
  WireChannel,
  canEditRole,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  randomHex,
  type AuthJwtClaims,
  type CompileRequest,
  type LatexCompiler,
  type PeerRole,
  type ProjectManifestEntry,
} from '@texmesh/protocol';
import { detectLocalTexlive, loadNodeConfigFromEnv, type NodeConfig } from './config.js';
import { NodeStore } from './db/store.js';
import { CasBlobStore } from './blobs/cas.js';
import { MANIFEST_DOC_ID, YjsHub } from './sync/yjs-hub.js';
import { ReplicaClient } from './sync/replica-client.js';
import { LatexCompileRunner, UnsafePathError } from './compile/runner.js';
import { CompileBroker } from './compile/broker.js';
import { CompileWorkerClient } from './compile/worker-client.js';
import { exportProjectToZip, importProjectFromZip } from './compile/zip.js';
import { ClusterRoleManager } from './cluster/role-manager.js';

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
  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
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
    this.httpServer.on('upgrade', (req, socket, head) => {
      void this.handleWsUpgrade(req, socket, head);
    });

    await this.roleManager.start();
    return { port: this.boundPort, url: this.getLocalUrl() };
  }

  public async stop(options: { gracefulStepDown?: boolean } = {}): Promise<void> {
    await this.roleManager.stop(options.gracefulStepDown ?? true);
    this.broker.close();
    this.hub.close();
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

  private async authenticateRequest(authHeader: string | undefined, jobToken?: string): Promise<{
    claims: AuthJwtClaims | null;
    isJobToken: boolean;
  }> {
    if (jobToken && this.broker.validateJobToken(jobToken)) {
      return { claims: null, isJobToken: true };
    }
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const claims = await this.roleManager.verifyJwt(authHeader.slice(7).trim());
      if (claims) return { claims, isJobToken: false };
    }
    return { claims: null, isJobToken: false };
  }

  private resolveProjectRole(claims: AuthJwtClaims | null, projectId: string): PeerRole | null {
    if (!claims) return null;
    if (claims.projects && claims.projects[projectId]) {
      return claims.projects[projectId]!;
    }
    if (claims.isAdmin || claims.canBeHost) {
      return 'OWNER';
    }
    return 'EDITOR';
  }

  private buildHttpApp(): Hono {
    const app = new Hono();

    app.use(
      '*',
      cors({
        origin: '*',
        allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowHeaders: ['Authorization', 'Content-Type', 'X-TexMesh-Job-Token'],
        maxAge: 86400,
      })
    );

    // Permitir Private Network Access si el dominio HTTPS consulta a localhost
    app.use('*', async (c, next) => {
      await next();
      c.header('Access-Control-Allow-Private-Network', 'true');
    });

    app.onError((err, c) => {
      if (err instanceof UnsafePathError) {
        return c.json({ error: err.message }, 400);
      }
      return c.json({ error: err instanceof Error ? err.message : 'Error interno' }, 500);
    });

    app.get('/health', (c) => {
      return c.json({
        ok: true,
        service: 'texmesh-node',
        nodeId: this.config.nodeId,
        role: this.roleManager.getRole(),
        hasTexlive: this.hasTexlive,
        shareCompiler: this.config.shareCompiler,
        connectedWorkers: this.broker.getConnectedWorkerIds(),
        leader: this.roleManager.getLeaderInfo(),
        edgeUrl: this.config.edgeUrl,
      });
    });

    app.get('/api/node/status', (c) => {
      return c.json({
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
        localProjects: this.store.listLocalProjects(),
      });
    });

    // ─── BLOBS CAS (BINARIO HTTP CON ETAG INMUTABLE) ─────────────────────────

    app.post('/api/blobs/missing', async (c) => {
      const auth = await this.authenticateRequest(
        c.req.header('authorization'),
        c.req.header('x-texmesh-job-token')
      );
      if (!auth.claims && !auth.isJobToken) return c.json({ error: 'No autorizado' }, 401);
      const body = await c.req.json<{ hashes?: string[] }>();
      const missing = this.cas.findMissing(Array.isArray(body.hashes) ? body.hashes : []);
      return c.json({ missing });
    });

    app.post('/api/blobs', async (c) => {
      const auth = await this.authenticateRequest(
        c.req.header('authorization'),
        c.req.header('x-texmesh-job-token')
      );
      if (!auth.claims && !auth.isJobToken) return c.json({ error: 'No autorizado' }, 401);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const hash = await this.cas.put(bytes);
      return c.json({ hash, size: bytes.byteLength }, 201);
    });

    app.put('/api/blobs/:hash', async (c) => {
      const auth = await this.authenticateRequest(
        c.req.header('authorization'),
        c.req.header('x-texmesh-job-token')
      );
      if (!auth.claims && !auth.isJobToken) return c.json({ error: 'No autorizado' }, 401);
      const hash = c.req.param('hash');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      await this.cas.putVerified(hash, bytes);
      return c.json({ hash, size: bytes.byteLength });
    });

    app.get('/api/blobs/:hash', async (c) => {
      const hash = c.req.param('hash');
      const tokenQuery = c.req.query('token');
      const authHeader = c.req.header('authorization') ?? (tokenQuery ? `Bearer ${tokenQuery}` : undefined);
      const auth = await this.authenticateRequest(authHeader, c.req.header('x-texmesh-job-token'));
      if (!auth.claims && !auth.isJobToken) return c.json({ error: 'No autorizado' }, 401);

      const bytes = this.cas.get(hash);
      if (!bytes) return c.json({ error: 'Blob no encontrado' }, 404);
      return new Response(Buffer.from(bytes), {
        status: 200,
        headers: {
          'Content-Type': c.req.query('mime') ?? 'application/octet-stream',
          ETag: `"${hash}"`,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        },
      });
    });

    // ─── PROYECTOS: SEED, ARCHIVOS, SNAPSHOTS Y ZIP ──────────────────────────

    app.post('/api/projects/:id/seed', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const role = this.resolveProjectRole(auth.claims, projectId);
      if (!canEditRole(role ?? undefined)) return c.json({ error: 'Solo lectura' }, 403);
      const body = await c.req.json<{ name?: string; mainFile?: string; compiler?: LatexCompiler }>().catch(() => ({} as { name?: string; mainFile?: string; compiler?: LatexCompiler }));
      this.store.upsertLocalProject({
        id: projectId,
        name: body.name ?? projectId,
        mainFile: body.mainFile ?? 'main.tex',
        compiler: body.compiler ?? 'pdflatex',
        updatedAt: Date.now(),
      });
      this.hub.seedProjectIfEmpty(projectId, body.name);
      return c.json({ entries: this.hub.listManifestEntries(projectId) });
    });

    app.get('/api/projects/:id/files', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const exported = this.hub.exportProjectFiles(projectId);
      return c.json(exported);
    });

    app.get('/api/projects/:id/snapshots', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      return c.json({ snapshots: this.store.listSnapshots(projectId) });
    });

    app.get('/api/projects/:id/snapshots/:snapId', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const snap = this.store.getSnapshot(c.req.param('id'), c.req.param('snapId'));
      if (!snap) return c.json({ error: 'Snapshot no encontrado' }, 404);
      return c.json({ snapshot: snap });
    });

    app.post('/api/projects/:id/snapshots', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const role = this.resolveProjectRole(auth.claims, projectId);
      if (!canEditRole(role ?? undefined)) return c.json({ error: 'Solo lectura' }, 403);
      const body = await c.req.json<{ label?: string }>().catch(() => ({} as { label?: string }));
      const snap = this.hub.createSnapshot(projectId, body.label ?? '', auth.claims.email);
      return c.json({ snapshot: snap }, 201);
    });

    app.post('/api/projects/:id/snapshots/:snapId/restore', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const role = this.resolveProjectRole(auth.claims, projectId);
      if (!canEditRole(role ?? undefined)) return c.json({ error: 'Solo lectura' }, 403);
      const snap = this.hub.restoreSnapshot(projectId, c.req.param('snapId'));
      return c.json({ restored: true, snapshot: snap });
    });

    app.get('/api/projects/:id/export.zip', async (c) => {
      const tokenQuery = c.req.query('token');
      const authHeader = c.req.header('authorization') ?? (tokenQuery ? `Bearer ${tokenQuery}` : undefined);
      const auth = await this.authenticateRequest(authHeader);
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const { docs, blobs } = this.hub.exportProjectFiles(projectId);
      const zipBytes = exportProjectToZip(docs, blobs, this.cas);
      return new Response(Buffer.from(zipBytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${projectId}.zip"`,
          'Access-Control-Allow-Origin': '*',
        },
      });
    });

    app.post('/api/projects/:id/import.zip', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const role = this.resolveProjectRole(auth.claims, projectId);
      if (!canEditRole(role ?? undefined)) return c.json({ error: 'Solo lectura' }, 403);

      const zipBytes = new Uint8Array(await c.req.arrayBuffer());
      if (zipBytes.byteLength === 0) {
        return c.json({ error: 'El archivo ZIP está vacío' }, 400);
      }
      let imported;
      try {
        imported = await importProjectFromZip(zipBytes, this.cas);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'ZIP inválido' }, 400);
      }

      const room = this.hub.getOrLoadRoom(projectId);
      const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
      const now = Date.now();

      // Indexar entradas existentes por ruta para evitar duplicados al importar ZIP
      const existingByPath = new Map<string, ProjectManifestEntry>();
      filesMap.forEach((entry) => {
        existingByPath.set(entry.path, entry);
      });

      room.manifest.doc.transact(() => {
        for (const [filePath, content] of Object.entries(imported.docs)) {
          const prev = existingByPath.get(filePath);
          const docId = prev?.kind === 'doc' && prev.docId ? prev.docId : `doc_${randomHex(6)}`;
          if (prev && prev.fileId !== docId) {
            filesMap.delete(prev.fileId);
          }
          filesMap.set(docId, {
            fileId: docId,
            path: filePath,
            kind: 'doc',
            docId,
            updatedAt: now,
          });
          const doc = this.hub.getOrLoadDoc(projectId, docId);
          doc.transact(() => {
            const ytext = doc.getText('source');
            if (ytext.length > 0) ytext.delete(0, ytext.length);
            ytext.insert(0, content);
          }, 'zip-import');
        }
        for (const [filePath, blobInfo] of Object.entries(imported.blobs)) {
          const prev = existingByPath.get(filePath);
          const fileId = prev?.kind === 'blob' ? prev.fileId : `blob_${randomHex(6)}`;
          if (prev && prev.fileId !== fileId) {
            filesMap.delete(prev.fileId);
          }
          filesMap.set(fileId, {
            fileId,
            path: filePath,
            kind: 'blob',
            blobHash: blobInfo.hash,
            mimeType: blobInfo.mimeType,
            size: blobInfo.size,
            updatedAt: now,
          });
        }
      }, 'zip-import');

      if (imported.detectedMainFile) {
        const curProj = this.store.getLocalProject(projectId);
        this.store.upsertLocalProject({
          id: projectId,
          name: curProj?.name ?? projectId,
          mainFile: imported.detectedMainFile,
          compiler: curProj?.compiler ?? 'pdflatex',
          updatedAt: now,
        });
      }

      this.hub.flushDirty();
      return c.json({
        importedDocs: Object.keys(imported.docs).length,
        importedBlobs: Object.keys(imported.blobs).length,
        detectedMainFile: imported.detectedMainFile,
        entries: this.hub.listManifestEntries(projectId),
      });
    });

    // ─── COMPILACIÓN LATEX + DELEGACIÓN + SYNCTEX ────────────────────────────

    app.post('/api/projects/:id/compile', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const role = this.resolveProjectRole(auth.claims, projectId);
      if (!canEditRole(role ?? undefined)) return c.json({ error: 'VIEWER no puede compilar' }, 403);

      const body = await c.req.json<Partial<CompileRequest>>().catch(() => ({} as Partial<CompileRequest>));
      const localProj = this.store.getLocalProject(projectId);
      const { docs, blobs } = this.hub.exportProjectFiles(projectId);

      const mainFile =
        body.mainFile?.trim() ||
        localProj?.mainFile ||
        (docs['main.tex'] !== undefined ? 'main.tex' : Object.keys(docs).find((p) => p.endsWith('.tex')) ?? 'main.tex');
      const compiler: LatexCompiler = body.compiler ?? localProj?.compiler ?? 'pdflatex';

      this.hub.broadcastRoomEvent(projectId, 'compile:started', {
        mainFile,
        compiler,
        requestedBy: auth.claims.alias,
      });

      const isLocalhostRequest =
        (c.req.header('host') ?? '').startsWith('localhost') ||
        (c.req.header('host') ?? '').startsWith('127.0.0.1');

      // Si somos REPLICA sin TeXLive y el Líder está disponible, reenviar la compilación al Líder
      const leader = this.roleManager.getLeaderInfo();
      if (
        !this.hasTexlive &&
        this.broker.getConnectedWorkerIds().length === 0 &&
        this.roleManager.getRole() === 'REPLICA' &&
        leader?.leaderUrl &&
        leader.leaderNodeId !== this.config.nodeId
      ) {
        const fwd = await fetch(`${leader.leaderUrl}/api/projects/${encodeURIComponent(projectId)}/compile`, {
          method: 'POST',
          headers: {
            Authorization: c.req.header('authorization')!,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ mainFile, compiler, forceFull: body.forceFull ?? false }),
        });
        const fwdResult = await fwd.json();
        return c.json(fwdResult, fwd.status as 200);
      }

      const result = await this.broker.executeCompile({
        projectId,
        mainFile,
        compiler,
        forceFull: body.forceFull ?? false,
        docs,
        blobs,
        preferLocalOwn: isLocalhostRequest && this.hasTexlive,
        timeoutMs: this.config.compileTimeoutMs,
      });

      this.store.saveCompileResult(result);
      this.hub.broadcastRoomEvent(projectId, 'compile:finished', result);
      return c.json(result);
    });

    app.get('/api/projects/:id/compile/latest', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const latest = this.store.getLatestCompileResult(c.req.param('id'));
      return c.json({ result: latest });
    });

    app.post('/api/projects/:id/synctex/forward', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const body = await c.req.json<{ file: string; line: number; column?: number; mainFile?: string }>();
      const latest = this.store.getLatestCompileResult(projectId);
      const mainFile = body.mainFile ?? latest?.mainFile ?? 'main.tex';
      const boxes = await this.runner.synctexForward(
        projectId,
        mainFile,
        body.file,
        body.line,
        body.column ?? 0,
        latest?.synctexBlobHash
      );
      return c.json({ boxes });
    });

    app.post('/api/projects/:id/synctex/inverse', async (c) => {
      const auth = await this.authenticateRequest(c.req.header('authorization'));
      if (!auth.claims) return c.json({ error: 'No autorizado' }, 401);
      const projectId = c.req.param('id');
      const body = await c.req.json<{ page: number; x: number; y: number; mainFile?: string }>();
      const latest = this.store.getLatestCompileResult(projectId);
      const mainFile = body.mainFile ?? latest?.mainFile ?? 'main.tex';
      const locations = await this.runner.synctexInverse(
        projectId,
        mainFile,
        body.page,
        body.x,
        body.y,
        latest?.synctexBlobHash
      );
      return c.json({ locations });
    });

    // ─── SERVICIO ESTÁTICO DE SPA PARA MODO LOCAL OFFLINE (localhost:3000) ───

    const webDist = this.resolveWebDistDir();
    if (webDist) {
      app.get('*', (c) => {
        const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
        const safeRel = reqPath.replace(/^\/+/, '');
        const candidate = path.resolve(webDist, safeRel);
        const target =
          candidate.startsWith(webDist) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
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

    // 1. Conexión de navegador a una sala de proyecto: /ws/project/:projectId
    const projectMatch = url.pathname.match(/^\/ws\/project\/([^/]+)$/);
    if (projectMatch) {
      const projectId = decodeURIComponent(projectMatch[1]!);
      const role = this.resolveProjectRole(claims, projectId);
      if (!role) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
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
          } catch {}
        });

        ws.on('close', () => this.hub.detachClient(projectId, client));
        ws.on('error', () => this.hub.detachClient(projectId, client));
      });
      return;
    }

    // 2. Conexión de nodo Réplica hacia este Líder: /ws/replica
    if (url.pathname === '/ws/replica') {
      if (!claims.canBeHost) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const replicaNodeId = url.searchParams.get('nodeId') ?? `rep_${randomHex(4)}`;
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.attachReplicaSocket(replicaNodeId, claims, ws);
      });
      return;
    }

    // 3. Conexión de Compile Worker saliente hacia este Líder: /ws/worker
    if (url.pathname === '/ws/worker') {
      if (!claims.canBeHost) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const workerNodeId = url.searchParams.get('nodeId') ?? `wrk_${randomHex(4)}`;
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.broker.attachWorkerSocket(workerNodeId, ws);
      });
      return;
    }

    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  }

  private attachReplicaSocket(replicaNodeId: string, claims: AuthJwtClaims, ws: WebSocket): void {
    const attachedRooms = new Map<string, ReturnType<YjsHub['attachClient']>>();

    const ensureRoomAttached = (projectId: string) => {
      let handle = attachedRooms.get(projectId);
      if (handle) return handle;
      handle = this.hub.attachClient(projectId, {
        id: `replica_${replicaNodeId}_${randomHex(4)}`,
        ws,
        userId: claims.sub,
        email: claims.email,
        alias: replicaNodeId,
        role: 'OWNER',
        isReplica: true,
      });
      attachedRooms.set(projectId, handle);
      return handle;
    };

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      try {
        const frame = decodeWireFrame(bytes);

        if (frame.channel === WireChannel.REPLICA_SYNC && frame.subType === ReplicaSubType.HELLO) {
          const { projectIds } = decodeJsonPayload<{ projectIds: string[] }>(frame.payload);
          const allIds = new Set<string>([
            ...this.store.listStoredProjectIds(),
            ...(projectIds ?? []),
          ]);
          for (const pid of allIds) {
            ensureRoomAttached(pid);
          }
          if (ws.readyState === 1) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.REPLICA_SYNC,
                subType: ReplicaSubType.PROJECT_LIST,
                scope: this.config.nodeId,
                payload: encodeJsonPayload({ projectIds: Array.from(allIds) }),
              })
            );
          }
          return;
        }

        if (frame.channel === WireChannel.MANIFEST_SYNC) {
          const client = ensureRoomAttached(frame.scope);
          this.hub.handleClientFrame(frame.scope, client, bytes);
          return;
        }

        if (frame.channel === WireChannel.DOC_SYNC) {
          const sep = frame.scope.indexOf('/');
          if (sep === -1) return;
          const projectId = frame.scope.slice(0, sep);
          const client = ensureRoomAttached(projectId);
          this.hub.handleClientFrame(projectId, client, bytes);
          return;
        }
      } catch {}
    });

    const cleanup = () => {
      for (const [pid, client] of attachedRooms.entries()) {
        this.hub.detachClient(pid, client);
      }
      attachedRooms.clear();
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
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
    case '.json':
      return 'application/json';
    case '.wasm':
      return 'application/wasm';
    default:
      return 'application/octet-stream';
  }
}
