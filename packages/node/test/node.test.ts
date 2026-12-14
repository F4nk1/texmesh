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

  it('enforces strict per-project RBAC, blocks blob XSS, compiles subdirectory mainFile, runs pure-TS SyncTeX on lite Leader, and replicates new projects + snapshots + compile results live', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 1400 });
    const { token: ownerToken, project, projectToken } = await setupUserAndProject(edge.url);

    // Registrar un segundo usuario NO miembro del proyecto (SEC-01)
    const invRes = await fetch(`${edge.url}/api/admin/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxUses: 2 }),
    });
    const { invite } = (await invRes.json()) as { invite: { code: string } };
    const reg2 = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'outsider@texmesh.test',
        password: 'password123',
        alias: 'Outsider',
        inviteCode: invite.code,
      }),
    });
    const { token: outsiderToken } = (await reg2.json()) as { token: string };

    const dirL = mkTempDir('texmesh-sec-l-');
    const dirR = mkTempDir('texmesh-sec-r-');
    tempDirs.push(dirL, dirR);

    // Nodo A: Líder lite SIN TeXLive
    const leader = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirL,
      edgeUrl: edge.url,
      authToken: ownerToken,
      nodeId: 'lite-leader',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      heartbeatIntervalMs: 350,
      leaderLeaseTtlMs: 1400,
    });
    servers.push(leader);
    const { url: leaderUrl } = await leader.start();

    // Nodo B: Réplica + Worker CON TeXLive ya conectada ANTES de crear proyecto nuevo (LOG-02)
    const caps = detectLocalTexlive();
    const replica = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirR,
      edgeUrl: edge.url,
      authToken: ownerToken,
      nodeId: 'worker-replica',
      canLead: true,
      shareCompiler: true,
      sandboxDriver: caps.hasBwrap ? 'bwrap' : 'local',
      allowLocalFallbackForTests: !caps.hasBwrap && !caps.hasDocker,
      forceHasTexlive: true,
      heartbeatIntervalMs: 350,
      leaderLeaseTtlMs: 1400,
    });
    servers.push(replica);
    await replica.start();

    await waitForCondition(
      () =>
        replica.replicaClient.isConnected() &&
        leader.broker.getConnectedWorkerIds().includes('worker-replica')
    );

    // SEC-01: Outsider NO debe poder leer ni modificar el proyecto en el nodo
    const forbiddenRead = await fetch(`${leaderUrl}/api/projects/${project.id}/files`, {
      headers: { Authorization: `Bearer ${outsiderToken}` },
    });
    expect(forbiddenRead.status).toBe(403);

    // SEC-06: Subir payload HTML y pedir ?mime=text/html -> debe forzarse attachment + nosniff
    const xssPayload = new TextEncoder().encode('<script>alert(1)</script>');
    const upXss = await fetch(`${leaderUrl}/api/blobs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}` },
      body: Buffer.from(xssPayload),
    });
    const { hash: xssHash } = (await upXss.json()) as { hash: string };
    const getXss = await fetch(`${leaderUrl}/api/blobs/${xssHash}?mime=text/html`, {
      headers: { Authorization: `Bearer ${projectToken}` },
    });
    expect(getXss.headers.get('content-type')).toBe('application/octet-stream');
    expect(getXss.headers.get('x-content-type-options')).toBe('nosniff');
    expect(getXss.headers.get('content-disposition')).toContain('attachment');

    // FUN-05 + LOG-02: Seed proyecto con mainFile en subcarpeta `src/main.tex` mientras la Réplica ya estaba conectada
    const seedSub = await fetch(`${leaderUrl}/api/projects/${project.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Subfolder Project',
        mainFile: 'src/main.tex',
        docs: {
          'src/main.tex':
            '\\documentclass{article}\n\\begin{document}\n\\section{Subfolder}\nHello from src/main.tex!\n\\end{document}\n',
          'src/notes.tex': '% extra notes\n',
        },
      }),
    });
    expect(seedSub.status).toBe(200);

    // Compilar `src/main.tex` (delegado al worker-replica) y verificar outputFiles (.log, .aux)
    const compRes = await fetch(`${leaderUrl}/api/projects/${project.id}/compile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mainFile: 'src/main.tex', compiler: 'pdflatex' }),
    });
    const compOut = (await compRes.json()) as CompileResult;
    expect(compOut.status).toBe('success');
    expect(compOut.outputFiles?.some((f) => f.name === 'output.log')).toBe(true);

    // FUN-07: SyncTeX en Líder lite SIN synctex binario (usando parser pure-TS sobre .synctex.gz!)
    const pureBoxes = (await import('../src/compile/runner.js')).querySynctexGzPure(
      leader.cas.get(compOut.synctexBlobHash!)!,
      { mode: 'forward', file: 'src/main.tex', line: 4 }
    ).boxes;
    expect(pureBoxes.length).toBeGreaterThan(0);

    // Crear snapshot y luego modificar `src/notes.tex` para probar restore-file individual
    const snapRes = await fetch(`${leaderUrl}/api/projects/${project.id}/snapshots`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Subfolder v1' }),
    });
    const { snapshot } = (await snapRes.json()) as { snapshot: { id: string } };

    // LOG-02 + LOG-04: Verificar que la Réplica recibió en vivo el proyecto nuevo, el snapshot y el compile_result
    await waitForCondition(() => {
      const repFiles = replica.hub.exportProjectFiles(project.id);
      const repSnaps = replica.store.listSnapshots(project.id);
      const repCompile = replica.store.getLatestCompileResult(project.id);
      return (
        Boolean(repFiles.docs['src/main.tex']) &&
        repSnaps.some((s) => s.id === snapshot.id) &&
        repCompile?.pdfBlobHash === compOut.pdfBlobHash &&
        replica.cas.has(compOut.pdfBlobHash!)
      );
    }, 8000);

    // Single-file restore desde snapshot
    const notesEntry = leader.hub
      .listManifestEntries(project.id)
      .find((e) => e.path === 'src/notes.tex')!;
    const notesDoc = leader.hub.getOrLoadDoc(project.id, notesEntry.docId!);
    notesDoc.getText('source').insert(0, 'MODIFIED ');
    expect(leader.hub.exportProjectFiles(project.id).docs['src/notes.tex']).toContain('MODIFIED');

    const restoreOne = await fetch(
      `${leaderUrl}/api/projects/${project.id}/snapshots/${snapshot.id}/restore-file`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${projectToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'src/notes.tex' }),
      }
    );
    expect(restoreOne.status).toBe(200);
    expect(leader.hub.exportProjectFiles(project.id).docs['src/notes.tex']).toBe('% extra notes\n');
  }, 45_000);

  it('hardens security & ops: blocks duplicate IDOR, enforces blob RBAC, runs CAS GC, prunes compile history, exposes heartbeat errors, and syncs offline projects to Edge', async () => {
    edge = await startLocalEdgeServer({ defaultLeaseTtlMs: 10_000 });
    const { token: ownerToken, project: projA, projectToken: projAToken } = await setupUserAndProject(edge.url);

    // Crear segundo usuario (viewer / outsider) con su propio proyecto B
    const inv = await fetch(`${edge.url}/api/admin/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxUses: 2 }),
    });
    const { invite } = (await inv.json()) as { invite: { code: string } };
    const regB = await fetch(`${edge.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'viewer@texmesh.test',
        password: 'password123',
        alias: 'Viewer',
        inviteCode: invite.code,
      }),
    });
    const { token: viewerSessionToken } = (await regB.json()) as { token: string };

    // Invitar al segundo usuario como VIEWER de projA
    const pinv = await fetch(`${edge.url}/api/projects/${projA.id}/invites`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'VIEWER' }),
    });
    const { invite: projInvite } = (await pinv.json()) as { invite: { code: string } };
    await fetch(`${edge.url}/api/projects/invites/${projInvite.code}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewerSessionToken}` },
    });
    const viewerPtRes = await fetch(`${edge.url}/api/projects/${projA.id}/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewerSessionToken}` },
    });
    const { token: viewerProjectToken } = (await viewerPtRes.json()) as { token: string };

    // Crear un proyecto B solo del Owner (el viewer NO tiene acceso)
    const projBRes = await fetch(`${edge.url}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Proyecto Secreto B' }),
    });
    const { project: projB } = (await projBRes.json()) as { project: { id: string } };
    const projBTokenRes = await fetch(`${edge.url}/api/projects/${projB.id}/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const { token: projBToken } = (await projBTokenRes.json()) as { token: string };

    const dir = mkTempDir('texmesh-hardening-');
    tempDirs.push(dir);
    const node = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dir,
      edgeUrl: edge.url,
      authToken: ownerToken,
      nodeId: 'node-hardening',
      canLead: true,
      shareCompiler: false,
      forceHasTexlive: false,
      blobGcIntervalMs: 0,
      compileRetentionCount: 5,
    });
    servers.push(node);
    const { url } = await node.start();

    await fetch(`${url}/api/projects/${projA.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Proyecto A' }),
    });
    await fetch(`${url}/api/projects/${projB.id}/seed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projBToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Proyecto Secreto B' }),
    });

    // 1. Bug #1 (IDOR): Viewer intenta sobrescribir projB omitiendo targetProjectToken -> 403
    const idorRes = await fetch(`${url}/api/projects/${projA.id}/duplicate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewerProjectToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetProjectId: projB.id }),
    });
    expect(idorRes.status).toBe(403);

    // 2. Bug #2 (Blob RBAC): Viewer NO puede subir blobs (403)
    const viewerUpload = await fetch(`${url}/api/blobs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewerProjectToken}` },
      body: Buffer.from('viewer-dos-attempt'),
    });
    expect(viewerUpload.status).toBe(403);

    // Owner sube blob al proyecto secreto B -> viewer (solo en projA) NO puede leerlo (403)
    const secretUpload = await fetch(`${url}/api/blobs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${projBToken}` },
      body: Buffer.from('SECRET-PROJECT-B-BLOB'),
    });
    expect(secretUpload.status).toBe(201);
    const { hash: secretHash } = (await secretUpload.json()) as { hash: string };

    const crossProjectRead = await fetch(`${url}/api/blobs/${secretHash}`, {
      headers: { Authorization: `Bearer ${viewerProjectToken}` },
    });
    expect(crossProjectRead.status).toBe(403);

    const legitRead = await fetch(`${url}/api/blobs/${secretHash}`, {
      headers: { Authorization: `Bearer ${projBToken}` },
    });
    expect(legitRead.status).toBe(200);

    // 3. Bug #9 (CAS GC + Compile Retention):
    // Guardar 8 resultados de compilación -> SQLite debe retener solo los 5 más recientes
    const keptPdfHash = await node.cas.put(new TextEncoder().encode('%PDF-kept'));
    const orphanHash = await node.cas.put(new TextEncoder().encode('ORPHAN-UNREFERENCED-BLOB'));
    for (let i = 1; i <= 8; i++) {
      node.store.saveCompileResult(
        {
          jobId: `job_${i}`,
          projectId: projA.id,
          status: 'success',
          compiler: 'pdflatex',
          mainFile: 'main.tex',
          executedOnNodeId: 'node-hardening',
          delegated: false,
          pdfBlobHash: i === 8 ? keptPdfHash : undefined,
          logText: `log ${i}`,
          logTruncated: false,
          durationMs: 100,
          createdAt: 1000 + i * 10,
        },
        5
      );
    }
    expect(node.store.listCompileResultCount(projA.id)).toBe(5);

    const gcRes = node.runBlobGc(0);
    expect(gcRes.deleted).toBeGreaterThanOrEqual(1);
    expect(node.cas.has(orphanHash)).toBe(false);
    expect(node.cas.has(keptPdfHash)).toBe(true);

    // 4. Bug #8 (Offline project sync-to-edge):
    const localCreate = await fetch(`${url}/api/local/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Borrador Offline' }),
    });
    expect(localCreate.status).toBe(201);
    const { project: localProj } = (await localCreate.json()) as { project: { id: string } };
    expect(localProj.id).toMatch(/^proj_local_/);

    const syncRes = await fetch(
      `${url}/api/local/projects/${encodeURIComponent(localProj.id)}/sync-to-edge`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      }
    );
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as { synced: boolean; project: { id: string } };
    expect(syncBody.synced).toBe(true);
    expect(syncBody.project.id).toBe(localProj.id);

    // 5. Bug #6 (Heartbeat error observable en /health y /api/node/status):
    const dirNoAuth = mkTempDir('texmesh-noauth-');
    tempDirs.push(dirNoAuth);
    const offlineNode = new TexMeshNodeServer({
      port: 0,
      host: '127.0.0.1',
      publicUrl: 'http://127.0.0.1:0',
      dataDir: dirNoAuth,
      edgeUrl: edge.url,
      authToken: '',
      nodeId: 'node-no-auth',
      forceHasTexlive: false,
      blobGcIntervalMs: 0,
    });
    servers.push(offlineNode);
    const { url: offlineUrl } = await offlineNode.start();

    const statusRes = await fetch(`${offlineUrl}/api/node/status`);
    const statusJson = (await statusRes.json()) as { role: string; lastHeartbeatError: string | null };
    expect(statusJson.role).toBe('OFFLINE');
    expect(statusJson.lastHeartbeatError).toContain('NODE_AUTH_TOKEN');
  });
});
