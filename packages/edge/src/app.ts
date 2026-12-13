import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  exportPrivateJwk,
  exportPublicJwk,
  generateEd25519KeyPair,
  hashPassword,
  importPrivateJwk,
  importPublicJwk,
  randomHex,
  signAuthJwt,
  verifyAuthJwt,
  verifyPassword,
  type AuthJwtClaims,
  type HeartbeatRequest,
  type HeartbeatResponse,
  type InviteRecord,
  type LatexCompiler,
  type LeaderInfo,
  type NodeDescriptor,
  type PeerRole,
  type ProjectMemberInfo,
  type ProjectSummary,
  type UserProfile,
} from '@texmesh/protocol';
import type { EdgeSqlAdapter } from './db-adapter.js';

export interface EdgeAppOptions {
  db: EdgeSqlAdapter;
  maxUsers?: number;
  defaultLeaseTtlMs?: number;
  activeNodeWindowMs?: number;
  issuer?: string;
  /** Opcional: para aprovisionamiento automático de Named Tunnels en Cloudflare */
  cloudflare?: {
    apiToken?: string;
    accountId?: string;
    zoneId?: string;
    domain?: string;
  };
}

const VALID_COMPILERS: ReadonlySet<LatexCompiler> = new Set(['pdflatex', 'xelatex', 'lualatex']);

