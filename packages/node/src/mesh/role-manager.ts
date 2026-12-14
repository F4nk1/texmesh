import {
  importPublicJwk,
  verifyAuthJwt,
  type AuthJwtClaims,
  type AuthTokenType,
  type HeartbeatResponse,
  type LeaderInfo,
  type NodeRole,
} from '@texmesh/protocol';
import type { NodeConfig } from '../config.js';
import type { NodeStore } from '../db/store.js';
import { formatErr, logger } from '../logger.js';
import type { CompileWorkerClient } from './worker-client.js';
import type { ReplicaClient } from './replica-client.js';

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
  private heartbeatInFlight = false;
  private lastHeartbeatError: string | null = null;
  private lastHeartbeatAt: number | null = null;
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

  public getLastHeartbeatError(): string | null {
    return this.lastHeartbeatError;
  }

  public getLastHeartbeatAt(): number | null {
    return this.lastHeartbeatAt;
  }

  public async ensureEdgePublicKey(): Promise<CryptoKey | null> {
    if (this.edgePublicKey) return this.edgePublicKey;

    try {
      const res = await fetch(`${this.config.edgeUrl}/api/auth/jwks`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { keys?: JsonWebKey[] };
        const jwk = data.keys?.[0];
        if (jwk) {
          this.store.setMeta('edge_jwks_jwk', JSON.stringify(jwk));
          this.edgePublicKey = await importPublicJwk(jwk);
          return this.edgePublicKey;
        }
      }
    } catch (err) {
      logger.warn('cluster', `No se pudo descargar JWKS desde Edge: ${formatErr(err)}`);
    }

    const cached = this.store.getMeta('edge_jwks_jwk');
    if (cached) {
      try {
        this.edgePublicKey = await importPublicJwk(JSON.parse(cached) as JsonWebKey);
        return this.edgePublicKey;
      } catch (err) {
        logger.warn('cluster', `JWKS cacheado inválido: ${formatErr(err)}`);
      }
    }

    return null;
  }

  public async verifyJwt(
    token: string,
    options?: { allowedTokenTypes?: readonly AuthTokenType[] }
  ): Promise<AuthJwtClaims | null> {
    const pubKey = await this.ensureEdgePublicKey();
    if (!pubKey) return null;
    try {
      return await verifyAuthJwt(token, pubKey, {
        expectedIssuer: 'texmesh-edge',
        allowedTokenTypes: options?.allowedTokenTypes,
      });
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
    if (this.stopped || this.heartbeatInFlight) return;
    if (!this.config.authToken) {
      this.transitionToOffline('NODE_AUTH_TOKEN no configurado');
      return;
    }

    this.heartbeatInFlight = true;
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
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const msg = `Heartbeat rechazado por Edge (HTTP ${res.status})${errBody ? `: ${errBody.slice(0, 160)}` : ''}`;
        this.transitionToOffline(msg);
        return;
      }

      const data = (await res.json()) as HeartbeatResponse;
      this.leaderInfo = data.leader;
      this.lastHeartbeatAt = Date.now();
      this.lastHeartbeatError = null;

      if (data.isLeader) {
        if (this.role !== 'LEADER') {
          this.replicaClient.disconnect();
          this.workerClient.disconnect();
          this.role = 'LEADER';
          logger.info('cluster', `Nodo ${this.config.nodeId} promovido a LEADER`);
        }
      } else {
        if (this.role !== 'REPLICA') {
          logger.info(
            'cluster',
            `Nodo ${this.config.nodeId} en modo REPLICA (leader=${data.leader.leaderNodeId})`
          );
        }
        this.role = 'REPLICA';
        if (data.leader.leaderUrl && data.leader.leaderNodeId !== this.config.nodeId) {
          this.replicaClient.connectToLeader(data.leader.leaderUrl);
          if (this.config.shareCompiler && this.getHasTexlive()) {
            this.workerClient.connectToLeader(data.leader.leaderUrl);
          }
        }
      }
    } catch (err) {
      this.transitionToOffline(`Error de red en heartbeat hacia Edge: ${formatErr(err)}`);
    } finally {
      this.heartbeatInFlight = false;
    }
  }

  private transitionToOffline(reason: string): void {
    const prevError = this.lastHeartbeatError;
    const prevRole = this.role;
    this.lastHeartbeatError = reason;
    this.role = 'OFFLINE';
    this.replicaClient.disconnect();
    this.workerClient.disconnect();
    if (prevRole !== 'OFFLINE' || prevError !== reason) {
      logger.warn('cluster', `Transición a OFFLINE: ${reason}`);
    }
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
          signal: AbortSignal.timeout(4000),
        });
      } catch (err) {
        logger.warn('cluster', `No se pudo completar step-down en Edge: ${formatErr(err)}`);
      }
    }
    this.role = 'OFFLINE';
  }
}
