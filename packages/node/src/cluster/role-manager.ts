import {
  importPublicJwk,
  verifyAuthJwt,
  type AuthJwtClaims,
  type HeartbeatResponse,
  type LeaderInfo,
  type NodeRole,
} from '@texmesh/protocol';
import type { NodeConfig } from '../config.js';
import type { NodeStore } from '../db/store.js';
import type { CompileWorkerClient } from '../compile/worker-client.js';
import type { ReplicaClient } from '../sync/replica-client.js';

export class ClusterRoleManager {
  private readonly config: NodeConfig;
  private readonly store: NodeStore;
  private readonly getHasTexlive: () => boolean;
  private readonly getActiveJobs: () => number;
  private readonly replicaClient: ReplicaClient;
  private readonly workerClient: CompileWorkerClient;

  private role: NodeRole = 'OFFLINE';
  private leaderInfo: LeaderInfo | null = null;
  private edgePublicKey: CryptoKey | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(options: {
    config: NodeConfig;
    store: NodeStore;
    getHasTexlive: () => boolean;
    getActiveJobs: () => number;
    replicaClient: ReplicaClient;
    workerClient: CompileWorkerClient;
  }) {
    this.config = options.config;
    this.store = options.store;
    this.getHasTexlive = options.getHasTexlive;
    this.getActiveJobs = options.getActiveJobs;
    this.replicaClient = options.replicaClient;
    this.workerClient = options.workerClient;
  }

  public getRole(): NodeRole {
    return this.role;
  }

  public getLeaderInfo(): LeaderInfo | null {
    return this.leaderInfo;
  }

  public async ensureEdgePublicKey(): Promise<CryptoKey | null> {
    if (this.edgePublicKey) return this.edgePublicKey;

    // 1. Intentar refrescar desde Edge
    try {
      const res = await fetch(`${this.config.edgeUrl}/api/auth/jwks`);
      if (res.ok) {
        const data = (await res.json()) as { keys?: JsonWebKey[] };
        const jwk = data.keys?.[0];
        if (jwk) {
          this.store.setMeta('edge_jwks_jwk', JSON.stringify(jwk));
          this.edgePublicKey = await importPublicJwk(jwk);
          return this.edgePublicKey;
        }
      }
    } catch {}

    // 2. Fallback offline: usar JWKS cacheada en SQLite local
    const cached = this.store.getMeta('edge_jwks_jwk');
    if (cached) {
      try {
        this.edgePublicKey = await importPublicJwk(JSON.parse(cached) as JsonWebKey);
        return this.edgePublicKey;
      } catch {}
    }

    return null;
  }

  public async verifyJwt(token: string): Promise<AuthJwtClaims | null> {
    const pubKey = await this.ensureEdgePublicKey();
    if (!pubKey) return null;
    try {
      return await verifyAuthJwt(token, pubKey);
    } catch {
      return null;
    }
  }

  public async start(): Promise<void> {
    this.stopped = false;
    await this.ensureEdgePublicKey();
    await this.tickHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      void this.tickHeartbeat();
    }, this.config.heartbeatIntervalMs);
    this.heartbeatTimer.unref();
  }

  public async tickHeartbeat(): Promise<void> {
    if (this.stopped) return;
    if (!this.config.authToken) {
      this.transitionToOffline();
      return;
    }

    try {
      const res = await fetch(`${this.config.edgeUrl}/api/nodes/heartbeat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          nodeId: this.config.nodeId,
          publicUrl: this.config.publicUrl,
          canLead: this.config.canLead,
          shareCompiler: this.config.shareCompiler,
          hasTexlive: this.getHasTexlive(),
          activeJobs: this.getActiveJobs(),
          leaseTtlMs: this.config.leaderLeaseTtlMs,
        }),
      });

      if (!res.ok) {
        this.transitionToOffline();
        return;
      }

      const data = (await res.json()) as HeartbeatResponse;
      this.leaderInfo = data.leader;

      if (data.isLeader) {
        if (this.role !== 'LEADER') {
          this.replicaClient.disconnect();
          this.workerClient.disconnect();
          this.role = 'LEADER';
        }
      } else {
        this.role = 'REPLICA';
        if (data.leader.leaderUrl && data.leader.leaderNodeId !== this.config.nodeId) {
          this.replicaClient.connectToLeader(data.leader.leaderUrl);
          if (this.config.shareCompiler && this.getHasTexlive()) {
            this.workerClient.connectToLeader(data.leader.leaderUrl);
          }
        }
      }
    } catch {
      this.transitionToOffline();
    }
  }

  private transitionToOffline(): void {
    this.role = 'OFFLINE';
    this.replicaClient.disconnect();
    this.workerClient.disconnect();
  }

  public async stop(gracefulStepDown: boolean = true): Promise<void> {
    this.stopped = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.replicaClient.disconnect();
    this.workerClient.disconnect();

    if (gracefulStepDown && this.role === 'LEADER' && this.config.authToken) {
      try {
        await fetch(`${this.config.edgeUrl}/api/nodes/step-down`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ nodeId: this.config.nodeId }),
        });
      } catch {}
    }
    this.role = 'OFFLINE';
  }
}
