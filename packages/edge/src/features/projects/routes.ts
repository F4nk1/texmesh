import type { Hono } from 'hono';
import {
  randomHex,
  type LatexCompiler,
  type PeerRole,
  type ProjectSummary,
} from '@texmesh/protocol';
import {
  ApiHttpError,
  VALID_COMPILERS,
  mapProjectRow,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../../core/context.js';

export function registerProjectRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, requireAuth, issueTypedToken, loadUserTagMap } = ctx;

  app.get('/api/projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagMap = await loadUserTagMap(user.id);
    const rows = await db.all<Record<string, unknown>>(
      `SELECT p.id, p.name, p.owner_id, u.alias AS owner_alias, p.last_updated_by,
              p.main_file, p.compiler, p.members_only_replication, p.trashed_at,
              p.created_at, p.updated_at, m.role, m.archived
       FROM projects p
       JOIN project_members m ON m.project_id = p.id
       LEFT JOIN users u ON u.id = p.owner_id
       WHERE m.user_id = ?
       ORDER BY p.updated_at DESC;`,
      [user.id]
    );
    return c.json({
      projects: rows.map((r) => mapProjectRow(r, tagMap.get(String(r.id)) ?? [])),
    });
  });

  app.post('/api/projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const body = await parseJsonBody<{
      id?: string;
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      tagIds?: string[];
    }>(c);

    const name = (body.name ?? '').trim();
    if (!name) throw new ApiHttpError(400, 'PROJECT_NAME_REQUIRED');
    const mainFile = (body.mainFile ?? 'main.tex').trim() || 'main.tex';
    const compiler: LatexCompiler =
      body.compiler && VALID_COMPILERS.has(body.compiler) ? body.compiler : 'pdflatex';
    const membersOnly = body.membersOnlyReplication ? 1 : 0;

    // Allow adopting an offline `proj_local_*` ID cleanly when syncing local projects to Edge
    const requestedId =
      typeof body.id === 'string' && /^proj_[a-zA-Z0-9_-]{4,40}$/.test(body.id)
        ? body.id
        : null;
    const projectId = requestedId ?? `proj_${randomHex(8)}`;
    const now = Date.now();

    if (requestedId) {
      const existing = await db.get<Record<string, unknown>>(
        `SELECT p.*, u.alias AS owner_alias, pm.role AS role, COALESCE(pm.archived, 0) AS archived
         FROM projects p
         LEFT JOIN users u ON u.id = p.owner_id
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
         WHERE p.id = ?;`,
        [user.id, requestedId]
      );
      if (existing) {
        if (String(existing.owner_id) === user.id) {
          return c.json({ project: mapProjectRow(existing, []) }, 200);
        }
        throw new ApiHttpError(409, 'FORBIDDEN_PROJECT', undefined, 'Project ID already exists');
      }
    }

    await db.run(
      `INSERT INTO projects (id, name, owner_id, main_file, compiler, members_only_replication, trashed_at, last_updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?);`,
      [projectId, name, user.id, mainFile, compiler, membersOnly, user.alias, now, now]
    );
    await db.run(
      `INSERT INTO project_members (project_id, user_id, role, archived, updated_at)
       VALUES (?, ?, 'OWNER', 0, ?);`,
      [projectId, user.id, now]
    );

    const assignedTagIds: string[] = [];
    if (Array.isArray(body.tagIds)) {
      for (const tid of body.tagIds) {
        const ownedTag = await db.get<{ id: string }>(
          `SELECT id FROM user_tags WHERE id = ? AND user_id = ?;`,
          [tid, user.id]
        );
        if (ownedTag) {
          await db.run(`INSERT OR IGNORE INTO project_tags (tag_id, project_id) VALUES (?, ?);`, [
            tid,
            projectId,
          ]);
          assignedTagIds.push(tid);
        }
      }
    }

    const project: ProjectSummary = {
      id: projectId,
      name,
      ownerId: user.id,
      ownerAlias: user.alias,
      lastUpdatedBy: user.alias,
      mainFile,
      compiler,
      membersOnlyReplication: membersOnly === 1,
      archived: false,
      trashed: false,
      trashedAt: null,
      tagIds: assignedTagIds,
      role: 'OWNER',
      createdAt: now,
      updatedAt: now,
    };
    return c.json({ project }, 201);
  });

  app.patch('/api/projects/:id', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole; archived: number }>(
      `SELECT role, archived FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member) throw new ApiHttpError(403, 'FORBIDDEN_PROJECT');

    const current = await db.get<Record<string, unknown>>(
      `SELECT p.id, p.name, p.owner_id, u.alias AS owner_alias, p.last_updated_by,
              p.main_file, p.compiler, p.members_only_replication, p.trashed_at,
              p.created_at, p.updated_at
       FROM projects p
       LEFT JOIN users u ON u.id = p.owner_id
       WHERE p.id = ?;`,
      [projectId]
    );
    if (!current) throw new ApiHttpError(404, 'PROJECT_NOT_FOUND');

    const body = await parseJsonBody<{
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      archived?: boolean;
      trashed?: boolean;
    }>(c);

    const now = Date.now();
    let nextArchived = Number(member.archived) === 1;
    if (body.archived !== undefined) {
      nextArchived = Boolean(body.archived);
      await db.run(
        `UPDATE project_members SET archived = ?, updated_at = ? WHERE project_id = ? AND user_id = ?;`,
        [nextArchived ? 1 : 0, now, projectId, user.id]
      );
    }

    const wantsProjectFieldMutation =
      body.name !== undefined ||
      body.mainFile !== undefined ||
      body.compiler !== undefined ||
      body.membersOnlyReplication !== undefined;

    if (wantsProjectFieldMutation && member.role !== 'OWNER' && member.role !== 'EDITOR') {
      throw new ApiHttpError(403, 'FORBIDDEN_PROJECT');
    }
    if (body.trashed !== undefined && member.role !== 'OWNER' && !user.isAdmin) {
      throw new ApiHttpError(403, 'OWNER_ONLY');
    }

    const nextName = body.name?.trim() || String(current.name);
    const nextMain = body.mainFile?.trim() || String(current.main_file);
    const nextCompiler =
      body.compiler && VALID_COMPILERS.has(body.compiler)
        ? body.compiler
        : (String(current.compiler) as LatexCompiler);
    const nextMembersOnly =
      body.membersOnlyReplication !== undefined
        ? body.membersOnlyReplication
          ? 1
          : 0
        : Number(current.members_only_replication);
    const nextTrashedAt =
      body.trashed !== undefined
        ? body.trashed
          ? now
          : null
        : current.trashed_at !== null && current.trashed_at !== undefined
          ? Number(current.trashed_at)
          : null;
    const nextUpdatedAt =
      wantsProjectFieldMutation || body.trashed !== undefined ? now : Number(current.updated_at);
    const nextUpdatedBy = wantsProjectFieldMutation
      ? user.alias
      : current.last_updated_by
        ? String(current.last_updated_by)
        : undefined;

    if (wantsProjectFieldMutation || body.trashed !== undefined) {
      await db.run(
        `UPDATE projects
         SET name = ?, main_file = ?, compiler = ?, members_only_replication = ?,
             trashed_at = ?, last_updated_by = ?, updated_at = ?
         WHERE id = ?;`,
        [
          nextName,
          nextMain,
          nextCompiler,
          nextMembersOnly,
          nextTrashedAt,
          nextUpdatedBy ?? null,
          nextUpdatedAt,
          projectId,
        ]
      );
    }

    const tagMap = await loadUserTagMap(user.id);
    return c.json({
      project: {
        id: projectId,
        name: nextName,
        ownerId: String(current.owner_id),
        ownerAlias: current.owner_alias ? String(current.owner_alias) : undefined,
        lastUpdatedBy: nextUpdatedBy,
        mainFile: nextMain,
        compiler: nextCompiler,
        membersOnlyReplication: nextMembersOnly === 1,
        archived: nextArchived,
        trashed: nextTrashedAt !== null,
        trashedAt: nextTrashedAt,
        tagIds: tagMap.get(projectId) ?? [],
        role: member.role,
        createdAt: Number(current.created_at),
        updatedAt: nextUpdatedAt,
      } satisfies ProjectSummary,
    });
  });

  app.delete('/api/projects/:id', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const exists = await db.get<{ id: string }>(`SELECT id FROM projects WHERE id = ?;`, [
      projectId,
    ]);
    if (!exists) throw new ApiHttpError(404, 'PROJECT_NOT_FOUND');

    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!user.isAdmin && (!member || member.role !== 'OWNER')) {
      throw new ApiHttpError(403, 'OWNER_ONLY');
    }
    await db.run(`DELETE FROM projects WHERE id = ?;`, [projectId]);
    return c.json({ deleted: true, projectId });
  });

  /**
   * Emite un JWT estrictamente acotado al plano de datos (`tokenType: 'project_access'`).
   */
  app.post('/api/projects/:id/token', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member) throw new ApiHttpError(403, 'FORBIDDEN_PROJECT');

    const projectToken = await issueTypedToken(user, {
      tokenType: 'project_access',
      projects: { [projectId]: member.role },
      ttlSeconds: 60 * 60 * 4,
    });
    return c.json({
      token: projectToken,
      role: member.role,
      projectId,
      expiresAt: Date.now() + 60 * 60 * 4 * 1000,
    });
  });
}
