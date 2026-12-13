import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import {
  SyncSubType,
  WireChannel,
  decodeJsonPayload,
  decodeWireFrame,
  encodeWireFrame,
  type CommentThread,
  type CompileResult,
  type LeaderInfo,
  type ProjectManifestEntry,
} from '@texmesh/protocol';
import { EdgeApi } from './api.js';

export type SessionConnState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface ProjectSessionOptions {
  projectId: string;
  edgeUrl: string;
  projectToken: string;
  /** Si el frontend está servido por un nodo local (localhost), se usa directamente */
  fixedNodeUrl?: string | null;
  user: { id: string; alias: string; color: string };
  onStateChange?: (state: SessionConnState, activeNodeUrl: string | null, leader: LeaderInfo | null) => void;
  onCompileEvent?: (topic: 'compile:started' | 'compile:finished', payload: unknown) => void;
}

interface OpenedDoc {
  doc: Y.Doc;
  idb: IndexeddbPersistence | null;
  onUpdate: (update: Uint8Array, origin: unknown) => void;
}

export class ProjectSession {
  public readonly projectId: string;
  public readonly manifestDoc: Y.Doc;
  public readonly awareness: Awareness;

  private readonly edgeUrl: string;
  private readonly projectToken: string;
  private readonly fixedNodeUrl: string | null;
  private readonly onStateChange?: ProjectSessionOptions['onStateChange'];
  private readonly onCompileEvent?: ProjectSessionOptions['onCompileEvent'];

  private manifestIdb: IndexeddbPersistence | null = null;
  private readonly openDocs = new Map<string, OpenedDoc>();
  private ws: WebSocket | null = null;
  private activeNodeUrl: string | null = null;
  private latestLeader: LeaderInfo | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;

  constructor(options: ProjectSessionOptions) {
    this.projectId = options.projectId;
    this.edgeUrl = options.edgeUrl;
    this.projectToken = options.projectToken;
    this.fixedNodeUrl = options.fixedNodeUrl ?? null;
    this.onStateChange = options.onStateChange;
    this.onCompileEvent = options.onCompileEvent;

    this.manifestDoc = new Y.Doc();
    this.awareness = new Awareness(this.manifestDoc);
    this.awareness.setLocalStateField('user', {
      id: options.user.id,
      name: options.user.alias,
      color: options.user.color,
      colorLight: options.user.color + '33',
    });

    if (typeof indexedDB !== 'undefined') {
      this.manifestIdb = new IndexeddbPersistence(`texmesh-manifest-${this.projectId}`, this.manifestDoc);
    }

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
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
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
  }

  public getActiveNodeUrl(): string | null {
    return this.activeNodeUrl;
  }

  public async connect(): Promise<void> {
    if (this.destroyed) return;
    this.onStateChange?.(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting', this.activeNodeUrl, this.latestLeader);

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

      // SyncStep1 para manifest y todos los docs abiertos
      this.sendFrame({
        channel: WireChannel.MANIFEST_SYNC,
        subType: SyncSubType.SYNC_STEP_1,
        scope: this.projectId,
        payload: Y.encodeStateVector(this.manifestDoc),
      });

      const localClientIds = Array.from(this.awareness.getStates().keys());
      if (localClientIds.length > 0) {
        this.sendFrame({
          channel: WireChannel.AWARENESS,
          subType: 0,
          scope: this.projectId,
          payload: encodeAwarenessUpdate(this.awareness, localClientIds),
        });
      }

      for (const [docId, entry] of this.openDocs.entries()) {
        this.sendFrame({
          channel: WireChannel.DOC_SYNC,
          subType: SyncSubType.SYNC_STEP_1,
          scope: `${this.projectId}/${docId}`,
          payload: Y.encodeStateVector(entry.doc),
        });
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

  public getCommentsArray(): Y.Array<CommentThread> {
    return this.manifestDoc.getArray<CommentThread>('comments');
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

  public upsertDocFile(filePath: string, content: string): ProjectManifestEntry {
    const cleanPath = filePath.replace(/^\/+/, '');
    const filesMap = this.getFilesMap();
    let existing: ProjectManifestEntry | null = null;
    filesMap.forEach((e) => {
      if (e.path === cleanPath) existing = e;
    });
    if (existing && (existing as ProjectManifestEntry).kind === 'doc' && (existing as ProjectManifestEntry).docId) {
      const target = existing as ProjectManifestEntry;
      const ydoc = this.openDoc(target.docId!);
      ydoc.transact(() => {
        const ytext = ydoc.getText('source');
        if (ytext.length > 0) ytext.delete(0, ytext.length);
        ytext.insert(0, content);
      });
      filesMap.set(target.fileId, { ...target, updatedAt: Date.now() });
      return target;
    }
    return this.createDocFile(cleanPath, content);
  }

  public createDocFile(filePath: string, initialContent: string = ''): ProjectManifestEntry {
    const id = `doc_${crypto.randomUUID().slice(0, 12)}`;
    const entry: ProjectManifestEntry = {
      fileId: id,
      path: filePath.replace(/^\/+/, ''),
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

  public addBlobFile(filePath: string, blobHash: string, size: number, mimeType: string): ProjectManifestEntry {
    const id = `blob_${crypto.randomUUID().slice(0, 12)}`;
    const entry: ProjectManifestEntry = {
      fileId: id,
      path: filePath.replace(/^\/+/, ''),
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
    const files = this.getFilesMap();
    const cur = files.get(fileId);
    if (!cur) return;
    files.set(fileId, {
      ...cur,
      path: newPath.replace(/^\/+/, ''),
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
    };

    doc.on('update', onUpdate);
    this.openDocs.set(docId, { doc, idb, onUpdate });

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
      payload: Y.encodeStateVector(doc),
    });

    return doc;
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

  public destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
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

  private sendFrame(frame: { channel: WireChannel; subType: number; scope: string; payload: Uint8Array }): void {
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
        } else if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
          Y.applyUpdate(this.manifestDoc, frame.payload, 'remote');
        }
        return;
      }

      if (frame.channel === WireChannel.DOC_SYNC) {
        const docId = frame.scope.includes('/') ? frame.scope.split('/').slice(1).join('/') : frame.scope;
        const entry = this.openDocs.get(docId);
        if (!entry) return;
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          this.sendFrame({
            channel: WireChannel.DOC_SYNC,
            subType: SyncSubType.SYNC_STEP_2,
            scope: `${this.projectId}/${docId}`,
            payload: Y.encodeStateAsUpdate(entry.doc, frame.payload),
          });
        } else if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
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
