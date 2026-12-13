import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import type { WebSocket } from 'ws';
import {
  SyncSubType,
  WireChannel,
  canEditRole,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  randomHex,
  type CommentThread,
  type PeerRole,
  type ProjectManifestEntry,
  type SnapshotFileContent,
} from '@texmesh/protocol';
import type { NodeStore, SnapshotRecord } from '../db/store.js';

export const MANIFEST_DOC_ID = '__manifest__';
const UPSTREAM_ORIGIN = 'upstream-leader';
const INTERNAL_ORIGIN = 'internal-system';

export interface RoomClient {
  id: string;
  ws: WebSocket;
  userId: string;
  email: string;
  alias: string;
  role: PeerRole;
  isReplica: boolean;
  openDocIds: Set<string>;
  awarenessClientIds: Set<number>;
}

interface ManagedDoc {
  doc: Y.Doc;
  dirty: boolean;
}

interface ActiveProjectRoom {
  projectId: string;
  manifest: ManagedDoc;
  docs: Map<string, ManagedDoc>;
  awareness: Awareness;
  clients: Set<RoomClient>;
}

export type LocalMutationListener = (
  projectId: string,
  docId: string,
  update: Uint8Array
) => void;

const DEFAULT_MAIN_TEX = `\\documentclass[12pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}

\\title{Nuevo Documento en TeXMesh}
\\author{Equipo Colaborativo}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Introducción}
\\label{sec:intro}
Bienvenido a \\textbf{TeXMesh}: edición colaborativa local-first con compilación LaTeX distribuida.

\\begin{equation}
  E = mc^2
\\end{equation}

\\section{Metodología}
\\label{sec:metodologia}
Referencia interna a la Sección~\\ref{sec:intro}.

\\end{document}
`;

export class YjsHub {
  private readonly store: NodeStore;
  private readonly rooms = new Map<string, ActiveProjectRoom>();
  private readonly mutationListeners = new Set<LocalMutationListener>();
  private readonly flushTimer: ReturnType<typeof setInterval>;

  constructor(store: NodeStore, options: { flushIntervalMs?: number } = {}) {
    this.store = store;
    const interval = options.flushIntervalMs ?? 1500;
    this.flushTimer = setInterval(() => this.flushDirty(), interval);
    this.flushTimer.unref();
  }

  public onLocalMutation(listener: LocalMutationListener): () => void {
    this.mutationListeners.add(listener);
    return () => this.mutationListeners.delete(listener);
  }

