import type { Hono } from 'hono';
import { randomHex, type ProjectTag } from '@texmesh/protocol';
import {
  ApiHttpError,
  DEFAULT_TAG_COLORS,
  parseJsonBody,
  type EdgeRuntimeContext,
} from '../../core/context.js';

export function registerTagRoutes(app: Hono, ctx: EdgeRuntimeContext): void {
  const { db, requireAuth } = ctx;

  app.get('/api/tags', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagRows = await db.all<Record<string, unknown>>(
      `SELECT id, name, color, created_at FROM user_tags WHERE user_id = ? ORDER BY name ASC;`,
      [user.id]
    );
    const linkRows = await db.all<{ tag_id: string; project_id: string }>(
      `SELECT pt.tag_id, pt.project_id
       FROM project_tags pt
       JOIN user_tags ut ON ut.id = pt.tag_id
       WHERE ut.user_id = ?;`,
      [user.id]
    );
    const byTag = new Map<string, string[]>();
    for (const l of linkRows) {
      const tid = String(l.tag_id);
      const arr = byTag.get(tid) ?? [];
      arr.push(String(l.project_id));
      byTag.set(tid, arr);
    }
    const tags: ProjectTag[] = tagRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      projectIds: byTag.get(String(r.id)) ?? [],
      createdAt: Number(r.created_at),
    }));
    return c.json({ tags });
  });

  app.post('/api/tags', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const body = await parseJsonBody<{ name?: string; color?: string }>(c);
    const name = (body.name ?? '').trim();
    if (!name) throw new ApiHttpError(400, 'PROJECT_NAME_REQUIRED');
    const color =
      body.color && (DEFAULT_TAG_COLORS.has(body.color) || /^#[0-9a-fA-F]{6}$/.test(body.color))
        ? body.color
        : '#138a07';
    const tagId = `tag_${randomHex(8)}`;
    const now = Date.now();
    await db.run(
      `INSERT INTO user_tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?);`,
      [tagId, user.id, name, color, now]
    );
    const tag: ProjectTag = { id: tagId, name, color, projectIds: [], createdAt: now };
    return c.json({ tag }, 201);
  });

  app.patch('/api/tags/:tagId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagId = c.req.param('tagId');
    const existing = await db.get<Record<string, unknown>>(
      `SELECT id, name, color, created_at FROM user_tags WHERE id = ? AND user_id = ?;`,
      [tagId, user.id]
    );
    if (!existing) throw new ApiHttpError(404, 'PROJECT_NOT_FOUND');
    const body = await parseJsonBody<{ name?: string; color?: string }>(c);
    const nextName = body.name?.trim() || String(existing.name);
    const nextColor =
      body.color && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : String(existing.color);
    await db.run(`UPDATE user_tags SET name = ?, color = ? WHERE id = ? AND user_id = ?;`, [
      nextName,
      nextColor,
      tagId,
      user.id,
    ]);
    const links = await db.all<{ project_id: string }>(
      `SELECT project_id FROM project_tags WHERE tag_id = ?;`,
      [tagId]
    );
    return c.json({
      tag: {
        id: tagId,
        name: nextName,
        color: nextColor,
        projectIds: links.map((l) => String(l.project_id)),
        createdAt: Number(existing.created_at),
      } satisfies ProjectTag,
    });
  });

  app.delete('/api/tags/:tagId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagId = c.req.param('tagId');
    await db.run(`DELETE FROM user_tags WHERE id = ? AND user_id = ?;`, [tagId, user.id]);
    return c.json({ deleted: true, id: tagId });
  });

  app.post('/api/tags/:tagId/projects/:projectId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagId = c.req.param('tagId');
    const projectId = c.req.param('projectId');
    const tag = await db.get<{ id: string }>(
      `SELECT id FROM user_tags WHERE id = ? AND user_id = ?;`,
      [tagId, user.id]
    );
    if (!tag) throw new ApiHttpError(404, 'PROJECT_NOT_FOUND');
    const member = await db.get<{ role: string }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member) throw new ApiHttpError(403, 'FORBIDDEN_PROJECT');
    await db.run(`INSERT OR IGNORE INTO project_tags (tag_id, project_id) VALUES (?, ?);`, [
      tagId,
      projectId,
    ]);
    return c.json({ ok: true, tagId, projectId });
  });

  app.delete('/api/tags/:tagId/projects/:projectId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'), ['user_session']);
    const tagId = c.req.param('tagId');
    const projectId = c.req.param('projectId');
    const tag = await db.get<{ id: string }>(
      `SELECT id FROM user_tags WHERE id = ? AND user_id = ?;`,
      [tagId, user.id]
    );
    if (!tag) throw new ApiHttpError(404, 'PROJECT_NOT_FOUND');
    await db.run(`DELETE FROM project_tags WHERE tag_id = ? AND project_id = ?;`, [
      tagId,
      projectId,
    ]);
    return c.json({ ok: true, tagId, projectId });
  });
}
