import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import {
  SyncSubType,
  WireChannel,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  type CommentMessage,
  type CommentThread,
  type CompileResult,
  type LatexCompiler,
  type LeaderInfo,
  type ProjectManifestEntry,
} from '@texmesh/protocol';
import { EdgeApi, NodeApi } from '../api/index.js';

export type SessionConnState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface ProjectSessionOptions {
  projectId: string;
  edgeUrl: string;
  projectToken: string;
  /** Optional callback to refresh the 4h projectToken before expiration */
  onRefreshToken?: () => Promise<string | null>;
  /** Si el frontend está servido por un nodo local (localhost), se usa directamente */
  fixedNodeUrl?: string | null;
  user: { id: string; alias: string; color: string };
  onStateChange?: (
    state: SessionConnState,
    activeNodeUrl: string | null,
    leader: LeaderInfo | null
  ) => void;
  onCompileEvent?: (topic: 'compile:started' | 'compile:finished', payload: unknown) => void;
  onLocalDocEdit?: (docId: string) => void;
}

interface OpenedDoc {
  doc: Y.Doc;
  idb: IndexeddbPersistence | null;
  idbReady: Promise<void>;
  idbLoaded: boolean;
  serverSynced: boolean;
  onUpdate: (update: Uint8Array, origin: unknown) => void;
}

/**
 * Sanitizes relative project paths, stripping traversal (`..`), leading slashes,
 * backslashes, and control characters (FUN-10).
 */
export function sanitizeProjectPath(rawPath: string): string {
  const parts = rawPath
    .replace(/\\/g, '/')
    .replace(/[\x00-\x1f]/g, '')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== '.' && p !== '..');
  return parts.join('/');
}

export class ProjectSession {
  public readonly projectId: string;
  public readonly manifestDoc: Y.Doc;
  public readonly awareness: Awareness;

  private readonly edgeUrl: string;
  private projectToken: string;
  private readonly onRefreshToken?: () => Promise<string | null>;
  private readonly fixedNodeUrl: string | null;
  private readonly user: { id: string; alias: string; color: string };
  private readonly onStateChange?: ProjectSessionOptions['onStateChange'];
  private readonly onCompileEvent?: ProjectSessionOptions['onCompileEvent'];
  private readonly onLocalDocEdit?: ProjectSessionOptions['onLocalDocEdit'];

  private manifestIdb: IndexeddbPersistence | null = null;
  private manifestIdbReady: Promise<void> = Promise.resolve();
  private manifestIdbLoaded = false;
  private readonly openDocs = new Map<string, OpenedDoc>();
  private ws: WebSocket | null = null;
  private activeNodeUrl: string | null = null;
  private latestLeader: LeaderInfo | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private tokenRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;

  constructor(options: ProjectSessionOptions) {
    this.projectId = options.projectId;
    this.edgeUrl = options.edgeUrl;
    this.projectToken = options.projectToken;
    this.onRefreshToken = options.onRefreshToken;
    this.fixedNodeUrl = options.fixedNodeUrl ?? null;
    this.user = options.user;
    this.onStateChange = options.onStateChange;
    this.onCompileEvent = options.onCompileEvent;
    this.onLocalDocEdit = options.onLocalDocEdit;

    this.manifestDoc = new Y.Doc();
    this.awareness = new Awareness(this.manifestDoc);
    this.awareness.setLocalStateField('user', {
      id: options.user.id,
      name: options.user.alias,
      color: options.user.color,
      colorLight: options.user.color + '33',
    });

    if (typeof indexedDB !== 'undefined') {
      this.manifestIdb = new IndexeddbPersistence(
        `texmesh-manifest-${this.projectId}`,
        this.manifestDoc
      );
      this.manifestIdbReady = this.manifestIdb.whenSynced.then(() => {
        this.manifestIdbLoaded = true;
        if (this.destroyed) return;
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.syncManifestWithServer(true);
        }
        this.syncAllManifestDocs();
      });
    } else {
      this.manifestIdbLoaded = true;
    }

