import { afterEach, describe, expect, it } from 'vitest';
import { importPublicJwk, verifyAuthJwt } from '@texmesh/protocol';
import { startLocalEdgeServer, type LocalEdgeServerHandle } from '../src/local-mock.js';

describe('@texmesh/edge control plane', () => {
  let edge: LocalEdgeServerHandle | null = null;

  afterEach(async () => {
    if (edge) {
      await edge.close();
      edge = null;
    }
  });

  it('handles registration with invites, JWT verification via JWKS, projects, token isolation and non-downgrade RBAC', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 2000 });

    // 1. Primer usuario registrado se vuelve admin automáticamente
    const r1 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@lab.edu', password: 'password123', alias: 'Admin' }),
    });
    expect(r1.status).toBe(201);
    const d1 = (await r1.json()) as { token: string; user: { id: string; isAdmin: boolean } };
    expect(d1.user.isAdmin).toBe(true);

    // El último Admin no puede quitarse el rol de Admin a sí mismo (LOG-09)
    const selfDemote = await fetch(`${edge.url}/api/admin/users/${d1.user.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAdmin: false }),
    });
    expect(selfDemote.status).toBe(400);

    // 2. Segundo usuario sin invitación debe ser rechazado
    const r2Fail = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'en' },
      body: JSON.stringify({ email: 'bob@lab.edu', password: 'password123', alias: 'Bob' }),
    });
    expect(r2Fail.status).toBe(403);
    const r2FailJson = (await r2Fail.json()) as { error: string; code: string };
    expect(r2FailJson.code).toBe('INVITE_REQUIRED');
    expect(r2FailJson.error).toContain('invitation code');

    // 3. Admin emite código de invitación y Bob se registra
    const invRes = await fetch(`${edge.url}/api/admin/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxUses: 5 }),
    });
    const { invite } = (await invRes.json()) as { invite: { code: string } };

    const r2 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob@lab.edu',
        password: 'password123',
        alias: 'Bob',
        inviteCode: invite.code,
      }),
    });
    expect(r2.status).toBe(201);
    const d2 = (await r2.json()) as { token: string; user: { id: string } };

    // 4. Crear proyecto e invitar a Bob como EDITOR
    const projRes = await fetch(`${edge.url}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Paper NeurIPS' }),
    });
    const { project } = (await projRes.json()) as { project: { id: string } };

    const pInvRes = await fetch(`${edge.url}/api/projects/${project.id}/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'EDITOR' }),
    });
    const { invite: pInv } = (await pInvRes.json()) as { invite: { code: string } };

    const accRes = await fetch(`${edge.url}/api/projects/invites/${pInv.code}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d2.token}` },
    });
    expect(accRes.status).toBe(200);

    // Si Bob abre después un enlace VIEWER, NO debe ser degradado de EDITOR a VIEWER (LOG-06)
    const vInvRes = await fetch(`${edge.url}/api/projects/${project.id}/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'VIEWER' }),
    });
    const { invite: vInv } = (await vInvRes.json()) as { invite: { code: string } };
    const accViewer = await fetch(`${edge.url}/api/projects/invites/${vInv.code}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d2.token}` },
    });
    const accViewerData = (await accViewer.json()) as { project: { role: string } };
    expect(accViewerData.project.role).toBe('EDITOR');

    // 5. Verificar token de proyecto offline usando JWKS público y rechazo en Edge (SEC-02)
    const tokRes = await fetch(`${edge.url}/api/projects/${project.id}/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    const { token: adminProjToken } = (await tokRes.json()) as { token: string };

    // SEC-02: usar projectToken contra /api/admin/users DEBE fallar con 403
    const abuseRes = await fetch(`${edge.url}/api/admin/users`, {
      headers: { Authorization: `Bearer ${adminProjToken}` },
    });
    expect(abuseRes.status).toBe(403);

    const jwksRes = await fetch(`${edge.url}/api/auth/jwks`);
    const { keys } = (await jwksRes.json()) as { keys: JsonWebKey[] };
    const pubKey = await importPublicJwk(keys[0]!);
    const claims = await verifyAuthJwt(adminProjToken, pubKey);
    expect(claims.tokenType).toBe('project_access');
    expect(claims.projects?.[project.id]).toBe('OWNER');
  });

  it('supports Dashboard tags, archive, trash/restore, collaborator leave, and revocable node host tokens', async () => {
    edge = await startLocalEdgeServer();

    const r1 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@lab.edu', password: 'password123', alias: 'Owner' }),
    });
    const d1 = (await r1.json()) as { token: string; user: { id: string } };

    // Crear etiqueta con color
    const tagRes = await fetch(`${edge.url}/api/tags`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ICML 2027', color: '#0d6efd' }),
    });
    expect(tagRes.status).toBe(201);
    const { tag } = (await tagRes.json()) as { tag: { id: string } };

    // Crear proyecto con etiqueta asignada
    const pRes = await fetch(`${edge.url}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ICML Draft', tagIds: [tag.id] }),
    });
    const { project } = (await pRes.json()) as { project: { id: string; tagIds: string[] } };
    expect(project.tagIds).toEqual([tag.id]);

    // Archivar y enviar a Papelera (Trash)
    const patchRes = await fetch(`${edge.url}/api/projects/${project.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: true, trashed: true }),
    });
    const patched = (await patchRes.json()) as {
      project: { archived: boolean; trashed: boolean };
    };
    expect(patched.project.archived).toBe(true);
    expect(patched.project.trashed).toBe(true);

    // Emitir NODE_AUTH_TOKEN revocable de larga duración (LOG-01)
    const ntkRes = await fetch(`${edge.url}/api/nodes/tokens`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'workstation-1', ttlDays: 365 }),
    });
    expect(ntkRes.status).toBe(201);
    const { token: nodeToken, record } = (await ntkRes.json()) as {
      token: string;
      record: { id: string };
    };

    // El nodeToken funciona en /api/nodes/heartbeat pero NO en /api/projects
    const hbOk = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${nodeToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'ws-1',
        publicUrl: 'http://127.0.0.1:3000',
        canLead: true,
        shareCompiler: true,
        hasTexlive: true,
        activeJobs: 0,
      }),
    });
    expect(hbOk.status).toBe(200);

    const projForbidden = await fetch(`${edge.url}/api/projects`, {
      headers: { Authorization: `Bearer ${nodeToken}` },
    });
    expect(projForbidden.status).toBe(403);

    // Revocar nodeToken -> heartbeat inmediato da 401
    await fetch(`${edge.url}/api/nodes/tokens/${record.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    const hbRevoked = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${nodeToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'ws-1',
        publicUrl: 'http://127.0.0.1:3000',
        canLead: true,
        shareCompiler: true,
        hasTexlive: true,
        activeJobs: 0,
      }),
    });
    expect(hbRevoked.status).toBe(401);
  });

  it('performs atomic leader election, blocks unauthenticated /api/nodes and blocks leader hijacking (SEC-05)', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 1100 });

    // GET /api/nodes sin autenticación debe ser rechazado (SEC-05)
    const unauthNodes = await fetch(`${edge.url}/api/nodes`);
    expect(unauthNodes.status).toBe(401);

    const r1 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host1@lab.edu', password: 'password123', alias: 'Host1' }),
    });
    const { token: tok1 } = (await r1.json()) as { token: string };

    const invRes = await fetch(`${edge.url}/api/admin/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxUses: 2 }),
    });
    const { invite } = (await invRes.json()) as { invite: { code: string } };
    const r2 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'host2@lab.edu',
        password: 'password123',
        alias: 'Host2',
        inviteCode: invite.code,
      }),
    });
    const { token: tok2 } = (await r2.json()) as { token: string };

    // Nodo A (de Host1) reclama liderazgo
    const hbA = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'node-a',
        publicUrl: 'http://127.0.0.1:4001',
        canLead: true,
        shareCompiler: true,
        hasTexlive: true,
        activeJobs: 0,
        leaseTtlMs: 1100,
      }),
    });
    const resA = (await hbA.json()) as {
      isLeader: boolean;
      leader: { leaderNodeId: string; term: number };
    };
    expect(resA.isLeader).toBe(true);
    expect(resA.leader.leaderNodeId).toBe('node-a');
    expect(resA.leader.term).toBe(1);

    // Host2 intenta secuestrar 'node-a' o hacerle step-down -> 403 (SEC-05)
    const hijack = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok2}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'node-a',
        publicUrl: 'https://evil.example.com',
        canLead: true,
        shareCompiler: false,
        hasTexlive: false,
        activeJobs: 0,
      }),
    });
    expect(hijack.status).toBe(403);

    const fakeStepDown = await fetch(`${edge.url}/api/nodes/step-down`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok2}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: 'node-a' }),
    });
    expect(fakeStepDown.status).toBe(403);

    // Nodo B (de Host2) hace heartbeat legítimo mientras A está vivo -> réplica
    const hbB1 = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok2}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'node-b',
        publicUrl: 'http://127.0.0.1:4002',
        canLead: true,
        shareCompiler: true,
        hasTexlive: true,
        activeJobs: 0,
        leaseTtlMs: 1100,
      }),
    });
    const resB1 = (await hbB1.json()) as { isLeader: boolean; leader: { leaderNodeId: string } };
    expect(resB1.isLeader).toBe(false);
    expect(resB1.leader.leaderNodeId).toBe('node-a');

    // Esperar expiración del lease de A
    await new Promise((r) => setTimeout(r, 1200));

    // Nodo B reclama liderazgo automáticamente -> term sube a 2
    const hbB2 = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok2}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nodeId: 'node-b',
        publicUrl: 'http://127.0.0.1:4002',
        canLead: true,
        shareCompiler: true,
        hasTexlive: true,
        activeJobs: 0,
        leaseTtlMs: 5000,
      }),
    });
    const resB2 = (await hbB2.json()) as {
      isLeader: boolean;
      leader: { leaderNodeId: string; term: number };
    };
    expect(resB2.isLeader).toBe(true);
    expect(resB2.leader.leaderNodeId).toBe('node-b');
    expect(resB2.leader.term).toBe(2);
  });

  it('returns 400 on malformed JSON, verifies/revokes node_host tokens via /api/nodes/verify-host, adopts offline proj_local_* IDs, and retries failed migrations', async () => {
    edge = await startLocalEdgeServer();

    // 1. JSON malformado -> 400 (no 500)
    const badJson = await fetch(`${edge.url}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJson.status).toBe(400);

    // 2. Registrar usuario y crear token node_host
    const reg = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ops@lab.edu', password: 'password123', alias: 'Ops' }),
    });
    const { token } = (await reg.json()) as { token: string };

    const mintRes = await fetch(`${edge.url}/api/nodes/tokens`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Revocable Host' }),
    });
    expect(mintRes.status).toBe(201);
    const { token: hostToken, record } = (await mintRes.json()) as {
      token: string;
      record: { id: string };
    };

    // 3. /api/nodes/verify-host acepta token activo y rechaza tras revocar
    const verifyOk = await fetch(`${edge.url}/api/nodes/verify-host`, {
      headers: { Authorization: `Bearer ${hostToken}` },
    });
    expect(verifyOk.status).toBe(200);

    await fetch(`${edge.url}/api/nodes/tokens/${record.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    const verifyRevoked = await fetch(`${edge.url}/api/nodes/verify-host`, {
      headers: { Authorization: `Bearer ${hostToken}` },
    });
    expect(verifyRevoked.status).toBe(401);

    // 4. Adopción idempotente de ID offline proj_local_*
    const adopt1 = await fetch(`${edge.url}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'proj_local_abc12345', name: 'Offline Draft' }),
    });
    expect(adopt1.status).toBe(201);
    const adopted = (await adopt1.json()) as { project: { id: string } };
    expect(adopted.project.id).toBe('proj_local_abc12345');

    const adopt2 = await fetch(`${edge.url}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'proj_local_abc12345', name: 'Offline Draft' }),
    });
    expect(adopt2.status).toBe(200);

    // 5. createMigrationRunner no queda atascado tras un fallo transitorio de D1
    const { createMigrationRunner } = await import('../src/core/migrations.js');
    let attempts = 0;
    const flakyDb = {
      exec: async () => {
        attempts++;
        if (attempts === 1) throw new Error('Transient D1 timeout');
      },
      run: async () => {
        attempts++;
        if (attempts === 1) throw new Error('Transient D1 timeout');
        return { changes: 0 };
      },
      get: async () => null,
      all: async () => [],
    };
    const ensure = createMigrationRunner(flakyDb as never);
    await expect(ensure()).rejects.toThrow('Transient D1 timeout');
    await expect(ensure()).resolves.toBeUndefined();
    expect(attempts).toBeGreaterThan(1);
  });
});
