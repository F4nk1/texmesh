import type { LeaderInfo } from '@texmesh/protocol';
import type { EdgeRuntimeContext } from '../core/context.js';

export async function readLeaderInfo(
  ctx: EdgeRuntimeContext,
  now: number = Date.now()
): Promise<LeaderInfo> {
  await ctx.ensureMigrations();
  const lease = await ctx.db.get<Record<string, unknown>>(
    `SELECT leader_node_id, leader_url, term, lease_expires_at FROM leader_lease WHERE id = 1;`
  );
  const cutoff = now - ctx.activeNodeWindowMs;
  const stats = await ctx.db.get<Record<string, unknown>>(
    `SELECT
       COUNT(*) AS active_count,
       SUM(CASE WHEN share_compiler = 1 AND has_texlive = 1 THEN 1 ELSE 0 END) AS workers_count
     FROM nodes WHERE last_seen_at >= ?;`,
    [cutoff]
  );

  const expiresAt = Number(lease?.lease_expires_at ?? 0);
  const isAlive = expiresAt > now && typeof lease?.leader_node_id === 'string';

  return {
    leaderNodeId: isAlive ? String(lease!.leader_node_id) : null,
    leaderUrl: isAlive && typeof lease?.leader_url === 'string' ? lease.leader_url : null,
    term: Number(lease?.term ?? 0),
    leaseExpiresAt: isAlive ? expiresAt : 0,
    activeNodesCount: Number(stats?.active_count ?? 0),
    compileWorkersCount: Number(stats?.workers_count ?? 0),
    serverTime: now,
  };
}