    this.getFilesMap().observe(() => {
      this.syncAllManifestDocs();
    });

    this.manifestDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote' || origin === this.manifestIdb) return;
      this.sendFrame({
        channel: WireChannel.MANIFEST_SYNC,
        subType: SyncSubType.UPDATE,
        scope: this.projectId,
        payload: update,
      });
    });

    this.awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        if (origin === 'remote') return;
        const changed = added.concat(updated, removed);
        if (changed.length === 0) return;
        this.sendFrame({
          channel: WireChannel.AWARENESS,
          subType: 0,
          scope: this.projectId,
          payload: encodeAwarenessUpdate(this.awareness, changed),
        });
      }
    );

    // Refresh projectToken proactively every 3 hours (before 4h TTL expiry — LOG-01)
    if (this.onRefreshToken) {
      this.tokenRefreshTimer = setInterval(() => {
        void this.tryRefreshProjectToken();
      }, 3 * 3600 * 1000);
    }
  }

  public getProjectToken(): string {
    return this.projectToken;
  }

  public async tryRefreshProjectToken(): Promise<string> {
    if (!this.onRefreshToken || this.destroyed) return this.projectToken;
    try {
      const next = await this.onRefreshToken();
      if (next && next !== this.projectToken) {
        this.projectToken = next;
      }
    } catch {}
    return this.projectToken;
  }

  public getActiveNodeUrl(): string | null {
    return this.activeNodeUrl;
  }

  public async connect(): Promise<void> {
    if (this.destroyed) return;
    this.onStateChange?.(
      this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting',
      this.activeNodeUrl,
      this.latestLeader
    );

    if (this.reconnectAttempt > 0 && this.reconnectAttempt % 3 === 0) {
      await this.tryRefreshProjectToken();
    }

    let targetUrl = this.fixedNodeUrl;
    if (!targetUrl) {
      try {
        const leader = await EdgeApi.getLeader(this.edgeUrl);
        this.latestLeader = leader;
        targetUrl = leader.leaderUrl;
      } catch {
        targetUrl = null;
      }
    }

    if (!targetUrl) {
      this.activeNodeUrl = null;
      this.onStateChange?.('offline', null, this.latestLeader);
      this.scheduleReconnect();
      return;
    }

    this.activeNodeUrl = targetUrl;
    const wsBase = targetUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const wsUrl = `${wsBase}/ws/project/${encodeURIComponent(this.projectId)}?token=${encodeURIComponent(this.projectToken)}`;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.onStateChange?.('connected', this.activeNodeUrl, this.latestLeader);

      // SyncStep1 para manifest y todos los docs del proyecto (incluidos archivos offline en IndexedDB)
      this.syncManifestWithServer(this.manifestIdbLoaded);

      const localClientIds = Array.from(this.awareness.getStates().keys());
      if (localClientIds.length > 0) {
        this.sendFrame({
          channel: WireChannel.AWARENESS,
          subType: 0,
          scope: this.projectId,
          payload: encodeAwarenessUpdate(this.awareness, localClientIds),
        });
      }

      this.syncAllManifestDocs();
      for (const [docId, entry] of this.openDocs.entries()) {
        entry.serverSynced = false;
        this.syncDocWithServer(docId, entry);
      }
    });

    ws.addEventListener('message', (event) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      this.handleInbound(new Uint8Array(event.data));
    });

    const onDisconnect = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.destroyed) return;
      this.onStateChange?.('reconnecting', this.activeNodeUrl, this.latestLeader);
      this.scheduleReconnect();
    };

    ws.addEventListener('close', onDisconnect);
    ws.addEventListener('error', onDisconnect);
  }

  public getFilesMap(): Y.Map<ProjectManifestEntry> {
    return this.manifestDoc.getMap<ProjectManifestEntry>('files');
  }

  public listFiles(): ProjectManifestEntry[] {
    return Array.from(this.getFilesMap().values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  public findEntryByPath(rawPath: string): ProjectManifestEntry | null {
    const clean = sanitizeProjectPath(rawPath);
    for (const entry of this.getFilesMap().values()) {
      if (entry.path === clean) return entry;
    }
    return null;
  }

  public getProjectMetaMap(): Y.Map<string> {
    return this.manifestDoc.getMap<string>('projectMeta');
  }

  public setProjectMeta(patch: { mainFile?: string; compiler?: LatexCompiler }): void {
    const meta = this.getProjectMetaMap();
    this.manifestDoc.transact(() => {
      if (patch.mainFile !== undefined) meta.set('mainFile', sanitizeProjectPath(patch.mainFile));
      if (patch.compiler !== undefined) meta.set('compiler', patch.compiler);
    });
  }

  /**
   * CRDT-safe Y.Map of comment threads keyed by thread.id (eliminates concurrent array duplication — LOG-07).
   */
  public getCommentThreadsMap(): Y.Map<CommentThread> {
    return this.manifestDoc.getMap<CommentThread>('commentThreads');
  }

  public getCommentsArray(): Y.Array<CommentThread> {
    return this.manifestDoc.getArray<CommentThread>('comments');
  }

  public listCommentThreads(): CommentThread[] {
    const map = this.getCommentThreadsMap();
    const legacy = this.getCommentsArray();
    // Migrate any legacy Y.Array threads into Y.Map seamlessly
    if (legacy.length > 0) {
      for (const t of legacy.toArray()) {
        if (!map.has(t.id)) {
          map.set(t.id, t);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  public createCommentThread(input: {
    docId: string;
    filePath: string;
    anchorFromB64: string;
    anchorToB64: string;
    quotedText: string;
    body: string;
  }): CommentThread {
    const now = Date.now();
    const thread: CommentThread = {
      id: `thr_${crypto.randomUUID().slice(0, 10)}`,
      docId: input.docId,
      filePath: input.filePath,
      anchorFromB64: input.anchorFromB64,
      anchorToB64: input.anchorToB64,
      quotedText: input.quotedText,
      resolved: false,
      createdAt: now,
      messages: [
        {
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          authorId: this.user.id,
          authorAlias: this.user.alias,
          body: input.body,
          createdAt: now,
        },
      ],
    };
    this.getCommentThreadsMap().set(thread.id, thread);
    return thread;
  }

  public upsertCommentThread(thread: CommentThread): void {
    this.getCommentThreadsMap().set(thread.id, thread);
  }

  public addCommentReply(threadId: string, body: string): void {
    const map = this.getCommentThreadsMap();
    const cur = map.get(threadId);
    if (!cur) return;
    const msg: CommentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      authorId: this.user.id,
      authorAlias: this.user.alias,
      body: body.trim(),
      createdAt: Date.now(),
    };
    map.set(threadId, {
      ...cur,
      messages: [...cur.messages, msg],
    });
  }

  public toggleCommentResolved(threadId: string): void {
    const map = this.getCommentThreadsMap();
    const cur = map.get(threadId);
    if (!cur) return;
    map.set(threadId, {
      ...cur,
      resolved: !cur.resolved,
    });
  }

  public editCommentMessage(threadId: string, messageId: string, newBody: string): void {
    const map = this.getCommentThreadsMap();
    const cur = map.get(threadId);
    if (!cur) return;
    map.set(threadId, {
      ...cur,
      messages: cur.messages.map((m) =>
        m.id === messageId ? { ...m, body: newBody.trim() } : m
      ),
    });
  }

  public deleteCommentThread(threadId: string): void {
    this.getCommentThreadsMap().delete(threadId);
    const legacy = this.getCommentsArray();
    const idx = legacy.toArray().findIndex((t) => t.id === threadId);
    if (idx >= 0) legacy.delete(idx, 1);
  }

  public getChatArray(): Y.Array<{
    id: string;
    authorId: string;
    authorAlias: string;
    body: string;
    createdAt: number;
  }> {
    return this.manifestDoc.getArray('chat');
  }

  /**
   * Sends collaborator chat message via validated ROOM_EVENT `chat:send` so even `VIEWER`
   * collaborators can participate without raw Yjs write privileges (LOG-07, SEC-08).
   */
  public sendChatMessage(body: string, canEditFallback: boolean = false): void {
    const text = body.trim();
    if (!text) return;
    const id = `chat_${crypto.randomUUID().slice(0, 10)}`;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendFrame({
        channel: WireChannel.ROOM_EVENT,
        subType: 0,
        scope: this.projectId,
        payload: encodeJsonPayload({
          topic: 'chat:send',
          payload: { id, body: text },
        }),
      });
      return;
    }
    if (canEditFallback) {
      this.getChatArray().push([
        {
          id,
          authorId: this.user.id,
          authorAlias: this.user.alias,
          body: text,
          createdAt: Date.now(),
        },
      ]);
    }
  }

  public createFolder(folderPath: string): ProjectManifestEntry {
    const cleanPath = sanitizeProjectPath(folderPath);
    if (!cleanPath) {
      throw new Error('Invalid folder name.');
    }
    const existing = this.findEntryByPath(cleanPath);
    if (existing) return existing;
    const id = `fld_${crypto.randomUUID().slice(0, 12)}`;
    const entry: ProjectManifestEntry = {
      fileId: id,
      path: cleanPath,
      kind: 'folder',
      updatedAt: Date.now(),
    };
    this.getFilesMap().set(id, entry);
    return entry;
  }

  public renameFolder(oldFolderPath: string, newFolderPath: string): void {
    const cleanOld = sanitizeProjectPath(oldFolderPath);
    const cleanNew = sanitizeProjectPath(newFolderPath);
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
    const prefix = `${cleanOld}/`;
    const files = this.getFilesMap();
    const now = Date.now();
    this.manifestDoc.transact(() => {
      files.forEach((entry, id) => {
        if (entry.path === cleanOld) {
          files.set(id, { ...entry, path: cleanNew, updatedAt: now });
        } else if (entry.path.startsWith(prefix)) {
          files.set(id, {
            ...entry,
            path: `${cleanNew}/${entry.path.slice(prefix.length)}`,
            updatedAt: now,
          });
        }
      });
    });
  }

  public deleteFolder(folderPath: string): void {
    const clean = sanitizeProjectPath(folderPath);
    if (!clean) return;
    const prefix = `${clean}/`;
    const toDelete: string[] = [];
    this.getFilesMap().forEach((entry, id) => {
      if (entry.path === clean || entry.path.startsWith(prefix)) {
        toDelete.push(id);
      }
    });
    this.manifestDoc.transact(() => {
      for (const id of toDelete) {
        this.deleteFile(id);
      }
    });
  }

  public upsertDocFile(filePath: string, content: string): ProjectManifestEntry {
    const cleanPath = sanitizeProjectPath(filePath);
    if (!cleanPath) throw new Error('Invalid file path.');
    const existing = this.findEntryByPath(cleanPath);
    if (existing && existing.kind === 'doc' && existing.docId) {
      const ydoc = this.openDoc(existing.docId);
      ydoc.transact(() => {
        const ytext = ydoc.getText('source');
        if (ytext.length > 0) ytext.delete(0, ytext.length);
        ytext.insert(0, content);
      });
      this.getFilesMap().set(existing.fileId, { ...existing, updatedAt: Date.now() });
      return existing;
    }
    return this.createDocFile(cleanPath, content);
  }

  public createDocFile(filePath: string, initialContent: string = ''): ProjectManifestEntry {
    const cleanPath = sanitizeProjectPath(filePath);
    if (!cleanPath) {
      throw new Error('Invalid file name.');
    }
    const existing = this.findEntryByPath(cleanPath);
    if (existing) {
      throw new Error(`File "${cleanPath}" already exists.`);
    }
    const id = `doc_${crypto.randomUUID().slice(0, 12)}`;
    const entry: ProjectManifestEntry = {
      fileId: id,
      path: cleanPath,
      kind: 'doc',
      docId: id,
      updatedAt: Date.now(),
    };
    this.getFilesMap().set(id, entry);
    const ydoc = this.openDoc(id);
    if (initialContent) {
      ydoc.getText('source').insert(0, initialContent);
    }
    return entry;
  }

  public addBlobFile(
    filePath: string,
    blobHash: string,
    size: number,
    mimeType: string
  ): ProjectManifestEntry {
    const cleanPath = sanitizeProjectPath(filePath);
    if (!cleanPath) throw new Error('Invalid file path.');
    const existing = this.findEntryByPath(cleanPath);
    const id =
      existing && existing.kind === 'blob'
        ? existing.fileId
        : `blob_${crypto.randomUUID().slice(0, 12)}`;
    if (existing && existing.fileId !== id) {
      this.deleteFile(existing.fileId);
    }
    const entry: ProjectManifestEntry = {
      fileId: id,
      path: cleanPath,
      kind: 'blob',
      blobHash,
      size,
      mimeType,
      updatedAt: Date.now(),
    };
    this.getFilesMap().set(id, entry);
    return entry;
  }

  public renameFile(fileId: string, newPath: string): void {
    const cleanPath = sanitizeProjectPath(newPath);
    if (!cleanPath) throw new Error('Invalid file path.');
    const files = this.getFilesMap();
    const cur = files.get(fileId);
    if (!cur || cur.path === cleanPath) return;
    const conflict = this.findEntryByPath(cleanPath);
    if (conflict && conflict.fileId !== fileId) {
      throw new Error(`A file or folder named "${cleanPath}" already exists.`);
    }
    files.set(fileId, {
      ...cur,
      path: cleanPath,
      updatedAt: Date.now(),
    });
  }

  public deleteFile(fileId: string): void {
    const files = this.getFilesMap();
    const cur = files.get(fileId);
    files.delete(fileId);
    if (cur?.docId) {
      this.closeDoc(cur.docId);
    }
  }

  public openDoc(docId: string): Y.Doc {
    const existing = this.openDocs.get(docId);
    if (existing) return existing.doc;

    const doc = new Y.Doc();
    let idb: IndexeddbPersistence | null = null;
    if (typeof indexedDB !== 'undefined') {
      idb = new IndexeddbPersistence(`texmesh-doc-${this.projectId}-${docId}`, doc);
    }

    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote' || origin === idb) return;
      this.sendFrame({
        channel: WireChannel.DOC_SYNC,
        subType: SyncSubType.UPDATE,
        scope: `${this.projectId}/${docId}`,
        payload: update,
      });
      this.onLocalDocEdit?.(docId);
    };

    const entry: OpenedDoc = {
      doc,
      idb,
      idbReady: Promise.resolve(),
      idbLoaded: !idb,
      serverSynced: false,
      onUpdate,
    };

    if (idb) {
      entry.idbReady = idb.whenSynced.then(() => {
        entry.idbLoaded = true;
        if (this.destroyed || this.openDocs.get(docId) !== entry) return;
        // Re-run OPEN_DOC + SYNC_STEP_1 once local IndexedDB finishes hydrating so offline
        // edits or offline ZIP-imported files (.sty, .tex, etc.) are pushed to the Leader.
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          entry.serverSynced = false;
          this.syncDocWithServer(docId, entry);
        }
      });
    }

    doc.on('update', onUpdate);
    this.openDocs.set(docId, entry);
    this.syncDocWithServer(docId, entry);

    return doc;
  }

  /**
   * Ensures every text document registered in the project manifest is opened so its
   * local IndexedDB state (e.g. offline ZIP imports or edits to unopened .sty/.tex files)
   * synchronizes with the Leader automatically.
   */
  public syncAllManifestDocs(): void {
    if (this.destroyed) return;
    for (const entry of this.getFilesMap().values()) {
      if (entry.kind === 'doc' && entry.docId && !this.openDocs.has(entry.docId)) {
        this.openDoc(entry.docId);
      }
    }
  }

  /**
   * Waits for local IndexedDB hydration and in-flight Yjs WebSocket handshakes across all
   * project documents before triggering a server-side compilation.
   */
  public async flushPendingSync(timeoutMs: number = 2500): Promise<void> {
    if (this.destroyed) return;
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(0, deadline - Date.now());

    await Promise.race([
      this.manifestIdbReady,
      new Promise<void>((r) => setTimeout(r, remaining())),
    ]);

    this.syncAllManifestDocs();

    const pendingIdb = Array.from(this.openDocs.values()).map((e) => e.idbReady);
    if (pendingIdb.length > 0 && remaining() > 0) {
      await Promise.race([
        Promise.all(pendingIdb),
        new Promise<void>((r) => setTimeout(r, remaining())),
      ]);
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN && remaining() > 0) {
      while (Date.now() < deadline && this.ws && this.ws.readyState === WebSocket.OPEN) {
        const allSynced = Array.from(this.openDocs.values()).every((e) => e.serverSynced);
        if (allSynced) break;
        await new Promise<void>((r) => setTimeout(r, 25));
      }
      // Small grace tick so outgoing WebSocket SYNC_STEP_2 frames reach the Leader before POST /compile
      await new Promise<void>((r) => setTimeout(r, Math.min(60, remaining())));
    }
  }

  private syncManifestWithServer(pushLocalState: boolean): void {
    this.sendFrame({
      channel: WireChannel.MANIFEST_SYNC,
      subType: SyncSubType.SYNC_STEP_1,
      scope: this.projectId,
      payload: Y.encodeStateVector(this.manifestDoc),
    });
    if (pushLocalState) {
      const state = Y.encodeStateAsUpdate(this.manifestDoc);
      if (state.byteLength > 2) {
        this.sendFrame({
          channel: WireChannel.MANIFEST_SYNC,
          subType: SyncSubType.SYNC_STEP_2,
          scope: this.projectId,
          payload: state,
        });
      }
    }
  }

  private syncDocWithServer(docId: string, entry: OpenedDoc): void {
    this.sendFrame({
      channel: WireChannel.DOC_SYNC,
      subType: SyncSubType.OPEN_DOC,
      scope: `${this.projectId}/${docId}`,
      payload: new Uint8Array(0),
    });
    this.sendFrame({
      channel: WireChannel.DOC_SYNC,
      subType: SyncSubType.SYNC_STEP_1,
      scope: `${this.projectId}/${docId}`,
      payload: Y.encodeStateVector(entry.doc),
    });
  }

  public closeDoc(docId: string): void {
    const entry = this.openDocs.get(docId);
    if (!entry) return;
    entry.doc.off('update', entry.onUpdate);
    void entry.idb?.destroy();
    entry.doc.destroy();
    this.openDocs.delete(docId);
    this.sendFrame({
      channel: WireChannel.DOC_SYNC,
      subType: SyncSubType.CLOSE_DOC,
      scope: `${this.projectId}/${docId}`,
      payload: new Uint8Array(0),
    });
  }

  public getOpenDocsTextMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of this.listFiles()) {
      if (f.kind === 'doc' && f.docId) {
        const opened = this.openDocs.get(f.docId);
        if (opened) {
          out[f.path] = opened.doc.getText('source').toString();
        }
      }
    }
    return out;
  }

  /**
   * Loads text contents for ALL text documents in the project (even closed tabs!)
   * so full-project search, multi-file outline, and AST word count work across 100% of files (FUN-08).
   */
  public async loadAllProjectDocsTextMap(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};

    // 1. Try authoritative snapshot from connected node first
    if (this.activeNodeUrl) {
      try {
        const remote = await NodeApi.getProjectFiles(
          this.activeNodeUrl,
          this.projectToken,
          this.projectId
        );
        Object.assign(out, remote.docs);
      } catch {}
    }

    // 2. Overlay any live open docs or hydrate missing docs from local IndexedDB
    for (const f of this.listFiles()) {
      if (f.kind !== 'doc' || !f.docId) continue;
      const opened = this.openDocs.get(f.docId);
      if (opened) {
        out[f.path] = opened.doc.getText('source').toString();
      } else if (out[f.path] === undefined && typeof indexedDB !== 'undefined') {
        const tempDoc = new Y.Doc();
        const tempIdb = new IndexeddbPersistence(
          `texmesh-doc-${this.projectId}-${f.docId}`,
          tempDoc
        );
        try {
          await Promise.race([
            tempIdb.whenSynced,
            new Promise((resolve) => setTimeout(resolve, 400)),
          ]);
          out[f.path] = tempDoc.getText('source').toString();
        } finally {
          void tempIdb.destroy();
          tempDoc.destroy();
        }
      }
    }

    return out;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.tokenRefreshTimer) {
      clearInterval(this.tokenRefreshTimer);
      this.tokenRefreshTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'session destroy');
      } catch {}
      this.ws = null;
    }
    for (const docId of Array.from(this.openDocs.keys())) {
      this.closeDoc(docId);
    }
    void this.manifestIdb?.destroy();
    this.awareness.destroy();
    this.manifestDoc.destroy();
  }

  private scheduleReconnect(): void {
    if (this.destroyed) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delayMs = Math.min(8000, 1000 * Math.pow(1.5, this.reconnectAttempt));
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      void this.connect();
    }, delayMs);
  }

  private sendFrame(frame: {
    channel: WireChannel;
    subType: number;
    scope: string;
    payload: Uint8Array;
  }): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encodeWireFrame(frame));
    }
  }

  private handleInbound(raw: Uint8Array): void {
    try {
      const frame = decodeWireFrame(raw);

      if (frame.channel === WireChannel.MANIFEST_SYNC) {
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          this.sendFrame({
            channel: WireChannel.MANIFEST_SYNC,
            subType: SyncSubType.SYNC_STEP_2,
            scope: this.projectId,
            payload: Y.encodeStateAsUpdate(this.manifestDoc, frame.payload),
          });
        } else if (
          frame.subType === SyncSubType.SYNC_STEP_2 ||
          frame.subType === SyncSubType.UPDATE
        ) {
          Y.applyUpdate(this.manifestDoc, frame.payload, 'remote');
        }
        return;
      }

      if (frame.channel === WireChannel.DOC_SYNC) {
        const docId = frame.scope.includes('/')
          ? frame.scope.split('/').slice(1).join('/')
          : frame.scope;
        const entry = this.openDocs.get(docId);
        if (!entry) return;
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          this.sendFrame({
            channel: WireChannel.DOC_SYNC,
            subType: SyncSubType.SYNC_STEP_2,
            scope: `${this.projectId}/${docId}`,
            payload: Y.encodeStateAsUpdate(entry.doc, frame.payload),
          });
          if (entry.idbLoaded) {
            entry.serverSynced = true;
          }
        } else if (
          frame.subType === SyncSubType.SYNC_STEP_2 ||
          frame.subType === SyncSubType.UPDATE
        ) {
          Y.applyUpdate(entry.doc, frame.payload, 'remote');
        }
        return;
      }

      if (frame.channel === WireChannel.AWARENESS) {
        applyAwarenessUpdate(this.awareness, frame.payload, 'remote');
        return;
      }

      if (frame.channel === WireChannel.ROOM_EVENT) {
        const evt = decodeJsonPayload<{ topic: string; payload: CompileResult }>(frame.payload);
        if (evt.topic === 'compile:started' || evt.topic === 'compile:finished') {
          this.onCompileEvent?.(evt.topic, evt.payload);
        }
      }
    } catch {}
  }
}
