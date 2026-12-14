import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import type { WebSocket } from 'ws';
import {
  SyncSubType,
  WireChannel,
  canEditRole,
  decodeJsonPayload,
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
const ROOM_IDLE_EVICT_MS = 5 * 60_000;
const AUTO_SNAPSHOT_MIN_INTERVAL_MS = 5 * 60_000;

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
  lastActiveAt: number;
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
\\usepackage{hyperref}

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
Referencia interna a la Sección~\\ref{sec:intro} y cita bibliográfica~\\cite{lamport1994}.

\\bibliographystyle{plain}
\\bibliography{references}

\\end{document}
`;

function extractAwarenessClientIds(payload: Uint8Array): number[] {
  const ids: number[] = [];
  try {
    const dec = decoding.createDecoder(payload);
    const len = decoding.readVarUint(dec);
    for (let i = 0; i < len; i++) {
      const clientId = decoding.readVarUint(dec);
      decoding.readVarUint(dec); // clock
      decoding.readVarString(dec); // state JSON
      ids.push(clientId);
    }
  } catch {}
  return ids;
}

export class YjsHub {
  private readonly store: NodeStore;
  private readonly rooms = new Map<string, ActiveProjectRoom>();
  private readonly mutationListeners = new Set<LocalMutationListener>();
  private readonly flushTimer: ReturnType<typeof setInterval>;

  constructor(store: NodeStore, options: { flushIntervalMs?: number } = {}) {
    this.store = store;
    const interval = options.flushIntervalMs ?? 1500;
    this.flushTimer = setInterval(() => {
      this.flushDirty();
      this.evictIdleRooms();
    }, interval);
    this.flushTimer.unref();
  }

  public onLocalMutation(listener: LocalMutationListener): () => void {
    this.mutationListeners.add(listener);
    return () => this.mutationListeners.delete(listener);
  }

  public getOrLoadRoom(projectId: string): ActiveProjectRoom {
    let room = this.rooms.get(projectId);
    if (room) {
      room.lastActiveAt = Date.now();
      return room;
    }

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
      lastActiveAt: Date.now(),
    };

    manifestDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === INTERNAL_ORIGIN) return;
      managedManifest.dirty = true;
      room!.lastActiveAt = Date.now();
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
      room.lastActiveAt = Date.now();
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

  public seedProjectIfEmpty(
    projectId: string,
    projectName?: string,
    customDocs?: Record<string, string>
  ): void {
    const room = this.getOrLoadRoom(projectId);
    const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    if (filesMap.size > 0) return;

    const now = Date.now();
    if (customDocs && Object.keys(customDocs).length > 0) {
      room.manifest.doc.transact(() => {
        for (const [filePath, content] of Object.entries(customDocs)) {
          const docId = `doc_${randomHex(6)}`;
          filesMap.set(docId, {
            fileId: docId,
            path: filePath,
            kind: 'doc',
            docId,
            updatedAt: now,
          });
          const doc = this.getOrLoadDoc(projectId, docId);
          doc.transact(() => {
            doc.getText('source').insert(0, content);
          }, 'seed');
        }
      }, 'seed');
      this.flushDirty();
      return;
    }

    const mainDocId = `doc_${randomHex(6)}`;
    const bibDocId = `doc_${randomHex(6)}`;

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
      mainDoc
        .getText('source')
        .insert(0, DEFAULT_MAIN_TEX.replace('Nuevo Documento en TeXMesh', title));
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

  public copyProjectContents(sourceProjectId: string, targetProjectId: string): void {
    const { docs, blobs, folders } = this.exportProjectFiles(sourceProjectId);
    const targetRoom = this.getOrLoadRoom(targetProjectId);
    const filesMap = targetRoom.manifest.doc.getMap<ProjectManifestEntry>('files');
    const now = Date.now();

    targetRoom.manifest.doc.transact(() => {
      for (const folderPath of folders) {
        const fid = `fld_${randomHex(6)}`;
        filesMap.set(fid, {
          fileId: fid,
          path: folderPath,
          kind: 'folder',
          updatedAt: now,
        });
      }
      for (const [filePath, content] of Object.entries(docs)) {
        const docId = `doc_${randomHex(6)}`;
        filesMap.set(docId, {
          fileId: docId,
          path: filePath,
          kind: 'doc',
          docId,
          updatedAt: now,
        });
        const doc = this.getOrLoadDoc(targetProjectId, docId);
        doc.transact(() => {
          doc.getText('source').insert(0, content);
        }, 'copy-project');
      }
      for (const [filePath, blobHash] of Object.entries(blobs)) {
        const bid = `blob_${randomHex(6)}`;
        filesMap.set(bid, {
          fileId: bid,
          path: filePath,
          kind: 'blob',
          blobHash,
          updatedAt: now,
        });
      }
    }, 'copy-project');
    this.flushDirty();
  }

  public attachClient(
    projectId: string,
    client: Omit<RoomClient, 'openDocIds' | 'awarenessClientIds'>
  ): RoomClient {
    const room = this.getOrLoadRoom(projectId);
    const fullClient: RoomClient = {
      ...client,
      openDocIds: new Set(),
      awarenessClientIds: new Set(),
    };
    room.clients.add(fullClient);
    room.lastActiveAt = Date.now();

    safeSend(
      fullClient.ws,
      encodeWireFrame({
        channel: WireChannel.MANIFEST_SYNC,
        subType: SyncSubType.SYNC_STEP_1,
        scope: projectId,
        payload: Y.encodeStateVector(room.manifest.doc),
      })
    );

    if (!fullClient.isReplica) {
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
    }

    return fullClient;
  }

  public detachClient(projectId: string, client: RoomClient): void {
    const room = this.rooms.get(projectId);
    if (!room) return;
    room.clients.delete(client);
    room.lastActiveAt = Date.now();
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
        client.id,
        true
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
        const docId = frame.scope.includes('/')
          ? frame.scope.split('/').slice(1).join('/')
          : frame.scope;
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
        if (client.isReplica) return;
        const decodedIds = extractAwarenessClientIds(frame.payload);
        applyAwarenessUpdate(room.awareness, frame.payload, client.id);
        for (const cid of decodedIds) {
          if (room.awareness.getStates().has(cid)) {
            client.awarenessClientIds.add(cid);
          }
        }
        this.broadcastFrame(room, raw, client.id, true);
        return;
      }

      case WireChannel.ROOM_EVENT: {
        try {
          const evt = decodeJsonPayload<{ topic?: string; payload?: unknown }>(frame.payload);
          // Permitir a todos los miembros autenticados (incluidos VIEWER) enviar chat validado (LOG-07)
          if (evt.topic === 'chat:send') {
            const msgData = evt.payload as { body?: string; id?: string } | undefined;
            const text = (msgData?.body ?? '').trim().slice(0, 4000);
            if (!text) return;
            room.manifest.doc.transact(() => {
              room.manifest.doc.getArray('chat').push([
                {
                  id:
                    typeof msgData?.id === 'string' && msgData.id.startsWith('chat_')
                      ? msgData.id.slice(0, 32)
                      : `chat_${randomHex(6)}`,
                  authorId: client.userId,
                  authorAlias: client.alias,
                  body: text,
                  createdAt: Date.now(),
                },
              ]);
            }, 'chat-server');
            return;
          }

          // Impedir falsificación de eventos reservados del servidor o por VIEWERs (SEC-08)
          if (
            !evt.topic ||
            evt.topic.startsWith('compile:') ||
            (!client.isReplica && !canEditRole(client.role))
          ) {
            return;
          }
          this.broadcastFrame(room, raw, client.id, true);
        } catch {}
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
    this.broadcastFrame(room, frame, undefined, true);
  }

  public listManifestEntries(projectId: string): ProjectManifestEntry[] {
    const room = this.getOrLoadRoom(projectId);
    const map = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    return Array.from(map.values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  public listComments(projectId: string): CommentThread[] {
    const room = this.getOrLoadRoom(projectId);
    const threadsMap = room.manifest.doc.getMap<CommentThread>('commentThreads');
    if (threadsMap.size > 0) {
      return Array.from(threadsMap.values()).sort((a, b) => a.createdAt - b.createdAt);
    }
    return room.manifest.doc.getArray<CommentThread>('comments').toArray();
  }

  public exportProjectFiles(projectId: string): {
    docs: Record<string, string>;
    blobs: Record<string, string>;
    folders: string[];
    entries: ProjectManifestEntry[];
  } {
    const entries = this.listManifestEntries(projectId);
    const docs: Record<string, string> = {};
    const blobs: Record<string, string> = {};
    const folders: string[] = [];

    for (const entry of entries) {
      if (entry.kind === 'folder') {
        folders.push(entry.path);
      } else if (entry.kind === 'blob' && entry.blobHash) {
        blobs[entry.path] = entry.blobHash;
      } else if (entry.kind === 'doc' && entry.docId) {
        const doc = this.getOrLoadDoc(projectId, entry.docId);
        docs[entry.path] = doc.getText('source').toString();
      }
    }

    return { docs, blobs, folders, entries };
  }

  public createSnapshot(
    projectId: string,
    label: string,
    authorEmail: string,
    auto: boolean = false
  ): SnapshotRecord {
    const { docs, blobs, folders } = this.exportProjectFiles(projectId);
    const files: SnapshotFileContent[] = [];
    for (const f of folders) {
      files.push({ path: f, kind: 'folder' });
    }
    for (const [p, content] of Object.entries(docs)) {
      files.push({ path: p, kind: 'doc', content });
    }
    for (const [p, blobHash] of Object.entries(blobs)) {
      files.push({ path: p, kind: 'blob', blobHash });
    }
    const snap: SnapshotRecord = {
      id: `snap_${randomHex(6)}`,
      projectId,
      label:
        label.trim() ||
        (auto ? 'Auto-checkpoint' : `Version ${new Date().toISOString().slice(0, 16)}`),
      authorEmail,
      files,
      fileCount: files.filter((f) => f.kind !== 'folder').length,
      auto,
      createdAt: Date.now(),
    };
    this.store.saveSnapshot(snap);
    return snap;
  }

  public maybeCreateAutoSnapshot(projectId: string, authorEmail: string): SnapshotRecord | null {
    const existing = this.store.listSnapshots(projectId, 1);
    const latestMeta = existing[0];
    if (latestMeta && Date.now() - latestMeta.createdAt < AUTO_SNAPSHOT_MIN_INTERVAL_MS) {
      return null;
    }
    const { docs, blobs } = this.exportProjectFiles(projectId);
    if (Object.keys(docs).length === 0 && Object.keys(blobs).length === 0) return null;

    if (latestMeta) {
      const latestFull = this.store.getSnapshot(projectId, latestMeta.id);
      if (latestFull) {
        const prevDocs = new Map<string, string>();
        const prevBlobs = new Map<string, string>();
        for (const f of latestFull.files) {
          if (f.kind === 'doc') prevDocs.set(f.path, f.content ?? '');
          else if (f.kind === 'blob' && f.blobHash) prevBlobs.set(f.path, f.blobHash);
        }
        let changed =
          prevDocs.size !== Object.keys(docs).length ||
          prevBlobs.size !== Object.keys(blobs).length;
        if (!changed) {
          for (const [p, c] of Object.entries(docs)) {
            if (prevDocs.get(p) !== c) {
              changed = true;
              break;
            }
          }
        }
        if (!changed) {
          for (const [p, h] of Object.entries(blobs)) {
            if (prevBlobs.get(p) !== h) {
              changed = true;
              break;
            }
          }
        }
        if (!changed) return null;
      }
    }

    return this.createSnapshot(projectId, 'Auto-checkpoint', authorEmail, true);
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
        if (file.kind === 'folder') {
          const fileId = existing?.kind === 'folder' ? existing.fileId : `fld_${randomHex(6)}`;
          keepIds.add(fileId);
          filesMap.set(fileId, {
            fileId,
            path: file.path,
            kind: 'folder',
            updatedAt: now,
          });
        } else if (file.kind === 'doc') {
          const docId =
            existing?.kind === 'doc' && existing.docId ? existing.docId : `doc_${randomHex(6)}`;
          const fileId = existing?.kind === 'doc' ? existing.fileId : docId;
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
            if (yText.length > 0) yText.delete(0, yText.length);
            if (file.content) yText.insert(0, file.content);
          }, 'snapshot-restore');
        } else if (file.kind === 'blob' && file.blobHash) {
          const fileId = existing?.kind === 'blob' ? existing.fileId : `blob_${randomHex(6)}`;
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

  public restoreSnapshotFile(
    projectId: string,
    snapshotId: string,
    targetPath: string
  ): SnapshotFileContent {
    const snap = this.store.getSnapshot(projectId, snapshotId);
    if (!snap) {
      throw new Error(`Snapshot no encontrado: ${snapshotId}`);
    }
    const file = snap.files.find((f) => f.path === targetPath);
    if (!file) {
      throw new Error(`Archivo '${targetPath}' no encontrado en el snapshot ${snapshotId}`);
    }

    const room = this.getOrLoadRoom(projectId);
    const filesMap = room.manifest.doc.getMap<ProjectManifestEntry>('files');
    let existing: ProjectManifestEntry | undefined;
    for (const entry of filesMap.values()) {
      if (entry.path === targetPath) {
        existing = entry;
        break;
      }
    }

    const now = Date.now();
    room.manifest.doc.transact(() => {
      if (file.kind === 'doc') {
        const docId =
          existing?.kind === 'doc' && existing.docId ? existing.docId : `doc_${randomHex(6)}`;
        if (existing && existing.fileId !== docId && existing.kind !== 'doc') {
          filesMap.delete(existing.fileId);
        }
        const fileId = existing?.kind === 'doc' ? existing.fileId : docId;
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
          if (yText.length > 0) yText.delete(0, yText.length);
          if (file.content) yText.insert(0, file.content);
        }, 'snapshot-restore-file');
      } else if (file.kind === 'blob' && file.blobHash) {
        if (existing && existing.kind !== 'blob') {
          filesMap.delete(existing.fileId);
        }
        const fileId = existing?.kind === 'blob' ? existing.fileId : `blob_${randomHex(6)}`;
        filesMap.set(fileId, {
          fileId,
          path: file.path,
          kind: 'blob',
          blobHash: file.blobHash,
          updatedAt: now,
        });
      }
    }, 'snapshot-restore-file');

    this.flushDirty();
    return file;
  }

  public purgeProjectRoom(projectId: string): void {
    const room = this.rooms.get(projectId);
    if (!room) return;
    for (const client of room.clients) {
      try {
        client.ws.close(1001, 'project deleted');
      } catch {}
    }
    room.awareness.destroy();
    room.manifest.doc.destroy();
    for (const d of room.docs.values()) {
      d.doc.destroy();
    }
    this.rooms.delete(projectId);
  }

  private evictIdleRooms(): void {
    const now = Date.now();
    for (const [projectId, room] of this.rooms.entries()) {
      if (room.clients.size === 0 && now - room.lastActiveAt > ROOM_IDLE_EVICT_MS) {
        room.awareness.destroy();
        room.manifest.doc.destroy();
        for (const d of room.docs.values()) {
          d.doc.destroy();
        }
        this.rooms.delete(projectId);
      }
    }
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

  private broadcastFrame(
    room: ActiveProjectRoom,
    frame: Uint8Array,
    skipClientId?: string,
    skipReplicas: boolean = false
  ): void {
    for (const client of room.clients) {
      if (client.id === skipClientId) continue;
      if (skipReplicas && client.isReplica) continue;
      safeSend(client.ws, frame);
    }
  }
}

function safeSend(ws: WebSocket, data: Uint8Array): void {
  if (ws.readyState === 1 /* OPEN */) {
    ws.send(data);
  }
}