  public getOrLoadRoom(projectId: string): ActiveProjectRoom {
    let room = this.rooms.get(projectId);
    if (room) return room;

    const manifestDoc = new Y.Doc();
    const persisted = this.store.getYjsState(projectId, MANIFEST_DOC_ID);
    if (persisted && persisted.byteLength > 0) {
      Y.applyUpdate(manifestDoc, persisted, INTERNAL_ORIGIN);
    }

    const managedManifest: ManagedDoc = { doc: manifestDoc, dirty: false };
    const awareness = new Awareness(manifestDoc);

    room = {
      projectId,
      manifest: managedManifest,
      docs: new Map(),
      awareness,
      clients: new Set(),
    };

    manifestDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === INTERNAL_ORIGIN) return;
      managedManifest.dirty = true;
      this.broadcastFrame(
        room!,
        encodeWireFrame({
          channel: WireChannel.MANIFEST_SYNC,
          subType: SyncSubType.UPDATE,
          scope: projectId,
          payload: update,
        }),
        typeof origin === 'string' ? origin : undefined
      );
      if (origin !== UPSTREAM_ORIGIN) {
        for (const l of this.mutationListeners) {
          l(projectId, MANIFEST_DOC_ID, update);
        }
      }
    });

    this.rooms.set(projectId, room);
    return room;
  }

  public getOrLoadDoc(projectId: string, docId: string): Y.Doc {
    if (docId === MANIFEST_DOC_ID) {
      return this.getOrLoadRoom(projectId).manifest.doc;
    }
    const room = this.getOrLoadRoom(projectId);
    const existing = room.docs.get(docId);
    if (existing) return existing.doc;

    const doc = new Y.Doc();
    const persisted = this.store.getYjsState(projectId, docId);
    if (persisted && persisted.byteLength > 0) {
      Y.applyUpdate(doc, persisted, INTERNAL_ORIGIN);
    }

    const managed: ManagedDoc = { doc, dirty: false };
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === INTERNAL_ORIGIN) return;
      managed.dirty = true;
      const scope = `${projectId}/${docId}`;
      const frame = encodeWireFrame({
        channel: WireChannel.DOC_SYNC,
        subType: SyncSubType.UPDATE,
        scope,
        payload: update,
      });
      const skipClientId = typeof origin === 'string' ? origin : undefined;
      for (const client of room.clients) {
        if (client.id === skipClientId) continue;
        if (client.isReplica || client.openDocIds.has(docId)) {
          safeSend(client.ws, frame);
        }
      }
      if (origin !== UPSTREAM_ORIGIN) {
        for (const l of this.mutationListeners) {
          l(projectId, docId, update);
        }
      }
    });

    room.docs.set(docId, managed);
    return doc;
  }

  public seedProjectIfEmpty(projectId: string, projectName?: string): void {
    const room = this.getOrLoadRoom(projectId);
    const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    if (filesMap.size > 0) return;

    const mainDocId = `doc_${randomHex(6)}`;
    const bibDocId = `doc_${randomHex(6)}`;
    const now = Date.now();

    room.manifest.doc.transact(() => {
      filesMap.set(mainDocId, {
        fileId: mainDocId,
        path: 'main.tex',
        kind: 'doc',
        docId: mainDocId,
        updatedAt: now,
      });
      filesMap.set(bibDocId, {
        fileId: bibDocId,
        path: 'references.bib',
        kind: 'doc',
        docId: bibDocId,
        updatedAt: now,
      });
    }, 'seed');

    const mainDoc = this.getOrLoadDoc(projectId, mainDocId);
    const title = projectName ? projectName.replace(/[\\{}]/g, '') : 'Nuevo Documento en TeXMesh';
    mainDoc.transact(() => {
      mainDoc.getText('source').insert(0, DEFAULT_MAIN_TEX.replace('Nuevo Documento en TeXMesh', title));
    }, 'seed');

    const bibDoc = this.getOrLoadDoc(projectId, bibDocId);
    bibDoc.transact(() => {
      bibDoc.getText('source').insert(
        0,
        `@article{lamport1994,\n  author  = {Leslie Lamport},\n  title   = {LaTeX: A Document Preparation System},\n  journal = {Addison-Wesley},\n  year    = {1994}\n}\n`
      );
    }, 'seed');

    this.flushDirty();
  }

  public attachClient(projectId: string, client: Omit<RoomClient, 'openDocIds' | 'awarenessClientIds'>): RoomClient {
    const room = this.getOrLoadRoom(projectId);
    const fullClient: RoomClient = {
      ...client,
      openDocIds: new Set(),
      awarenessClientIds: new Set(),
    };
    room.clients.add(fullClient);

    // Enviar SyncStep1 inicial del manifestDoc + Awareness actual
    safeSend(
      fullClient.ws,
      encodeWireFrame({
        channel: WireChannel.MANIFEST_SYNC,
        subType: SyncSubType.SYNC_STEP_1,
        scope: projectId,
        payload: Y.encodeStateVector(room.manifest.doc),
      })
    );
    const awarenessClients = Array.from(room.awareness.getStates().keys());
    if (awarenessClients.length > 0) {
      safeSend(
        fullClient.ws,
        encodeWireFrame({
          channel: WireChannel.AWARENESS,
          subType: 0,
          scope: projectId,
          payload: encodeAwarenessUpdate(room.awareness, awarenessClients),
        })
      );
    }

    return fullClient;
  }

  public detachClient(projectId: string, client: RoomClient): void {
    const room = this.rooms.get(projectId);
    if (!room) return;
    room.clients.delete(client);
    if (client.awarenessClientIds.size > 0) {
      const removed = Array.from(client.awarenessClientIds);
      removeAwarenessStates(room.awareness, removed, client.id);
      const update = encodeAwarenessUpdate(room.awareness, removed);
      this.broadcastFrame(
        room,
        encodeWireFrame({
          channel: WireChannel.AWARENESS,
          subType: 0,
          scope: projectId,
          payload: update,
        }),
        client.id
      );
    }
    this.flushDirty();
  }

  public handleClientFrame(projectId: string, client: RoomClient, raw: Uint8Array): void {
    const frame = decodeWireFrame(raw);
    const room = this.getOrLoadRoom(projectId);

    switch (frame.channel) {
      case WireChannel.MANIFEST_SYNC: {
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          const diff = Y.encodeStateAsUpdate(room.manifest.doc, frame.payload);
          safeSend(
            client.ws,
            encodeWireFrame({
              channel: WireChannel.MANIFEST_SYNC,
              subType: SyncSubType.SYNC_STEP_2,
              scope: projectId,
              payload: diff,
            })
          );
          return;
        }
        if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
          if (!client.isReplica && !canEditRole(client.role)) {
            return;
          }
          Y.applyUpdate(room.manifest.doc, frame.payload, client.id);
        }
        return;
      }

      case WireChannel.DOC_SYNC: {
        const docId = frame.scope.includes('/') ? frame.scope.split('/').slice(1).join('/') : frame.scope;
        if (!docId) return;

        if (frame.subType === SyncSubType.OPEN_DOC) {
          client.openDocIds.add(docId);
          const doc = this.getOrLoadDoc(projectId, docId);
          safeSend(
            client.ws,
            encodeWireFrame({
              channel: WireChannel.DOC_SYNC,
              subType: SyncSubType.SYNC_STEP_1,
              scope: `${projectId}/${docId}`,
              payload: Y.encodeStateVector(doc),
            })
          );
          return;
        }

        if (frame.subType === SyncSubType.CLOSE_DOC) {
          client.openDocIds.delete(docId);
          return;
        }

        const doc = this.getOrLoadDoc(projectId, docId);
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          const wasOpen = client.openDocIds.has(docId);
          client.openDocIds.add(docId);
          const diff = Y.encodeStateAsUpdate(doc, frame.payload);
          safeSend(
            client.ws,
            encodeWireFrame({
              channel: WireChannel.DOC_SYNC,
              subType: SyncSubType.SYNC_STEP_2,
              scope: `${projectId}/${docId}`,
              payload: diff,
            })
          );
          if (!wasOpen) {
            safeSend(
              client.ws,
              encodeWireFrame({
                channel: WireChannel.DOC_SYNC,
                subType: SyncSubType.SYNC_STEP_1,
                scope: `${projectId}/${docId}`,
                payload: Y.encodeStateVector(doc),
              })
            );
          }
          return;
        }

        if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
          if (!client.isReplica && !canEditRole(client.role)) {
            return;
          }
          client.openDocIds.add(docId);
          Y.applyUpdate(doc, frame.payload, client.id);
        }
        return;
      }

      case WireChannel.AWARENESS: {
        const before = new Set(room.awareness.getStates().keys());
        applyAwarenessUpdate(room.awareness, frame.payload, client.id);
        for (const cid of room.awareness.getStates().keys()) {
          if (!before.has(cid)) client.awarenessClientIds.add(cid);
        }
        this.broadcastFrame(room, raw, client.id);
        return;
      }

      case WireChannel.ROOM_EVENT: {
        this.broadcastFrame(room, raw, client.id);
        return;
      }

      default:
        return;
    }
  }

  public applyUpstreamUpdate(projectId: string, docId: string, update: Uint8Array): void {
    const doc = this.getOrLoadDoc(projectId, docId);
    Y.applyUpdate(doc, update, UPSTREAM_ORIGIN);
  }

  public encodeStateVector(projectId: string, docId: string): Uint8Array {
    const doc = this.getOrLoadDoc(projectId, docId);
    return Y.encodeStateVector(doc);
  }

  public encodeStateAsUpdate(projectId: string, docId: string, targetSv?: Uint8Array): Uint8Array {
    const doc = this.getOrLoadDoc(projectId, docId);
    return targetSv ? Y.encodeStateAsUpdate(doc, targetSv) : Y.encodeStateAsUpdate(doc);
  }

  public broadcastRoomEvent(projectId: string, topic: string, payload: unknown): void {
    const room = this.rooms.get(projectId);
    if (!room) return;
    const frame = encodeWireFrame({
      channel: WireChannel.ROOM_EVENT,
      subType: 0,
      scope: projectId,
      payload: encodeJsonPayload({ topic, payload }),
    });
    this.broadcastFrame(room, frame);
  }

  public listManifestEntries(projectId: string): ProjectManifestEntry[] {
    const room = this.getOrLoadRoom(projectId);
    const map = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    return Array.from(map.values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  public listComments(projectId: string): CommentThread[] {
    const room = this.getOrLoadRoom(projectId);
    return room.manifest.doc.getArray<CommentThread>('comments').toArray();
  }

  public exportProjectFiles(projectId: string): {
    docs: Record<string, string>;
    blobs: Record<string, string>;
    entries: ProjectManifestEntry[];
  } {
    const entries = this.listManifestEntries(projectId);
    const docs: Record<string, string> = {};
    const blobs: Record<string, string> = {};

    for (const entry of entries) {
      if (entry.kind === 'blob' && entry.blobHash) {
        blobs[entry.path] = entry.blobHash;
      } else if (entry.kind === 'doc' && entry.docId) {
        const doc = this.getOrLoadDoc(projectId, entry.docId);
        docs[entry.path] = doc.getText('source').toString();
      }
    }

    return { docs, blobs, entries };
  }

  public createSnapshot(projectId: string, label: string, authorEmail: string): SnapshotRecord {
    const { docs, blobs } = this.exportProjectFiles(projectId);
    const files: SnapshotFileContent[] = [];
    for (const [p, content] of Object.entries(docs)) {
      files.push({ path: p, kind: 'doc', content });
    }
    for (const [p, blobHash] of Object.entries(blobs)) {
      files.push({ path: p, kind: 'blob', blobHash });
    }
    const snap: SnapshotRecord = {
      id: `snap_${randomHex(6)}`,
      projectId,
      label: label.trim() || `Snapshot ${new Date().toISOString().slice(0, 16)}`,
      authorEmail,
      files,
      fileCount: files.length,
      createdAt: Date.now(),
    };
    this.store.saveSnapshot(snap);
    return snap;
  }

  public restoreSnapshot(projectId: string, snapshotId: string): SnapshotRecord {
    const snap = this.store.getSnapshot(projectId, snapshotId);
    if (!snap) {
      throw new Error(`Snapshot no encontrado: ${snapshotId}`);
    }
    const room = this.getOrLoadRoom(projectId);
    const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    const existingByPath = new Map<string, ProjectManifestEntry>();
    for (const entry of filesMap.values()) {
      existingByPath.set(entry.path, entry);
    }

    const keepIds = new Set<string>();
    const now = Date.now();

    room.manifest.doc.transact(() => {
      for (const file of snap.files) {
        const existing = existingByPath.get(file.path);
        if (file.kind === 'doc') {
          const docId = existing?.kind === 'doc' && existing.docId ? existing.docId : `doc_${randomHex(6)}`;
          const fileId = existing?.fileId ?? docId;
          keepIds.add(fileId);
          filesMap.set(fileId, {
            fileId,
            path: file.path,
            kind: 'doc',
            docId,
            updatedAt: now,
          });
          const doc = this.getOrLoadDoc(projectId, docId);
          doc.transact(() => {
            const yText = doc.getText('source');
            yText.delete(0, yText.length);
            if (file.content) yText.insert(0, file.content);
          }, 'snapshot-restore');
        } else if (file.kind === 'blob' && file.blobHash) {
          const fileId = existing?.fileId ?? `blob_${randomHex(6)}`;
          keepIds.add(fileId);
          filesMap.set(fileId, {
            fileId,
            path: file.path,
            kind: 'blob',
            blobHash: file.blobHash,
            updatedAt: now,
          });
        }
      }

      for (const key of Array.from(filesMap.keys())) {
        if (!keepIds.has(key)) {
          filesMap.delete(key);
        }
      }
    }, 'snapshot-restore');

    this.flushDirty();
    return snap;
  }

  public flushDirty(): void {
    const batch: Array<{ projectId: string; docId: string; state: Uint8Array }> = [];
    for (const room of this.rooms.values()) {
      if (room.manifest.dirty) {
        room.manifest.dirty = false;
        batch.push({
          projectId: room.projectId,
          docId: MANIFEST_DOC_ID,
          state: Y.encodeStateAsUpdate(room.manifest.doc),
        });
      }
      for (const [docId, managed] of room.docs.entries()) {
        if (managed.dirty) {
          managed.dirty = false;
          batch.push({
            projectId: room.projectId,
            docId,
            state: Y.encodeStateAsUpdate(managed.doc),
          });
        }
      }
    }
    if (batch.length > 0) {
      this.store.saveYjsStatesBatch(batch);
    }
  }

  public close(): void {
    clearInterval(this.flushTimer);
    this.flushDirty();
    for (const room of this.rooms.values()) {
      for (const client of room.clients) {
        try {
          client.ws.close(1001, 'node shutdown');
        } catch {}
      }
      room.awareness.destroy();
      room.manifest.doc.destroy();
      for (const d of room.docs.values()) {
        d.doc.destroy();
      }
    }
    this.rooms.clear();
  }

  private broadcastFrame(room: ActiveProjectRoom, frame: Uint8Array, skipClientId?: string): void {
    for (const client of room.clients) {
      if (client.id === skipClientId) continue;
      safeSend(client.ws, frame);
    }
  }
}

function safeSend(ws: WebSocket, data: Uint8Array): void {
  if (ws.readyState === 1 /* OPEN */) {
    ws.send(data);
  }
}
