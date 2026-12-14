import type { WebSocket } from 'ws';
import {
  ReplicaSubType,
  WireChannel,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  randomHex,
  type AuthJwtClaims,
  type CompileResult,
  type ProjectSummary,
} from '@texmesh/protocol';
import type { NodeConfig } from '../config.js';
import type { NodeStore, SnapshotRecord } from '../db/store.js';
import { formatErr, logger } from '../logger.js';
import type { YjsHub } from '../sync/yjs-hub.js';

export interface ConnectedReplicaSession {
  nodeId: string;
  claims: AuthJwtClaims;
  rawToken: string;
  ws: WebSocket;
  allowedProjects: Set<string>;
  attachedRooms: Map<string, ReturnType<YjsHub['attachClient']>>;
  attachIfAllowed: (projectId: string) => boolean;
}

const REPLICA_ACL_REFRESH_MS = 60_000;

export class ReplicaHub {
  private readonly config: NodeConfig;
  private readonly store: NodeStore;
  private readonly hub: YjsHub;
  private readonly connectedReplicas = new Set<ConnectedReplicaSession>();

  constructor(deps: { config: NodeConfig; store: NodeStore; hub: YjsHub }) {
    this.config = deps.config;
    this.store = deps.store;
    this.hub = deps.hub;
  }

  public clear(): void {
    this.connectedReplicas.clear();
  }

  public canReplicaAccessProject(rep: ConnectedReplicaSession, projectId: string): boolean {
    const localProj = this.store.getLocalProject(projectId);
    if (!localProj || !localProj.membersOnlyReplication) {
      return true;
    }
    if (localProj.ownerId && localProj.ownerId === rep.claims.sub) {
      return true;
    }
    return rep.allowedProjects.has(projectId);
  }

  public async fetchReplicableProjectSetForReplica(rawToken: string): Promise<Set<string>> {
    const allowed = new Set<string>();
    try {
      const res = await fetch(`${this.config.edgeUrl}/api/nodes/replicable-projects`, {
        headers: { Authorization: `Bearer ${rawToken}` },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { projects?: ProjectSummary[] };
        for (const p of data.projects ?? []) {
          allowed.add(p.id);
          this.store.upsertLocalProject({
            id: p.id,
            name: p.name,
            ownerId: p.ownerId,
            mainFile: p.mainFile,
            compiler: p.compiler,
            membersOnlyReplication: p.membersOnlyReplication,
            updatedAt: p.updatedAt,
          });
        }
      }
    } catch (err) {
      logger.warn('replica-hub', `No se pudo refrescar ACL de réplica desde Edge: ${formatErr(err)}`);
    }
    return allowed;
  }

  public attachReplicaSocket(
    replicaNodeId: string,
    claims: AuthJwtClaims,
    rawToken: string,
    allowedProjects: Set<string>,
    ws: WebSocket
  ): void {
    const attachedRooms = new Map<string, ReturnType<YjsHub['attachClient']>>();

    const session: ConnectedReplicaSession = {
      nodeId: replicaNodeId,
      claims,
      rawToken,
      ws,
      allowedProjects,
      attachedRooms,
      attachIfAllowed: (projectId: string) => {
        if (!this.canReplicaAccessProject(session, projectId)) {
          return false;
        }
        if (!attachedRooms.has(projectId)) {
          const handle = this.hub.attachClient(projectId, {
            id: `replica_${replicaNodeId}_${randomHex(4)}`,
            ws,
            userId: claims.sub,
            email: claims.email,
            alias: replicaNodeId,
            role: 'OWNER',
            isReplica: true,
          });
          attachedRooms.set(projectId, handle);
        }
        return true;
      },
    };

    this.connectedReplicas.add(session);

    // Refresco periódico de ACL de la réplica (Bug #10): si se agrega/remueve un miembro en vivo
    const aclTimer = setInterval(() => {
      if (ws.readyState !== 1) return;
      void this.refreshReplicaAcl(session);
    }, REPLICA_ACL_REFRESH_MS);
    aclTimer.unref();

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const bytes =
        data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data as Buffer);
      try {
        const frame = decodeWireFrame(bytes);

        if (frame.channel === WireChannel.REPLICA_SYNC && frame.subType === ReplicaSubType.HELLO) {
          const { projectIds } = decodeJsonPayload<{ projectIds: string[] }>(frame.payload);
          const candidateIds = new Set<string>([
            ...this.store.listStoredProjectIds(),
            ...(projectIds ?? []),
          ]);
          const authorizedIds: string[] = [];

          for (const pid of candidateIds) {
            if (session.attachIfAllowed(pid)) {
              authorizedIds.push(pid);
            }
          }

          if (ws.readyState === 1) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.REPLICA_SYNC,
                subType: ReplicaSubType.PROJECT_LIST,
                scope: this.config.nodeId,
                payload: encodeJsonPayload({ projectIds: authorizedIds }),
              })
            );

