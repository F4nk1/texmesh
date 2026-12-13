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

  it('handles registration with invites, JWT verification via JWKS, projects and RBAC', async () => {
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

    // 2. Segundo usuario sin invitación debe ser rechazado
    const r2Fail = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@lab.edu', password: 'password123', alias: 'Bob' }),
    });
    expect(r2Fail.status).toBe(403);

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

    // 5. Verificar token de proyecto offline usando JWKS público
    const tokRes = await fetch(`${edge.url}/api/projects/${project.id}/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${d2.token}` },
    });
    const { token: projToken } = (await tokRes.json()) as { token: string };

    const jwksRes = await fetch(`${edge.url}/api/auth/jwks`);
    const { keys } = (await jwksRes.json()) as { keys: JsonWebKey[] };
    const pubKey = await importPublicJwk(keys[0]!);
    const claims = await verifyAuthJwt(projToken, pubKey);
    expect(claims.projects?.[project.id]).toBe('EDITOR');
  });

  it('performs atomic leader election and failover when lease expires', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 1100 });

    const r1 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@lab.edu', password: 'password123', alias: 'Host' }),
    });
    const { token } = (await r1.json()) as { token: string };

    // Nodo A reclama liderazgo
    const hbA = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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
    const resA = (await hbA.json()) as { isLeader: boolean; leader: { leaderNodeId: string; term: number } };
    expect(resA.isLeader).toBe(true);
    expect(resA.leader.leaderNodeId).toBe('node-a');
    expect(resA.leader.term).toBe(1);

    // Nodo B hace heartbeat mientras A está vivo -> sigue siendo réplica
    const hbB1 = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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

    // Esperar expiración del lease de A (simulando caída de PC A)
    await new Promise((r) => setTimeout(r, 1200));

    // Nodo B reclama liderazgo automáticamente -> term sube a 2
    const hbB2 = await fetch(`${edge.url}/api/nodes/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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
    const resB2 = (await hbB2.json()) as { isLeader: boolean; leader: { leaderNodeId: string; term: number } };
    expect(resB2.isLeader).toBe(true);
    expect(resB2.leader.leaderNodeId).toBe('node-b');
    expect(resB2.leader.term).toBe(2);
  });
});
