import type { Hono } from 'hono';
import {
  randomHex,
  type InviteRecord,
  type PeerRole,
  type ProjectMemberInfo,
} from '@texmesh/protocol';
import {
  ApiHttpError,
  mapProjectRow,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../../core/context.js';

export function registerCollaboratorRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, requireAuth, loadUserTagMap } = ctx;

  app.delete('/api/projects/:id/leave', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member) throw new ApiHttpError(404, 'MEMBER_NOT_FOUND');
    if (member.role === 'OWNER') throw new ApiHttpError(400, 'CANNOT_LEAVE_AS_OWNER');

    await db.run(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?;`, [
      projectId,
      user.id,
    ]);
    return c.json({ left: true, projectId });
  });

  app.get('/api/projects/:id/members', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller && !user.isAdmin) throw new ApiHttpError(403, 'FORBIDDEN_PROJECT');

    const rows = await db.all<Record<string, unknown>>(
      `SELECT m.project_id, m.user_id, u.email, u.alias, m.role, m.updated_at
       FROM project_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.project_id = ?
       ORDER BY m.updated_at ASC;`,
      [projectId]
    );
    const members: ProjectMemberInfo[] = rows.map((r) => ({
      projectId: String(r.project_id),
      userId: String(r.user_id),
      email: String(r.email),
      alias: String(r.alias),
      role: r.role as PeerRole,
      updatedAt: Number(r.updated_at),
    }));
    return c.json({ members });
  });

  app.post('/api/projects/:id/members', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') throw new ApiHttpError(403, 'OWNER_ONLY');

    const body = await parseJsonBody<{ email?: string; role?: 'EDITOR' | 'VIEWER' }>(c);
    const email = (body.email ?? '').trim().toLowerCase();
    const role: 'EDITOR' | 'VIEWER' = body.role === 'VIEWER' ? 'VIEWER' : 'EDITOR';
    if (!email || !email.includes('@')) throw new ApiHttpError(400, 'INVALID_EMAIL');

    const targetUser = await db.get<Record<string, unknown>>(
      `SELECT id, email, alias FROM users WHERE email = ?;`,
      [email]
    );
    if (!targetUser) throw new ApiHttpError(404, 'USER_NOT_FOUND', email);

    const targetId = String(targetUser.id);
    const now = Date.now();
    await db.run(
      `INSERT INTO project_members (project_id, user_id, role, archived, updated_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(project_id, user_id) DO UPDATE SET
         role = CASE
           WHEN project_members.role = 'OWNER' THEN 'OWNER'
           WHEN project_members.role = 'EDITOR' THEN 'EDITOR'
           ELSE excluded.role
         END,
         updated_at = excluded.updated_at;`,
      [projectId, targetId, role, now]
    );

    const saved = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, targetId]
    );
    const member: ProjectMemberInfo = {
      projectId,
      userId: targetId,
      email: String(targetUser.email),
      alias: String(targetUser.alias),
      role: saved?.role ?? role,
      updatedAt: now,
    };
    return c.json({ member }, 201);
  });

  app.post('/api/projects/:id/invites', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') throw new ApiHttpError(403, 'OWNER_ONLY');

    const body = await parseJsonBody<{
      role?: 'EDITOR' | 'VIEWER';
      maxUses?: number;
      ttlHours?: number;
    }>(c, true);
    const role: 'EDITOR' | 'VIEWER' = body.role === 'VIEWER' ? 'VIEWER' : 'EDITOR';
    const maxUses = Math.max(1, Math.min(200, Number(body.maxUses ?? 25)));
    const ttlHours = Math.max(1, Math.min(8760, Number(body.ttlHours ?? 168)));
    const expiresAt = Date.now() + ttlHours * 3600 * 1000;
    const code = `prj_${randomHex(10)}`;

    await db.run(
      `INSERT INTO invites (code, kind, project_id, role, created_by, expires_at, max_uses, uses_count)
       VALUES (?, 'PROJECT', ?, ?, ?, ?, ?, 0);`,
      [code, projectId, role, user.id, expiresAt, maxUses]
    );

    const invite: InviteRecord = {
      code,
      kind: 'PROJECT',
      projectId,
      role,
      createdBy: user.id,
      expiresAt,
      maxUses,
      usesCount: 0,
    };
    return c.json({ invite }, 201);
  });

  app.post('/api/projects/invites/:code/accept', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const code = c.req.param('code').trim();
    const now = Date.now();
    const invite = await db.get<Record<string, unknown>>(
      `SELECT code, project_id, role, expires_at, max_uses, uses_count
       FROM invites WHERE code = ? AND kind = 'PROJECT';`,
      [code]
    );
    if (!invite) throw new ApiHttpError(404, 'INVITE_INVALID');
    if (Number(invite.expires_at) < now) throw new ApiHttpError(400, 'INVITE_EXPIRED');

    const projectId = String(invite.project_id);
    const role = String(invite.role) as 'EDITOR' | 'VIEWER';
    const existingMember = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );

    if (!existingMember) {
      const consumed = await db.run(
        `UPDATE invites SET uses_count = uses_count + 1
         WHERE code = ? AND kind = 'PROJECT' AND expires_at >= ? AND uses_count < max_uses;`,
        [code, now]
      );
      if (consumed.changes === 0) throw new ApiHttpError(400, 'INVITE_EXHAUSTED');
    }

    await db.run(
      `INSERT INTO project_members (project_id, user_id, role, archived, updated_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(project_id, user_id) DO UPDATE SET
         role = CASE
           WHEN project_members.role = 'OWNER' THEN 'OWNER'
           WHEN project_members.role = 'EDITOR' THEN 'EDITOR'
           ELSE excluded.role
         END,
         updated_at = excluded.updated_at;`,
      [projectId, user.id, role, now]
    );

    const tagMap = await loadUserTagMap(user.id);
    const row = await db.get<Record<string, unknown>>(
      `SELECT p.id, p.name, p.owner_id, u.alias AS owner_alias, p.last_updated_by,
              p.main_file, p.compiler, p.members_only_replication, p.trashed_at,
              p.created_at, p.updated_at, m.role, m.archived
       FROM projects p
       JOIN project_members m ON m.project_id = p.id
       LEFT JOIN users u ON u.id = p.owner_id
       WHERE p.id = ? AND m.user_id = ?;`,
      [projectId, user.id]
    );
    return c.json({
      project: row ? mapProjectRow(row, tagMap.get(projectId) ?? []) : null,
    });
  });

  app.patch('/api/projects/:id/members/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const targetId = c.req.param('userId');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') throw new ApiHttpError(403, 'OWNER_ONLY');

    const body = await parseJsonBody<{ role?: 'EDITOR' | 'VIEWER' }>(c);
    if (body.role !== 'EDITOR' && body.role !== 'VIEWER') {
      throw new ApiHttpError(400, 'FORBIDDEN_PROJECT');
    }
    const target = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, targetId]
    );
    if (!target) throw new ApiHttpError(404, 'MEMBER_NOT_FOUND');
    if (target.role === 'OWNER') throw new ApiHttpError(400, 'CANNOT_DEMOTE_OWNER');

    await db.run(
      `UPDATE project_members SET role = ?, updated_at = ? WHERE project_id = ? AND user_id = ?;`,
      [body.role, Date.now(), projectId, targetId]
    );
    return c.json({ ok: true, userId: targetId, role: body.role });
  });

  app.delete('/api/projects/:id/members/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const targetId = c.req.param('userId');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') throw new ApiHttpError(403, 'OWNER_ONLY');

    const target = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, targetId]
    );
    if (!target) throw new ApiHttpError(404, 'MEMBER_NOT_FOUND');
    if (target.role === 'OWNER') throw new ApiHttpError(400, 'CANNOT_DEMOTE_OWNER');

    await db.run(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?;`, [
      projectId,
      targetId,
    ]);
    return c.json({ revoked: true, userId: targetId });
  });
}