            for (const pid of authorizedIds) {
              for (const snap of this.store.listFullSnapshots(pid, 20)) {
                ws.send(
                  encodeWireFrame({
                    channel: WireChannel.REPLICA_SYNC,
                    subType: ReplicaSubType.SNAPSHOT_META,
                    scope: pid,
                    payload: encodeJsonPayload({ snapshot: snap }),
                  })
                );
              }
              const latestCompile = this.store.getLatestCompileResult(pid);
              if (latestCompile) {
                ws.send(
                  encodeWireFrame({
                    channel: WireChannel.REPLICA_SYNC,
                    subType: ReplicaSubType.COMPILE_META,
                    scope: pid,
                    payload: encodeJsonPayload({ result: latestCompile }),
                  })
                );
              }
            }
          }
          return;
        }

        if (frame.channel === WireChannel.MANIFEST_SYNC) {
          if (!session.attachIfAllowed(frame.scope)) return;
          const client = attachedRooms.get(frame.scope)!;
          this.hub.handleClientFrame(frame.scope, client, bytes);
          return;
        }

        if (frame.channel === WireChannel.DOC_SYNC) {
          const sep = frame.scope.indexOf('/');
          if (sep === -1) return;
          const projectId = frame.scope.slice(0, sep);
          if (!session.attachIfAllowed(projectId)) return;
          const client = attachedRooms.get(projectId)!;
          this.hub.handleClientFrame(projectId, client, bytes);
          return;
        }
      } catch (err) {
        logger.warn('replica-hub', `Frame inválido de réplica ${replicaNodeId}: ${formatErr(err)}`);
      }
    });

    const cleanup = () => {
      clearInterval(aclTimer);
      this.connectedReplicas.delete(session);
      for (const [pid, client] of attachedRooms.entries()) {
        this.hub.detachClient(pid, client);
      }
      attachedRooms.clear();
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  }

  private async refreshReplicaAcl(session: ConnectedReplicaSession): Promise<void> {
    const fresh = await this.fetchReplicableProjectSetForReplica(session.rawToken);
    if (fresh.size === 0) return;

    session.allowedProjects = fresh;

    // Desconectar salas privadas a las que la réplica perdió acceso
    for (const [pid, client] of Array.from(session.attachedRooms.entries())) {
      if (!this.canReplicaAccessProject(session, pid)) {
        this.hub.detachClient(pid, client);
        session.attachedRooms.delete(pid);
      }
    }

    // Anunciar nuevos proyectos recién autorizados
    const newlyAuthorized: string[] = [];
    for (const pid of fresh) {
      if (!session.attachedRooms.has(pid) && session.attachIfAllowed(pid)) {
        newlyAuthorized.push(pid);
      }
    }
    if (newlyAuthorized.length > 0 && session.ws.readyState === 1) {
      session.ws.send(
        encodeWireFrame({
          channel: WireChannel.REPLICA_SYNC,
          subType: ReplicaSubType.PROJECT_LIST,
          scope: this.config.nodeId,
          payload: encodeJsonPayload({ projectIds: newlyAuthorized }),
        })
      );
    }
  }

  public announceProjectToReplicas(projectId: string): void {
    for (const rep of this.connectedReplicas) {
      if (rep.ws.readyState !== 1) continue;
      if (rep.attachIfAllowed(projectId)) {
        rep.ws.send(
          encodeWireFrame({
            channel: WireChannel.REPLICA_SYNC,
            subType: ReplicaSubType.PROJECT_LIST,
            scope: this.config.nodeId,
            payload: encodeJsonPayload({ projectIds: [projectId] }),
          })
        );
      }
    }
  }

  public broadcastSnapshotToReplicas(projectId: string, snapshot: SnapshotRecord): void {
    const frame = encodeWireFrame({
      channel: WireChannel.REPLICA_SYNC,
      subType: ReplicaSubType.SNAPSHOT_META,
      scope: projectId,
      payload: encodeJsonPayload({ snapshot }),
    });
    for (const rep of this.connectedReplicas) {
      if (rep.ws.readyState === 1 && this.canReplicaAccessProject(rep, projectId)) {
        rep.ws.send(frame);
      }
    }
  }

  public broadcastCompileResultToReplicas(projectId: string, result: CompileResult): void {
    const frame = encodeWireFrame({
      channel: WireChannel.REPLICA_SYNC,
      subType: ReplicaSubType.COMPILE_META,
      scope: projectId,
      payload: encodeJsonPayload({ result }),
    });
    for (const rep of this.connectedReplicas) {
      if (rep.ws.readyState === 1 && this.canReplicaAccessProject(rep, projectId)) {
        rep.ws.send(frame);
      }
    }
  }
}
