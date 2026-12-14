import type { Hono } from 'hono';
import type { HeartbeatRequest, HeartbeatResponse, NodeDescriptor } from '@texmesh/protocol';
import {
  ApiHttpError,
  mapProjectRow,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../core/context.js';
import { readLeaderInfo } from './leader-election.js';

export function registerNodeMeshRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, defaultLeaseTtlMs, activeNodeWindowMs, requireAuth } = ctx;

  app.get('/api/leader', async (c) => {
    const leader = await readLeaderInfo(ctx);
    return c.json(leader);
  });

  app.get('/api/nodes/replicable-projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), [
      'user_session',
      'node_host',
    ]);
    if (!user.canBeHost) {
      throw new ApiHttpError(403, 'HOST_NOT_AUTHORIZED');
    }
    const rows = await db.all<Record<string, unknown>>(
      `SELECT DISTINCT p.id, p.name, p.owner_id, u.alias AS owner_alias, p.last_updated_by,
              p.main_file, p.compiler, p.members_only_replication, p.trashed_at,
              p.created_at, p.updated_at, COALESCE(m.role, 'VIEWER') AS role,
              COALESCE(m.archived, 0) AS archived
       FROM projects p
       LEFT JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
       LEFT JOIN users u ON u.id = p.owner_id
       WHERE p.trashed_at IS NULL AND (p.members_only_replication = 0 OR m.user_id IS NOT NULL)
       ORDER BY p.updated_at DESC;`,
      [user.id]
    );
    return c.json({ projects: rows.map((r) => mapProjectRow(r, [])) });
  });

  app.get('/api/nodes', async (c) => {
    await requireAuth(c.req.header('authorization'), ['user_session', 'node_host']);
    const cutoff = Date.now() - activeNodeWindowMs;
    const rows = await db.all<Record<string, unknown>>(
      `SELECT node_id, owner_user_id, public_url, can_lead, share_compiler, has_texlive, active_jobs, last_seen_at
       FROM nodes WHERE last_seen_at >= ? ORDER BY last_seen_at DESC;`,
      [cutoff]
    );
    const nodes: NodeDescriptor[] = rows.map((r) => ({
      nodeId: String(r.node_id),
      ownerUserId: String(r.owner_user_id),
      publicUrl: String(r.public_url),
      canLead: Number(r.can_lead) === 1,
      shareCompiler: Number(r.share_compiler) === 1,
      hasTexlive: Number(r.has_texlive) === 1,
      activeJobs: Number(r.active_jobs),
      lastSeenAt: Number(r.last_seen_at),
    }));
    return c.json({ nodes });
  });

  app.post('/api/nodes/heartbeat', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), [
      'user_session',
      'node_host',
    ]);
    if (!user.canBeHost) {
      throw new ApiHttpError(403, 'HOST_NOT_AUTHORIZED');
    }

    const body = await parseJsonBody<Partial<HeartbeatRequest>>(c);
    const nodeId = (body.nodeId ?? '').trim();
    const publicUrl = (body.publicUrl ?? '').trim().replace(/\/+$/, '');
    if (!nodeId || !publicUrl) {
      throw new ApiHttpError(400, 'INVALID_PUBLIC_URL');
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(publicUrl);
    } catch {
      throw new ApiHttpError(400, 'INVALID_PUBLIC_URL');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new ApiHttpError(400, 'INVALID_PUBLIC_URL');
    }

    // Prevent leader hijacking by verifying ownership of nodeId (SEC-05)
    const existingNode = await db.get<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM nodes WHERE node_id = ?;`,
      [nodeId]
    );
    if (existingNode && existingNode.owner_user_id !== user.id && !user.isAdmin) {
      throw new ApiHttpError(403, 'NODE_OWNERSHIP_MISMATCH');
    }

    const now = Date.now();
    const leaseTtlMs = Math.max(
      1000,
      Math.min(300_000, Number(body.leaseTtlMs ?? defaultLeaseTtlMs))
    );
    const nextExpiry = now + leaseTtlMs;

    await db.run(
      `INSERT INTO nodes (node_id, owner_user_id, public_url, can_lead, share_compiler, has_texlive, active_jobs, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(node_id) DO UPDATE SET
         public_url = excluded.public_url,
         can_lead = excluded.can_lead,
         share_compiler = excluded.share_compiler,
         has_texlive = excluded.has_texlive,
         active_jobs = excluded.active_jobs,
         last_seen_at = excluded.last_seen_at;`,
      [
        nodeId,
        existingNode ? existingNode.owner_user_id : user.id,
        publicUrl,
        body.canLead ? 1 : 0,
        body.shareCompiler ? 1 : 0,
        body.hasTexlive ? 1 : 0,
        Math.max(0, Number(body.activeJobs ?? 0)),
        now,
      ]
    );

    if (body.canLead) {
      const renewed = await db.run(
        `UPDATE leader_lease
         SET leader_url = ?, lease_expires_at = ?
         WHERE id = 1 AND leader_node_id = ? AND lease_expires_at >= ?;`,
        [publicUrl, nextExpiry, nodeId, now]
      );

      if (renewed.changes === 0) {
        await db.run(
          `UPDATE leader_lease
           SET leader_node_id = ?, leader_url = ?, term = term + 1, lease_expires_at = ?
           WHERE id = 1 AND (leader_node_id IS NULL OR lease_expires_at < ?);`,
          [nodeId, publicUrl, nextExpiry, now]
        );
      }
    }

    const leader = await readLeaderInfo(ctx, now);
    const resp: HeartbeatResponse = {
      ok: true,
      isLeader: leader.leaderNodeId === nodeId,
      leader,
    };
    return c.json(resp);
  });

  app.post('/api/nodes/step-down', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), [
      'user_session',
      'node_host',
    ]);
    if (!user.canBeHost) throw new ApiHttpError(403, 'HOST_NOT_AUTHORIZED');
    const body = await parseJsonBody<{ nodeId?: string }>(c);
    const nodeId = (body.nodeId ?? '').trim();
    if (!nodeId) throw new ApiHttpError(400, 'INVALID_PUBLIC_URL');

    const existingNode = await db.get<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM nodes WHERE node_id = ?;`,
      [nodeId]
    );
    if (existingNode && existingNode.owner_user_id !== user.id && !user.isAdmin) {
      throw new ApiHttpError(403, 'NODE_OWNERSHIP_MISMATCH');
    }

    await db.run(
      `UPDATE leader_lease SET lease_expires_at = 0 WHERE id = 1 AND leader_node_id = ?;`,
      [nodeId]
    );
    return c.json({ ok: true, leader: await readLeaderInfo(ctx) });
  });
}
