import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { startLocalEdgeServer, type LocalEdgeServerHandle } from '@texmesh/edge';
import { LatexLogParser } from '@texmesh/latex-core';
import {
  SyncSubType,
  WireChannel,
  decodeWireFrame,
  encodeWireFrame,
  type CompileResult,
  type ProjectManifestEntry,
} from '@texmesh/protocol';
import { TexMeshNodeServer } from '../src/server.js';
import { detectLocalTexlive } from '../src/config.js';
import { exportProjectToZip, importProjectFromZip } from '../src/compile/zip.js';

function mkTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function waitForCondition(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number = 10_000,
  stepMs: number = 80
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

async function setupUserAndProject(edgeUrl: string) {
  const reg = await fetch(`${edgeUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'dev@texmesh.test', password: 'password123', alias: 'Dev' }),
  });
  const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

  const projRes = await fetch(`${edgeUrl}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Tesis Distribuida' }),
  });
  const { project } = (await projRes.json()) as { project: { id: string } };

  const ptRes = await fetch(`${edgeUrl}/api/projects/${project.id}/token`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const { token: projectToken } = (await ptRes.json()) as { token: string };

  return { token, user, project, projectToken };
}

class SimulatedYjsClient {
  public readonly manifestDoc = new Y.Doc();
  public readonly docs = new Map<string, Y.Doc>();
  private ws: WebSocket | null = null;
  private readonly projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
    this.manifestDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote' || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(
        encodeWireFrame({
          channel: WireChannel.MANIFEST_SYNC,
          subType: SyncSubType.UPDATE,
          scope: this.projectId,
          payload: update,
        })
      );
    });
  }

  public async connect(nodeHttpUrl: string, token: string): Promise<void> {
    this.disconnect();
    const wsUrl =
      nodeHttpUrl.replace(/^http:/i, 'ws:') +
      `/ws/project/${encodeURIComponent(this.projectId)}?token=${encodeURIComponent(token)}`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.once('open', () => {
        ws.send(
          encodeWireFrame({
            channel: WireChannel.MANIFEST_SYNC,
            subType: SyncSubType.SYNC_STEP_1,
            scope: this.projectId,
            payload: Y.encodeStateVector(this.manifestDoc),
          })
        );
        for (const [docId, doc] of this.docs.entries()) {
          ws.send(
            encodeWireFrame({
              channel: WireChannel.DOC_SYNC,
              subType: SyncSubType.SYNC_STEP_1,
              scope: `${this.projectId}/${docId}`,
              payload: Y.encodeStateVector(doc),
            })
          );
        }
        resolve();
      });
      ws.once('error', reject);
      ws.on('message', (raw: Buffer) => {
        const frame = decodeWireFrame(new Uint8Array(raw));
        if (frame.channel === WireChannel.MANIFEST_SYNC) {
          if (frame.subType === SyncSubType.SYNC_STEP_1) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.MANIFEST_SYNC,
                subType: SyncSubType.SYNC_STEP_2,
                scope: this.projectId,
                payload: Y.encodeStateAsUpdate(this.manifestDoc, frame.payload),
              })
            );
          } else if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
            Y.applyUpdate(this.manifestDoc, frame.payload, 'remote');
          }
        } else if (frame.channel === WireChannel.DOC_SYNC) {
          const docId = frame.scope.split('/').slice(1).join('/');
          const doc = this.openDoc(docId);
          if (frame.subType === SyncSubType.SYNC_STEP_1) {
            ws.send(
              encodeWireFrame({
                channel: WireChannel.DOC_SYNC,
                subType: SyncSubType.SYNC_STEP_2,
                scope: `${this.projectId}/${docId}`,
                payload: Y.encodeStateAsUpdate(doc, frame.payload),
              })
            );
          } else if (frame.subType === SyncSubType.SYNC_STEP_2 || frame.subType === SyncSubType.UPDATE) {
            Y.applyUpdate(doc, frame.payload, 'remote');
          }
        }
      });
    });
  }

  public openDoc(docId: string): Y.Doc {
    let doc = this.docs.get(docId);
    if (!doc) {
      doc = new Y.Doc();
      doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin === 'remote' || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(
          encodeWireFrame({
            channel: WireChannel.DOC_SYNC,
            subType: SyncSubType.UPDATE,
            scope: `${this.projectId}/${docId}`,
            payload: update,
          })
        );
      });
      this.docs.set(docId, doc);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        encodeWireFrame({
          channel: WireChannel.DOC_SYNC,
          subType: SyncSubType.SYNC_STEP_1,
          scope: `${this.projectId}/${docId}`,
          payload: Y.encodeStateVector(doc),
        })
      );
    }
    return doc;
  }

  public disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}

