import WebSocket from 'ws';
import {
  ReplicaSubType,
  SyncSubType,
  WireChannel,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  type ProjectSummary,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../blobs/cas.js';
import type { NodeStore } from '../db/store.js';
import { MANIFEST_DOC_ID, type YjsHub } from './yjs-hub.js';

export class ReplicaClient {
  private readonly nodeId: string;
  private readonly edgeUrl: string;
  private readonly authToken: string;
  private readonly store: NodeStore;
  private readonly cas: CasBlobStore;
  private readonly hub: YjsHub;

  private ws: WebSocket | null = null;
  private targetLeaderUrl: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private unbindMutation: (() => void) | null = null;
  private stopped = false;
  private readonly syncedProjects = new Set<string>();

  constructor(options: {
    nodeId: string;
    edgeUrl: string;
    authToken: string;
    store: NodeStore;
    cas: CasBlobStore;
    hub: YjsHub;
  }) {
    this.nodeId = options.nodeId;
    this.edgeUrl = options.edgeUrl.replace(/\/+$/, '');
    this.authToken = options.authToken;
    this.store = options.store;
    this.cas = options.cas;
    this.hub = options.hub;
  }

  public connectToLeader(leaderUrl: string): void {
    const normalized = leaderUrl.replace(/\/+$/, '');
    if (this.targetLeaderUrl === normalized && this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    this.disconnect();
    this.stopped = false;
    this.targetLeaderUrl = normalized;

    this.unbindMutation = this.hub.onLocalMutation((projectId, docId, update) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const scope = docId === MANIFEST_DOC_ID ? projectId : `${projectId}/${docId}`;
      this.ws.send(
        encodeWireFrame({
          channel: docId === MANIFEST_DOC_ID ? WireChannel.MANIFEST_SYNC : WireChannel.DOC_SYNC,
          subType: SyncSubType.UPDATE,
          scope,
          payload: update,
        })
      );
      if (docId === MANIFEST_DOC_ID && this.targetLeaderUrl) {
        void this.reconcileProjectBlobs(projectId, this.targetLeaderUrl);
      }
    });

    this.openSocket();
  }

  public disconnect(): void {
    this.stopped = true;
    this.targetLeaderUrl = null;
    this.syncedProjects.clear();
    if (this.unbindMutation) {
      this.unbindMutation();
      this.unbindMutation = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'replica disconnect');
      } catch {}
      this.ws = null;
    }
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private openSocket(): void {
    if (this.stopped || !this.targetLeaderUrl) return;
    const leaderUrl = this.targetLeaderUrl;
    const wsBase = leaderUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const url = `${wsBase}/ws/replica?nodeId=${encodeURIComponent(this.nodeId)}&token=${encodeURIComponent(this.authToken)}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.on('open', () => {
      void this.bootstrapReplication(ws, leaderUrl);
    });

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      this.handleInboundFrame(ws, leaderUrl, bytes);
    });

    const scheduleReconnect = () => {
      if (this.ws === ws) this.ws = null;
      if (this.stopped || !this.targetLeaderUrl) return;
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.openSocket(), 1500);
      this.reconnectTimer.unref();
    };

    ws.on('close', scheduleReconnect);
    ws.on('error', scheduleReconnect);
  }

  private async bootstrapReplication(ws: WebSocket, leaderUrl: string): Promise<void> {
    try {
      const projectIds = new Set<string>(this.store.listStoredProjectIds());

      // Obtener proyectos replicables del Edge
      if (this.authToken) {
        const res = await fetch(`${this.edgeUrl}/api/nodes/replicable-projects`, {
          headers: { Authorization: `Bearer ${this.authToken}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { projects: ProjectSummary[] };
          for (const p of data.projects) {
            projectIds.add(p.id);
            this.store.upsertLocalProject({
              id: p.id,
              name: p.name,
              mainFile: p.mainFile,
              compiler: p.compiler,
              updatedAt: p.updatedAt,
            });
          }
        }
      }

      const ids = Array.from(projectIds);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          encodeWireFrame({
            channel: WireChannel.REPLICA_SYNC,
            subType: ReplicaSubType.HELLO,
            scope: this.nodeId,
            payload: encodeJsonPayload({ projectIds: ids }),
          })
        );
      }

      for (const pid of ids) {
        this.initiateProjectSync(ws, pid);
        await this.reconcileProjectBlobs(pid, leaderUrl);
      }
    } catch {}
  }

  private initiateProjectSync(ws: WebSocket, projectId: string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    this.syncedProjects.add(projectId);

    // 1. Intercambiar SyncStep1 del manifestDoc
    ws.send(
      encodeWireFrame({
        channel: WireChannel.MANIFEST_SYNC,
        subType: SyncSubType.SYNC_STEP_1,
        scope: projectId,
        payload: this.hub.encodeStateVector(projectId, MANIFEST_DOC_ID),
      })
    );

    // 2. Intercambiar SyncStep1 de cada docId ya conocido en el manifiesto
    const entries = this.hub.listManifestEntries(projectId);
    for (const entry of entries) {
      if (entry.kind === 'doc' && entry.docId) {
        ws.send(
          encodeWireFrame({
            channel: WireChannel.DOC_SYNC,
            subType: SyncSubType.SYNC_STEP_1,
            scope: `${projectId}/${entry.docId}`,
            payload: this.hub.encodeStateVector(projectId, entry.docId),
          })
        );
      }
    }
  }

  private handleInboundFrame(ws: WebSocket, leaderUrl: string, raw: Uint8Array): void {
    try {
      const frame = decodeWireFrame(raw);

      if (frame.channel === WireChannel.REPLICA_SYNC && frame.subType === ReplicaSubType.PROJECT_LIST) {
        const { projectIds } = decodeJsonPayload<{ projectIds: string[] }>(frame.payload);
        for (const pid of projectIds) {
          if (!this.syncedProjects.has(pid)) {
            this.initiateProjectSync(ws, pid);
            void this.reconcileProjectBlobs(pid, leaderUrl);
          }
        }
        return;
      }

      if (frame.channel === WireChannel.MANIFEST_SYNC) {
        const projectId = frame.scope;
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          const diff = this.hub.encodeStateAsUpdate(projectId, MANIFEST_DOC_ID, frame.payload);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.MANIFEST_SYNC,
                subType: SyncSubType.SYNC_STEP_2,
                scope: projectId,
                payload: diff,
              })
            );
          }
          return;
        }
        if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
          this.hub.applyUpstreamUpdate(projectId, MANIFEST_DOC_ID, frame.payload);
          // Tras recibir nuevos archivos en manifest, sincronizar cada docId y blobs faltantes
          for (const entry of this.hub.listManifestEntries(projectId)) {
            if (entry.kind === 'doc' && entry.docId && ws.readyState === WebSocket.OPEN) {
              ws.send(
                encodeWireFrame({
                  channel: WireChannel.DOC_SYNC,
                  subType: SyncSubType.SYNC_STEP_1,
                  scope: `${projectId}/${entry.docId}`,
                  payload: this.hub.encodeStateVector(projectId, entry.docId),
                })
              );
            }
          }
          void this.reconcileProjectBlobs(projectId, leaderUrl);
        }
        return;
      }

      if (frame.channel === WireChannel.DOC_SYNC) {
        const sep = frame.scope.indexOf('/');
        if (sep === -1) return;
        const projectId = frame.scope.slice(0, sep);
        const docId = frame.scope.slice(sep + 1);
        if (frame.subType === SyncSubType.SYNC_STEP_1) {
          const diff = this.hub.encodeStateAsUpdate(projectId, docId, frame.payload);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.DOC_SYNC,
                subType: SyncSubType.SYNC_STEP_2,
                scope: frame.scope,
                payload: diff,
              })
            );
          }
          return;
        }
        if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
          this.hub.applyUpstreamUpdate(projectId, docId, frame.payload);
        }
      }
    } catch {}
  }

  public async reconcileProjectBlobs(projectId: string, leaderUrl: string): Promise<void> {
    const entries = this.hub.listManifestEntries(projectId);
    const allHashes = entries
      .filter((e) => e.kind === 'blob' && e.blobHash)
      .map((e) => e.blobHash!);

    if (allHashes.length === 0) return;
    const headers: Record<string, string> = {};
    if (this.authToken) headers['Authorization'] = `Bearer ${this.authToken}`;

    // 1. Descargar blobs que existen en el manifiesto pero nos faltan localmente
    const locallyMissing = this.cas.findMissing(allHashes);
    for (const hash of locallyMissing) {
      try {
        const res = await fetch(`${leaderUrl}/api/blobs/${hash}`, { headers });
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          await this.cas.putVerified(hash, bytes);
        }
      } catch {}
    }

    // 2. Subir al Líder blobs que creamos localmente offline y le faltan al Líder
    const locallyPresent = allHashes.filter((h) => this.cas.has(h));
    if (locallyPresent.length > 0) {
      try {
        const missRes = await fetch(`${leaderUrl}/api/blobs/missing`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ hashes: locallyPresent }),
        });
        if (missRes.ok) {
          const { missing } = (await missRes.json()) as { missing: string[] };
          for (const hash of missing) {
            const bytes = this.cas.get(hash);
            if (!bytes) continue;
            await fetch(`${leaderUrl}/api/blobs/${hash}`, {
              method: 'PUT',
              headers: { ...headers, 'Content-Type': 'application/octet-stream' },
              body: Buffer.from(bytes),
            });
          }
        }
      } catch {}
    }
  }
}