export function createEdgeApp(options: EdgeAppOptions) {
  const db = options.db;
  const maxUsers = options.maxUsers ?? 50;
  const defaultLeaseTtlMs = options.defaultLeaseTtlMs ?? 60_000;
  const activeNodeWindowMs = options.activeNodeWindowMs ?? 120_000;
  const issuer = options.issuer ?? 'texmesh-edge';

  let cachedKeys: { privateKey: CryptoKey; publicKey: CryptoKey; publicJwk: JsonWebKey } | null =
    null;

  async function ensureSigningKeys() {
    if (cachedKeys) return cachedKeys;

    const privRow = await db.get<{ value: string }>(
      `SELECT value FROM kv_config WHERE key = 'ed25519_private_jwk';`
    );
    const pubRow = await db.get<{ value: string }>(
      `SELECT value FROM kv_config WHERE key = 'ed25519_public_jwk';`
    );

    if (privRow && pubRow) {
      const privJwk = JSON.parse(privRow.value) as JsonWebKey;
      const pubJwk = JSON.parse(pubRow.value) as JsonWebKey;
      cachedKeys = {
        privateKey: await importPrivateJwk(privJwk),
        publicKey: await importPublicJwk(pubJwk),
        publicJwk: pubJwk,
      };
      return cachedKeys;
    }

    const kp = await generateEd25519KeyPair();
    const privJwk = await exportPrivateJwk(kp.privateKey);
    const pubJwk = await exportPublicJwk(kp.publicKey);
    await db.run(
      `INSERT OR REPLACE INTO kv_config (key, value) VALUES ('ed25519_private_jwk', ?);`,
      [JSON.stringify(privJwk)]
    );
    await db.run(
      `INSERT OR REPLACE INTO kv_config (key, value) VALUES ('ed25519_public_jwk', ?);`,
      [JSON.stringify(pubJwk)]
    );
    cachedKeys = { privateKey: kp.privateKey, publicKey: kp.publicKey, publicJwk: pubJwk };
    return cachedKeys;
  }

  async function getUserById(userId: string): Promise<UserProfile | null> {
    const row = await db.get<Record<string, unknown>>(
      `SELECT id, email, alias, is_admin, can_be_host, created_at FROM users WHERE id = ?;`,
      [userId]
    );
    if (!row) return null;
    return mapUserRow(row);
  }

  async function requireAuth(authHeader: string | undefined): Promise<{
    claims: AuthJwtClaims;
    user: UserProfile;
  }> {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new HttpError(401, 'Token de autenticación requerido');
    }
    const token = authHeader.slice(7).trim();
    const keys = await ensureSigningKeys();
    let claims: AuthJwtClaims;
    try {
      claims = await verifyAuthJwt(token, keys.publicKey);
    } catch (err) {
      throw new HttpError(401, err instanceof Error ? err.message : 'Token inválido');
    }
    const user = await getUserById(claims.sub);
    if (!user) {
      throw new HttpError(401, 'Usuario no encontrado');
    }
    return { claims, user };
  }

  async function issueUserToken(
    user: UserProfile,
    projects?: Record<string, PeerRole>,
    ttlSeconds: number = 60 * 60 * 24
  ): Promise<string> {
    const keys = await ensureSigningKeys();
    return await signAuthJwt(
      {
        sub: user.id,
        email: user.email,
        alias: user.alias,
        isAdmin: user.isAdmin,
        canBeHost: user.canBeHost,
        projects,
      },
      keys.privateKey,
      { issuer, ttlSeconds }
    );
  }

  async function readLeaderInfo(now: number = Date.now()): Promise<LeaderInfo> {
    const lease = await db.get<Record<string, unknown>>(
      `SELECT leader_node_id, leader_url, term, lease_expires_at FROM leader_lease WHERE id = 1;`
    );
    const cutoff = now - activeNodeWindowMs;
    const stats = await db.get<Record<string, unknown>>(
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

  const app = new Hono();

  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      maxAge: 86400,
    })
  );

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.message }, err.status as 400);
    }
    return c.json({ error: err instanceof Error ? err.message : 'Error interno' }, 500);
  });

  app.get('/health', async (c) => {
    const leader = await readLeaderInfo();
    return c.json({ ok: true, service: 'texmesh-edge', leader });
  });

  app.get('/api/auth/jwks', async (c) => {
    const keys = await ensureSigningKeys();
    return c.json({ keys: [{ ...keys.publicJwk, kid: 'texmesh-ed25519-v1', use: 'sig', alg: 'EdDSA' }] });
  });

  // ─── AUTH & REGISTRO (TOPE ≤ 50 USUARIOS) ──────────────────────────────────

  app.post('/api/auth/register', async (c) => {
    const body = await c.req.json<{
      email?: string;
      password?: string;
      alias?: string;
      inviteCode?: string;
    }>();

    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    const alias = (body.alias ?? email.split('@')[0] ?? 'Usuario').trim();

    if (!email.includes('@') || email.length < 5) {
      throw new HttpError(400, 'Correo electrónico inválido');
    }
    if (password.length < 8) {
      throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
    }

    const existing = await db.get<{ id: string }>(`SELECT id FROM users WHERE email = ?;`, [email]);
    if (existing) {
      throw new HttpError(409, 'Este correo ya está registrado');
    }

    const countRow = await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users;`);
    const currentCount = Number(countRow?.cnt ?? 0);
    if (currentCount >= maxUsers) {
      throw new HttpError(403, `Límite máximo de usuarios alcanzado (${maxUsers})`);
    }

    const isFirstUser = currentCount === 0;
    const now = Date.now();

    if (!isFirstUser) {
      const code = (body.inviteCode ?? '').trim();
      if (!code) {
        throw new HttpError(403, 'Se requiere código de invitación para registrarse');
      }
      const invite = await db.get<Record<string, unknown>>(
        `SELECT code, kind, expires_at, max_uses, uses_count FROM invites WHERE code = ? AND kind = 'REGISTER';`,
        [code]
      );
      if (!invite) {
        throw new HttpError(403, 'Código de invitación inválido');
      }
      if (Number(invite.expires_at) < now) {
        throw new HttpError(403, 'Código de invitación expirado');
      }
      if (Number(invite.uses_count) >= Number(invite.max_uses)) {
        throw new HttpError(403, 'Código de invitación agotado');
      }
      await db.run(`UPDATE invites SET uses_count = uses_count + 1 WHERE code = ?;`, [code]);
    }

    const userId = `usr_${randomHex(8)}`;
    const passwordHash = await hashPassword(password);
    // Todos los miembros técnicos aprobados pueden correr el repo como host (can_be_host=1)
    await db.run(
      `INSERT INTO users (id, email, alias, password_hash, is_admin, can_be_host, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?);`,
      [userId, email, alias, passwordHash, isFirstUser ? 1 : 0, now]
    );

    const user = (await getUserById(userId))!;
    const token = await issueUserToken(user);
    return c.json({ user, token }, 201);
  });

  app.post('/api/auth/login', async (c) => {
    const body = await c.req.json<{ email?: string; password?: string }>();
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';

    const row = await db.get<Record<string, unknown>>(
      `SELECT id, email, alias, password_hash, is_admin, can_be_host, created_at FROM users WHERE email = ?;`,
      [email]
    );
    if (!row || !(await verifyPassword(password, String(row.password_hash)))) {
      throw new HttpError(401, 'Credenciales inválidas');
    }

    const user = mapUserRow(row);
    const token = await issueUserToken(user);
    return c.json({ user, token });
  });

  app.get('/api/auth/me', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    return c.json({ user });
  });

  // ─── ADMIN: INVITACIONES DE REGISTRO Y USUARIOS ────────────────────────────

  app.post('/api/admin/invites', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.isAdmin) throw new HttpError(403, 'Solo administradores');

    const body = await c.req.json<{ maxUses?: number; ttlHours?: number }>().catch(() => ({} as { maxUses?: number; ttlHours?: number }));
    const code = `reg_${randomHex(10)}`;
    const maxUses = Math.max(1, Math.min(50, Number(body.maxUses ?? 10)));
    const ttlHours = Math.max(1, Math.min(720, Number(body.ttlHours ?? 168)));
    const expiresAt = Date.now() + ttlHours * 3600 * 1000;

    await db.run(
      `INSERT INTO invites (code, kind, project_id, role, created_by, expires_at, max_uses, uses_count)
       VALUES (?, 'REGISTER', NULL, NULL, ?, ?, ?, 0);`,
      [code, user.id, expiresAt, maxUses]
    );

    const invite: InviteRecord = {
      code,
      kind: 'REGISTER',
      createdBy: user.id,
      expiresAt,
      maxUses,
      usesCount: 0,
    };
    return c.json({ invite }, 201);
  });

  app.get('/api/admin/users', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.isAdmin) throw new HttpError(403, 'Solo administradores');
    const rows = await db.all<Record<string, unknown>>(
      `SELECT id, email, alias, is_admin, can_be_host, created_at FROM users ORDER BY created_at ASC;`
    );
    return c.json({ users: rows.map(mapUserRow) });
  });

  app.patch('/api/admin/users/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.isAdmin) throw new HttpError(403, 'Solo administradores');
    const targetId = c.req.param('userId');
    const body = await c.req.json<{ canBeHost?: boolean; isAdmin?: boolean }>();
    const target = await getUserById(targetId);
    if (!target) throw new HttpError(404, 'Usuario no encontrado');

    await db.run(`UPDATE users SET can_be_host = ?, is_admin = ? WHERE id = ?;`, [
      body.canBeHost !== undefined ? (body.canBeHost ? 1 : 0) : target.canBeHost ? 1 : 0,
      body.isAdmin !== undefined ? (body.isAdmin ? 1 : 0) : target.isAdmin ? 1 : 0,
      targetId,
    ]);
    return c.json({ user: await getUserById(targetId) });
  });

  // ─── PROYECTOS, MIEMBROS Y TOKENS DE PROYECTO ──────────────────────────────

  app.get('/api/projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const rows = await db.all<Record<string, unknown>>(
      `SELECT p.id, p.name, p.owner_id, p.main_file, p.compiler, p.members_only_replication,
              p.created_at, p.updated_at, m.role
       FROM projects p
       JOIN project_members m ON m.project_id = p.id
       WHERE m.user_id = ?
       ORDER BY p.updated_at DESC;`,
      [user.id]
    );
    return c.json({ projects: rows.map(mapProjectRow) });
  });

  app.post('/api/projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const body = await c.req.json<{
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
    }>();

    const name = (body.name ?? '').trim();
    if (!name) throw new HttpError(400, 'El nombre del proyecto es obligatorio');
    const mainFile = (body.mainFile ?? 'main.tex').trim() || 'main.tex';
    const compiler: LatexCompiler =
      body.compiler && VALID_COMPILERS.has(body.compiler) ? body.compiler : 'pdflatex';
    const membersOnly = body.membersOnlyReplication ? 1 : 0;

    const projectId = `proj_${randomHex(8)}`;
    const now = Date.now();
    await db.run(
      `INSERT INTO projects (id, name, owner_id, main_file, compiler, members_only_replication, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [projectId, name, user.id, mainFile, compiler, membersOnly, now, now]
    );
    await db.run(
      `INSERT INTO project_members (project_id, user_id, role, updated_at)
       VALUES (?, ?, 'OWNER', ?);`,
      [projectId, user.id, now]
    );

    const project: ProjectSummary = {
      id: projectId,
      name,
      ownerId: user.id,
      mainFile,
      compiler,
      membersOnlyReplication: membersOnly === 1,
      role: 'OWNER',
      createdAt: now,
      updatedAt: now,
    };
    return c.json({ project }, 201);
  });

  app.patch('/api/projects/:id', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member || (member.role !== 'OWNER' && member.role !== 'EDITOR')) {
      throw new HttpError(403, 'Sin permisos para modificar este proyecto');
    }
    const current = await db.get<Record<string, unknown>>(
      `SELECT id, name, owner_id, main_file, compiler, members_only_replication, created_at, updated_at
       FROM projects WHERE id = ?;`,
      [projectId]
    );
    if (!current) throw new HttpError(404, 'Proyecto no encontrado');

    const body = await c.req.json<{
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
    }>();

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
    const now = Date.now();

    await db.run(
      `UPDATE projects SET name = ?, main_file = ?, compiler = ?, members_only_replication = ?, updated_at = ?
       WHERE id = ?;`,
      [nextName, nextMain, nextCompiler, nextMembersOnly, now, projectId]
    );

    return c.json({
      project: {
        id: projectId,
        name: nextName,
        ownerId: String(current.owner_id),
        mainFile: nextMain,
        compiler: nextCompiler,
        membersOnlyReplication: nextMembersOnly === 1,
        role: member.role,
        createdAt: Number(current.created_at),
        updatedAt: now,
      } satisfies ProjectSummary,
    });
  });

  app.delete('/api/projects/:id', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member || (member.role !== 'OWNER' && !user.isAdmin)) {
      throw new HttpError(403, 'Solo el OWNER puede eliminar el proyecto');
    }
    await db.run(`DELETE FROM projects WHERE id = ?;`, [projectId]);
    return c.json({ deleted: true, projectId });
  });

  app.get('/api/projects/:id/members', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller) throw new HttpError(403, 'No eres miembro de este proyecto');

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

  app.post('/api/projects/:id/invites', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') {
      throw new HttpError(403, 'Solo el OWNER puede invitar miembros');
    }
    const body = await c.req.json<{ role?: 'EDITOR' | 'VIEWER'; maxUses?: number; ttlHours?: number }>().catch(() => ({} as { role?: 'EDITOR' | 'VIEWER'; maxUses?: number; ttlHours?: number }));
    const role: 'EDITOR' | 'VIEWER' = body.role === 'VIEWER' ? 'VIEWER' : 'EDITOR';
    const maxUses = Math.max(1, Math.min(50, Number(body.maxUses ?? 5)));
    const ttlHours = Math.max(1, Math.min(720, Number(body.ttlHours ?? 72)));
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
    const { user } = await requireAuth(c.req.header('authorization'));
    const code = c.req.param('code').trim();
    const now = Date.now();
    const invite = await db.get<Record<string, unknown>>(
      `SELECT code, project_id, role, expires_at, max_uses, uses_count
       FROM invites WHERE code = ? AND kind = 'PROJECT';`,
      [code]
    );
    if (!invite) throw new HttpError(404, 'Invitación no encontrada');
    if (Number(invite.expires_at) < now) throw new HttpError(400, 'Invitación expirada');
    if (Number(invite.uses_count) >= Number(invite.max_uses)) {
      throw new HttpError(400, 'Invitación agotada');
    }

    const projectId = String(invite.project_id);
    const role = String(invite.role) as 'EDITOR' | 'VIEWER';
    await db.run(
      `INSERT INTO project_members (project_id, user_id, role, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id, user_id) DO UPDATE SET
         role = CASE WHEN project_members.role = 'OWNER' THEN 'OWNER' ELSE excluded.role END,
         updated_at = excluded.updated_at;`,
      [projectId, user.id, role, now]
    );
    await db.run(`UPDATE invites SET uses_count = uses_count + 1 WHERE code = ?;`, [code]);

    const row = await db.get<Record<string, unknown>>(
      `SELECT p.id, p.name, p.owner_id, p.main_file, p.compiler, p.members_only_replication,
              p.created_at, p.updated_at, m.role
       FROM projects p
       JOIN project_members m ON m.project_id = p.id
       WHERE p.id = ? AND m.user_id = ?;`,
      [projectId, user.id]
    );
    return c.json({ project: row ? mapProjectRow(row) : null });
  });

  app.patch('/api/projects/:id/members/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const targetId = c.req.param('userId');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') {
      throw new HttpError(403, 'Solo el OWNER puede cambiar roles');
    }
    const body = await c.req.json<{ role?: 'EDITOR' | 'VIEWER' }>();
    if (body.role !== 'EDITOR' && body.role !== 'VIEWER') {
      throw new HttpError(400, "role debe ser 'EDITOR' o 'VIEWER'");
    }
    const target = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, targetId]
    );
    if (!target) throw new HttpError(404, 'Miembro no encontrado');
    if (target.role === 'OWNER') throw new HttpError(400, 'No se puede degradar al OWNER');

    await db.run(
      `UPDATE project_members SET role = ?, updated_at = ? WHERE project_id = ? AND user_id = ?;`,
      [body.role, Date.now(), projectId, targetId]
    );
    return c.json({ ok: true, userId: targetId, role: body.role });
  });

  app.delete('/api/projects/:id/members/:userId', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const targetId = c.req.param('userId');
    const caller = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!caller || caller.role !== 'OWNER') {
      throw new HttpError(403, 'Solo el OWNER puede revocar miembros');
    }
    const target = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, targetId]
    );
    if (!target) throw new HttpError(404, 'Miembro no encontrado');
    if (target.role === 'OWNER') throw new HttpError(400, 'No se puede expulsar al OWNER');

    await db.run(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?;`, [
      projectId,
      targetId,
    ]);
    return c.json({ revoked: true, userId: targetId });
  });

  /**
   * Emite un JWT con los permisos de proyectos vigentes del usuario (para que Líder/Réplicas
   * verifiquen RBAC localmente sin round-trip por cada update Yjs).
   */
  app.post('/api/projects/:id/token', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    const projectId = c.req.param('id');
    const member = await db.get<{ role: PeerRole }>(
      `SELECT role FROM project_members WHERE project_id = ? AND user_id = ?;`,
      [projectId, user.id]
    );
    if (!member) throw new HttpError(403, 'Sin acceso a este proyecto');

    const projectToken = await issueUserToken(user, { [projectId]: member.role }, 60 * 60 * 4);
    return c.json({ token: projectToken, role: member.role, projectId });
  });

  /**
   * Lista los proyectos replicables para un nodo autenticado (solo los globales del grupo
   * o aquellos donde el dueño del nodo es miembro).
   */
  app.get('/api/nodes/replicable-projects', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.canBeHost) {
      throw new HttpError(403, 'Este usuario no está autorizado como nodo Host');
    }
    const rows = await db.all<Record<string, unknown>>(
      `SELECT DISTINCT p.id, p.name, p.owner_id, p.main_file, p.compiler,
              p.members_only_replication, p.created_at, p.updated_at,
              COALESCE(m.role, 'VIEWER') AS role
       FROM projects p
       LEFT JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
       WHERE p.members_only_replication = 0 OR m.user_id IS NOT NULL
       ORDER BY p.updated_at DESC;`,
      [user.id]
    );
    return c.json({ projects: rows.map(mapProjectRow) });
  });

  // ─── REGISTRO DE NODOS Y ELECCIÓN ATÓMICA DE LÍDER ─────────────────────────

  app.get('/api/leader', async (c) => {
    const leader = await readLeaderInfo();
    return c.json(leader);
  });

  app.get('/api/nodes', async (c) => {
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
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.canBeHost) {
      throw new HttpError(403, 'Usuario sin permiso can_be_host');
    }

    const body = await c.req.json<HeartbeatRequest>();
    const nodeId = (body.nodeId ?? '').trim();
    const publicUrl = (body.publicUrl ?? '').trim().replace(/\/+$/, '');
    if (!nodeId || !publicUrl) {
      throw new HttpError(400, 'nodeId y publicUrl son obligatorios');
    }

    const now = Date.now();
    const leaseTtlMs = Math.max(1000, Math.min(300_000, Number(body.leaseTtlMs ?? defaultLeaseTtlMs)));
    const nextExpiry = now + leaseTtlMs;

    await db.run(
      `INSERT INTO nodes (node_id, owner_user_id, public_url, can_lead, share_compiler, has_texlive, active_jobs, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(node_id) DO UPDATE SET
         owner_user_id = excluded.owner_user_id,
         public_url = excluded.public_url,
         can_lead = excluded.can_lead,
         share_compiler = excluded.share_compiler,
         has_texlive = excluded.has_texlive,
         active_jobs = excluded.active_jobs,
         last_seen_at = excluded.last_seen_at;`,
      [
        nodeId,
        user.id,
        publicUrl,
        body.canLead ? 1 : 0,
        body.shareCompiler ? 1 : 0,
        body.hasTexlive ? 1 : 0,
        Math.max(0, Number(body.activeJobs ?? 0)),
        now,
      ]
    );

    if (body.canLead) {
      // 1. Si ya somos el Líder actual con lease vigente, renovar lease sin incrementar term
      const renewed = await db.run(
        `UPDATE leader_lease
         SET leader_url = ?, lease_expires_at = ?
         WHERE id = 1 AND leader_node_id = ? AND lease_expires_at >= ?;`,
        [publicUrl, nextExpiry, nodeId, now]
      );

      // 2. Si no hay líder activo o el lease expiró, reclamar liderazgo atómicamente (incrementa term)
      if (renewed.changes === 0) {
        await db.run(
          `UPDATE leader_lease
           SET leader_node_id = ?, leader_url = ?, term = term + 1, lease_expires_at = ?
           WHERE id = 1 AND (leader_node_id IS NULL OR lease_expires_at < ?);`,
          [nodeId, publicUrl, nextExpiry, now]
        );
      }
    }

    const leader = await readLeaderInfo(now);
    const resp: HeartbeatResponse = {
      ok: true,
      isLeader: leader.leaderNodeId === nodeId,
      leader,
    };
    return c.json(resp);
  });

  app.post('/api/nodes/step-down', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.canBeHost) throw new HttpError(403, 'Sin permiso');
    const body = await c.req.json<{ nodeId?: string }>();
    const nodeId = (body.nodeId ?? '').trim();
    if (!nodeId) throw new HttpError(400, 'nodeId obligatorio');

    await db.run(
      `UPDATE leader_lease SET lease_expires_at = 0 WHERE id = 1 AND leader_node_id = ?;`,
      [nodeId]
    );
    return c.json({ ok: true, leader: await readLeaderInfo() });
  });

  // ─── PROVISIÓN OPCIONAL DE CLOUDFLARE NAMED TUNNEL (ADMIN) ─────────────────

  app.post('/api/admin/provision-tunnel', async (c) => {
    const { user } = await requireAuth(c.req.header('authorization'));
    if (!user.isAdmin) throw new HttpError(403, 'Solo administradores');

    const cf = options.cloudflare;
    if (!cf?.apiToken || !cf.accountId || !cf.zoneId || !cf.domain) {
      throw new HttpError(
        501,
        'Cloudflare API no configurada en este Edge (define CF_API_TOKEN, CF_ACCOUNT_ID, CF_ZONE_ID, CF_DOMAIN)'
      );
    }

    const body = await c.req.json<{ slug?: string }>();
    const slug = (body.slug ?? '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!slug || slug.length < 2 || slug.length > 32) {
      throw new HttpError(400, 'slug inválido (2..32 caracteres alfanuméricos)');
    }

    const tunnelName = `texmesh-node-${slug}`;
    const hostname = `node-${slug}.${cf.domain}`;
    const cfHeaders = {
      Authorization: `Bearer ${cf.apiToken}`,
      'Content-Type': 'application/json',
    };

    const createRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cf.accountId}/cfd_tunnel`,
      {
        method: 'POST',
        headers: cfHeaders,
        body: JSON.stringify({ name: tunnelName, config_src: 'cloudflare' }),
      }
    );
    const createData = (await createRes.json()) as {
      success: boolean;
      result?: { id: string; token: string };
      errors?: Array<{ message: string }>;
    };
    if (!createRes.ok || !createData.success || !createData.result) {
      throw new HttpError(502, `Error creando túnel en Cloudflare: ${createData.errors?.[0]?.message ?? createRes.statusText}`);
    }

    const tunnelId = createData.result.id;
    const tunnelToken = createData.result.token;

    // Configurar ingress hacia localhost:3000 del compañero
    await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${cf.accountId}/cfd_tunnel/${tunnelId}/configurations`,
      {
        method: 'PUT',
        headers: cfHeaders,
        body: JSON.stringify({
          config: {
            ingress: [
              { hostname, service: 'http://localhost:3000' },
              { service: 'http_status:404' },
            ],
          },
        }),
      }
    );

    // Crear registro CNAME en la zona DNS
    await fetch(`https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/dns_records`, {
      method: 'POST',
      headers: cfHeaders,
      body: JSON.stringify({
        type: 'CNAME',
        name: hostname,
        content: `${tunnelId}.cfargotunnel.com`,
        proxied: true,
      }),
    });

    return c.json({
      tunnelId,
      hostname,
      publicUrl: `https://${hostname}`,
      cfTunnelToken: tunnelToken,
    }, 201);
  });

  return app;
}

class HttpError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    alias: String(row.alias),
    isAdmin: Number(row.is_admin) === 1,
    canBeHost: Number(row.can_be_host) === 1,
    createdAt: Number(row.created_at),
  };
}

function mapProjectRow(row: Record<string, unknown>): ProjectSummary {
  return {
    id: String(row.id),
    name: String(row.name),
    ownerId: String(row.owner_id),
    mainFile: String(row.main_file),
    compiler: String(row.compiler) as LatexCompiler,
    membersOnlyReplication: Number(row.members_only_replication) === 1,
    role: String(row.role) as PeerRole,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}