describe('@texmesh/node integration, sandbox, failover & delegation', () => {
  const tempDirs: string[] = [];
  const servers: TexMeshNodeServer[] = [];
  let edge: LocalEdgeServerHandle | null = null;

  afterEach(async () => {
    for (const s of servers.splice(0)) {
      await s.stop({ gracefulStepDown: false }).catch(() => {});
    }
    if (edge) {
      await edge.close();
      edge = null;
    }
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('compiles real LaTeX inside sandbox, supports SyncTeX, blocks shell-escape/infinite loops, and handles snapshots + ZIP', async () => {
    const caps = detectLocalTexlive();
    expect(caps.hasPdflatex).toBe(true);

    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 10_000 });
    const { token, project, projectToken } = await setupUserAndProject(edge.url);

    const dir = mkTempDir('texmesh-compile-');
    tempDirs.push(dir);
    const node = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dir,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'node-compile-test',
      canLead: true,
      shareCompiler: true,
      sandboxDriver: caps.hasBwrap ? 'bwrap' : 'local',
      allowLocalFallbackForTests: !caps.hasBwrap && !caps.hasDocker,
      compileTimeoutMs: 15_000,
      flushIntervalMs: 150,
    });
    servers.push(node);
    const { url } = await node.start();

    // Seed proyecto y compilar
    const seedRes = await fetch(`${url}/api/projects/${project.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Prueba Real TeXMesh' }),
    });
    expect(seedRes.status).toBe(200);

    const compileRes = await fetch(`${url}/api/projects/${project.id}/compile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mainFile: 'main.tex', compiler: 'pdflatex' }),
    });
    expect(compileRes.status).toBe(200);
    const compiled = (await compileRes.json()) as CompileResult;
    expect(compiled.status).toBe('success');
    expect(compiled.pdfBlobHash).toMatch(/^[a-f0-9]{64}$/);
    expect(compiled.synctexBlobHash).toMatch(/^[a-f0-9]{64}$/);

    // Descargar PDF por HTTP binario y verificar cabecera %PDF-
    const pdfRes = await fetch(`${url}/api/blobs/${compiled.pdfBlobHash}`, {
      headers: { Authorization: `Bearer ${projectToken}` },
    });
    expect(pdfRes.status).toBe(200);
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.subarray(0, 5))).toBe('%PDF-');

    // SyncTeX bidireccional (si synctex CLI está disponible)
    if (caps.hasSynctex) {
      const fwdRes = await fetch(`${url}/api/projects/${project.id}/synctex/forward`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: 'main.tex', line: 15, column: 1 }),
      });
      const { boxes } = (await fwdRes.json()) as { boxes: Array<{ page: number; h: number; v: number }> };
      expect(boxes.length).toBeGreaterThan(0);

      const box = boxes[0]!;
      const invRes = await fetch(`${url}/api/projects/${project.id}/synctex/inverse`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: box.page, x: box.h, y: box.v }),
      });
      const { locations } = (await invRes.json()) as { locations: Array<{ file: string; line: number }> };
      expect(locations.length).toBeGreaterThan(0);
      expect(locations[0]?.file).toContain('main.tex');
    }

    // Seguridad 1: \write18 no debe poder crear archivos en el workspace
    const pwnOut = await node.runner.compile({
      projectId: 'sec-write18',
      mainFile: 'main.tex',
      compiler: 'pdflatex',
      docs: {
        'main.tex':
          '\\documentclass{article}\\begin{document}\\immediate\\write18{touch PWNED_FILE}Hola\\end{document}\n',
      },
      blobs: {},
      isSharedJob: caps.hasBwrap,
    });
    expect(fs.existsSync(path.join(node.runner.getProjectWorkDir('sec-write18'), 'PWNED_FILE'))).toBe(
      false
    );
    expect(pwnOut.status).toBe('success');

    // Seguridad 2: Error LaTeX parseado correctamente con LatexLogParser + purga de .aux
    const errOut = await node.runner.compile({
      projectId: 'sec-syntax-err',
      mainFile: 'main.tex',
      compiler: 'pdflatex',
      docs: {
        'main.tex': '\\documentclass{article}\\begin{document}\\undefinedtexmeshcmd{x}\\end{document}\n',
      },
      blobs: {},
      isSharedJob: false,
    });
    expect(errOut.status).toBe('error');
    const parsedErr = new LatexLogParser(errOut.logText).parse();
    expect(parsedErr.errors.length).toBeGreaterThanOrEqual(1);

    // Seguridad 3: Si bwrap está activo (host real), \input{/etc/passwd} queda invisible en el mount namespace
    if (caps.hasBwrap) {
      const passwdOut = await node.runner.compile({
        projectId: 'sec-passwd',
        mainFile: 'main.tex',
        compiler: 'pdflatex',
        docs: {
          'main.tex': '\\documentclass{article}\\begin{document}\\input{/etc/passwd}\\end{document}\n',
        },
        blobs: {},
        isSharedJob: true,
      });
      expect(passwdOut.status).toBe('error');
    } else if (!caps.hasDocker) {
      // Sin bwrap ni docker, un runner en modo producción DEBE rechazar trabajos compartidos
      const strictRunner = new (node.runner.constructor as typeof import('../src/compile/runner.js').LatexCompileRunner)({
        workRoot: node.runner.workRoot,
        cas: node.cas,
        sandboxDriver: 'bwrap',
        dockerTexliveImage: 'texlive/texlive:latest',
        timeoutMs: 5000,
      });
      await expect(
        strictRunner.compile({
          projectId: 'sec-reject-shared',
          mainFile: 'main.tex',
          compiler: 'pdflatex',
          docs: { 'main.tex': '\\documentclass{article}\\begin{document}Hi\\end{document}\n' },
          blobs: {},
          isSharedJob: true,
        })
      ).rejects.toThrow(/Compilación compartida rechazada/);
    }

    // Seguridad 4: path traversal bloqueado
    await expect(
      node.runner.compile({
        projectId: 'sec-traversal',
        mainFile: '../escape.tex',
        compiler: 'pdflatex',
        docs: { '../escape.tex': 'x' },
        blobs: {},
        isSharedJob: false,
      })
    ).rejects.toThrow(/Path traversal/);

    // Seguridad 5: bucle infinito \loop\iftrue\repeat abortado por watchdog
    const fastTimeoutRunner = new (node.runner.constructor as typeof import('../src/compile/runner.js').LatexCompileRunner)({
      workRoot: node.runner.workRoot,
      cas: node.cas,
      sandboxDriver: caps.hasBwrap ? 'bwrap' : 'local',
      dockerTexliveImage: 'texlive/texlive:latest',
      timeoutMs: 1500,
      allowLocalFallbackForTests: true,
    });
    const loopOut = await fastTimeoutRunner.compile({
      projectId: 'sec-loop',
      mainFile: 'main.tex',
      compiler: 'pdflatex',
      docs: {
        'main.tex': '\\documentclass{article}\\begin{document}\\loop\\iftrue\\repeat\\end{document}\n',
      },
      blobs: {},
      isSharedJob: caps.hasBwrap,
    });
    expect(loopOut.status).toBe('error');
    expect(loopOut.logText).toContain('Watchdog');

    // Snapshots + ZIP roundtrip
    const snapRes = await fetch(`${url}/api/projects/${project.id}/snapshots`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'v1 estable' }),
    });
    expect(snapRes.status).toBe(201);

    const { docs, blobs } = node.hub.exportProjectFiles(project.id);
    const zipBytes = exportProjectToZip(docs, blobs, node.cas);
    const reimported = await importProjectFromZip(zipBytes, node.cas);
    expect(reimported.docs['main.tex']).toContain('Prueba Real TeXMesh');
  }, 45_000);

  it('delegates LaTeX compilation from Leader without TeXLive to a Replica Worker with TeXLive', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 10_000 });
    const { token, project, projectToken } = await setupUserAndProject(edge.url);

    const dirLeader = mkTempDir('texmesh-del-leader-');
    const dirWorker = mkTempDir('texmesh-del-worker-');
    tempDirs.push(dirLeader, dirWorker);

    // Nodo A: Líder SIN TeXLive
    const leaderNode = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirLeader,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'leader-no-tex',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 400,
      leaderLeaseTtlMs: 5000,
    });
    servers.push(leaderNode);
    const { url: leaderUrl } = await leaderNode.start();
    expect(leaderNode.roleManager.getRole()).toBe('LEADER');

    // Nodo B: Réplica + Compile Worker CON TeXLive + bwrap sandbox
    const caps = detectLocalTexlive();
    const workerNode = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirWorker,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'worker-with-tex',
      canLead: true,
      shareCompiler: true,
      sandboxDriver: caps.hasBwrap ? 'bwrap' : 'docker',
      allowLocalFallbackForTests: !caps.hasBwrap && !caps.hasDocker,
      forceHasTexlive: true,
      heartbeatIntervalMs: 400,
      leaderLeaseTtlMs: 5000,
    });
    servers.push(workerNode);
    await workerNode.start();

    await waitForCondition(() => leaderNode.broker.getConnectedWorkerIds().includes('worker-with-tex'));

    await fetch(`${leaderUrl}/api/projects/${project.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Compilación Delegada' }),
    });

    const res = await fetch(`${leaderUrl}/api/projects/${project.id}/compile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mainFile: 'main.tex', compiler: 'pdflatex' }),
    });
    const result = (await res.json()) as CompileResult;
    expect(result.status).toBe('success');
    expect(result.delegated).toBe(true);
    expect(result.executedOnNodeId).toBe('worker-with-tex');
    expect(result.pdfBlobHash).toMatch(/^[a-f0-9]{64}$/);
    // El PDF debe haberse subido al CAS del Líder para que los navegadores lo descarguen
    expect(leaderNode.cas.has(result.pdfBlobHash!)).toBe(true);
  }, 45_000);

  it('survives abrupt Leader crash: Replica B promotes to Leader, clients reconnect with 0 data loss, and offline edits converge', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 1200 });
    const { token, project, projectToken } = await setupUserAndProject(edge.url);

    const dirA = mkTempDir('texmesh-failover-a-');
    const dirB = mkTempDir('texmesh-failover-b-');
    tempDirs.push(dirA, dirB);

    const nodeA = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirA,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'node-a',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 350,
      leaderLeaseTtlMs: 1200,
      flushIntervalMs: 100,
    });
    servers.push(nodeA);
    const { url: urlA } = await nodeA.start();
    expect(nodeA.roleManager.getRole()).toBe('LEADER');

    // Seed en Nodo A
    await fetch(`${urlA}/api/projects/${project.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Paper Failover' }),
    });

    // Arrancar Nodo B como Réplica
    const nodeB = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirB,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'node-b',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 350,
      leaderLeaseTtlMs: 1200,
      flushIntervalMs: 100,
    });
    servers.push(nodeB);
    const { url: urlB } = await nodeB.start();

    await waitForCondition(() => nodeB.replicaClient.isConnected());

    // Dos clientes Yjs se conectan al Líder A y editan concurrentemente
    const client1 = new SimulatedYjsClient(project.id);
    const client2 = new SimulatedYjsClient(project.id);
    await client1.connect(urlA, projectToken);
    await client2.connect(urlA, projectToken);

    await waitForCondition(() => client1.manifestDoc.getMap('files').size >= 2);
    const entries = Array.from(client1.manifestDoc.getMap<ProjectManifestEntry>('files').values());
    const mainEntry = entries.find((e) => e.path === 'main.tex')!;
    const doc1 = client1.openDoc(mainEntry.docId!);
    const doc2 = client2.openDoc(mainEntry.docId!);

    await waitForCondition(() => doc1.getText('source').toString().includes('Paper Failover'));
    await waitForCondition(() => doc2.getText('source').toString().includes('Paper Failover'));

    doc1.getText('source').insert(doc1.getText('source').length, '\n% Editado por Cliente 1 en A\n');
    doc2.getText('source').insert(doc2.getText('source').length, '\n% Editado por Cliente 2 en A\n');

    // Esperar a que la réplica B reciba los cambios en vivo antes de matar A
    await waitForCondition(() => {
      const exported = nodeB.hub.exportProjectFiles(project.id);
      const txt = exported.docs['main.tex'] ?? '';
      return txt.includes('Editado por Cliente 1 en A') && txt.includes('Editado por Cliente 2 en A');
    });

    // SIMULAR CAÍDA ABRUPTA DE NODO A (sin step-down ordenado!)
    await nodeA.stop({ gracefulStepDown: false });
    servers.splice(servers.indexOf(nodeA), 1);

    // Esperar promoción automática de Nodo B al expirar lease (~1.2 s)
    await waitForCondition(() => nodeB.roleManager.getRole() === 'LEADER', 6000);

    // Verificar que /api/leader apunta a node-b
    const leaderRes = await fetch(`${edge.url}/api/leader`);
    const leaderInfo = (await leaderRes.json()) as { leaderNodeId: string; leaderUrl: string; term: number };
    expect(leaderInfo.leaderNodeId).toBe('node-b');
    expect(leaderInfo.leaderUrl).toBe(urlB);
    expect(leaderInfo.term).toBeGreaterThanOrEqual(2);

    // Cliente 1 edita OFFLINE antes de reconectar al nuevo Líder B
    client1.disconnect();
    doc1.getText('source').insert(doc1.getText('source').length, '% Editado OFFLINE por Cliente 1\n');

    // Ambos clientes reconectan al nuevo Líder B
    await client1.connect(leaderInfo.leaderUrl, projectToken);
    await client2.connect(leaderInfo.leaderUrl, projectToken);

    // Verificar convergencia total sin pérdida de datos
    await waitForCondition(() => {
      const t2 = doc2.getText('source').toString();
      return (
        t2.includes('Editado por Cliente 1 en A') &&
        t2.includes('Editado por Cliente 2 en A') &&
        t2.includes('Editado OFFLINE por Cliente 1')
      );
    });

    client1.disconnect();
    client2.disconnect();
  }, 30_000);

  it('reconciles binary blobs created offline between Replica and Leader via SHA-256 CAS', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 10_000 });
    const { token, project, projectToken } = await setupUserAndProject(edge.url);

    const dirL = mkTempDir('texmesh-blob-l-');
    const dirR = mkTempDir('texmesh-blob-r-');
    tempDirs.push(dirL, dirR);

    const leader = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirL,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'blob-leader',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 400,
    });
    servers.push(leader);
    const { url: leaderUrl } = await leader.start();

    // Crear un blob en el Líder (simulando imagen subida por usuario web)
    const imgBytes = new TextEncoder().encode('FAKE-PNG-PAYLOAD-FROM-LEADER-12345');
    const upRes = await fetch(`${leaderUrl}/api/blobs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(imgBytes),
    });
    const { hash: leaderBlobHash } = (await upRes.json()) as { hash: string };
    const leaderRoom = leader.hub.getOrLoadRoom(project.id);
    leaderRoom.manifest.doc.getMap<ProjectManifestEntry>('files').set('blob_l1', {
      fileId: 'blob_l1',
      path: 'assets/leader.png',
      kind: 'blob',
      blobHash: leaderBlobHash,
      updatedAt: Date.now(),
    });
    leader.hub.flushDirty();

    // Crear otro blob OFFLINE en la Réplica antes de que se conecte al Líder
    const replica = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirR,
      edgeUrl: edge.url,
      authToken: token,
      nodeId: 'blob-replica',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 400,
    });
    servers.push(replica);
    const offlineBytes = new TextEncoder().encode('FAKE-PNG-CREATED-OFFLINE-IN-REPLICA-999');
    const offlineBlobHash = await replica.cas.put(offlineBytes);
    replica.hub.getOrLoadRoom(project.id).manifest.doc.getMap<ProjectManifestEntry>('files').set('blob_r1', {
      fileId: 'blob_r1',
      path: 'assets/offline.png',
      kind: 'blob',
      blobHash: offlineBlobHash,
      updatedAt: Date.now(),
    });
    replica.hub.flushDirty();

    // Arrancar la Réplica: debe descargar leaderBlobHash Y subir offlineBlobHash al Líder
    await replica.start();
    await waitForCondition(() => replica.cas.has(leaderBlobHash) && leader.cas.has(offlineBlobHash), 8000);
    expect(replica.cas.has(leaderBlobHash)).toBe(true);
    expect(leader.cas.has(offlineBlobHash)).toBe(true);
  }, 20_000);
});
