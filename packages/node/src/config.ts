import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomHex } from '@texmesh/protocol';

export type SandboxDriver = 'bwrap' | 'docker' | 'local';

export interface NodeConfig {
  port: number;
  host: string;
  dataDir: string;
  edgeUrl: string;
  publicUrl: string;
  nodeId: string;
  authToken: string;
  canLead: boolean;
  shareCompiler: boolean;
  sandboxDriver: SandboxDriver;
  dockerTexliveImage: string;
  maxConcurrentCompiles: number;
  compileTimeoutMs: number;
  heartbeatIntervalMs: number;
  leaderLeaseTtlMs: number;
  flushIntervalMs: number;
  /** Permite forzar si este nodo reporta TeXLive disponible (útil en tests de delegación) */
  forceHasTexlive?: boolean;
  /** Solo para tests en entornos sin namespaces anidados */
  allowLocalFallbackForTests?: boolean;
  /** Directorio opcional de build estático de packages/web para servir en localhost */
  webDistDir?: string;
}

export function commandExists(cmd: string): boolean {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function probeBwrapUsable(): boolean {
  if (!commandExists('bwrap')) return false;
  try {
    execFileSync(
      'bwrap',
      ['--ro-bind', '/usr', '/usr', '--unshare-net', '--unshare-pid', '--die-with-parent', '/usr/bin/true'],
      { stdio: 'ignore', timeout: 2000 }
    );
    return true;
  } catch {
    return false;
  }
}

export function probeDockerUsable(): boolean {
  if (!commandExists('docker')) return false;
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

export function detectLocalTexlive(): {
  hasPdflatex: boolean;
  hasXelatex: boolean;
  hasLualatex: boolean;
  hasLatexmk: boolean;
  hasBibtex: boolean;
  hasBiber: boolean;
  hasSynctex: boolean;
  hasBwrap: boolean;
  hasDocker: boolean;
} {
  return {
    hasPdflatex: commandExists('pdflatex'),
    hasXelatex: commandExists('xelatex'),
    hasLualatex: commandExists('lualatex'),
    hasLatexmk: commandExists('latexmk'),
    hasBibtex: commandExists('bibtex'),
    hasBiber: commandExists('biber'),
    hasSynctex: commandExists('synctex'),
    hasBwrap: probeBwrapUsable(),
    hasDocker: probeDockerUsable(),
  };
}

export function ensurePersistentNodeId(dataDir: string, explicitId?: string): string {
  if (explicitId && explicitId.trim()) return explicitId.trim();
  fs.mkdirSync(dataDir, { recursive: true });
  const idFile = path.join(dataDir, 'node-id.txt');
  if (fs.existsSync(idFile)) {
    const existing = fs.readFileSync(idFile, 'utf8').trim();
    if (existing) return existing;
  }
  const generated = `node_${randomHex(6)}`;
  fs.writeFileSync(idFile, generated + '\n', 'utf8');
  return generated;
}

export function loadNodeConfigFromEnv(overrides: Partial<NodeConfig> = {}): NodeConfig {
  const port = overrides.port ?? Number(process.env.PORT ?? 3000);
  const host = overrides.host ?? process.env.HOST ?? '0.0.0.0';
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './data');
  const nodeId = ensurePersistentNodeId(dataDir, overrides.nodeId ?? process.env.NODE_ID);
  const rawDriver = (overrides.sandboxDriver ?? process.env.SANDBOX_DRIVER ?? 'bwrap') as SandboxDriver;
  const sandboxDriver: SandboxDriver =
    rawDriver === 'docker' || rawDriver === 'local' ? rawDriver : 'bwrap';

  return {
    port,
    host,
    dataDir,
    edgeUrl: (overrides.edgeUrl ?? process.env.EDGE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, ''),
    publicUrl: (overrides.publicUrl ?? process.env.PUBLIC_URL ?? `http://127.0.0.1:${port}`).replace(/\/+$/, ''),
    nodeId,
    authToken: overrides.authToken ?? process.env.NODE_AUTH_TOKEN ?? '',
    canLead: overrides.canLead ?? process.env.CAN_LEAD !== 'false',
    shareCompiler: overrides.shareCompiler ?? process.env.SHARE_COMPILER === 'true',
    sandboxDriver,
    dockerTexliveImage: overrides.dockerTexliveImage ?? process.env.DOCKER_TEXLIVE_IMAGE ?? 'texlive/texlive:latest',
    maxConcurrentCompiles: overrides.maxConcurrentCompiles ?? Math.max(1, Number(process.env.MAX_CONCURRENT_COMPILES ?? 2)),
    compileTimeoutMs: overrides.compileTimeoutMs ?? Math.max(5000, Number(process.env.COMPILE_TIMEOUT_MS ?? 60_000)),
    heartbeatIntervalMs: overrides.heartbeatIntervalMs ?? Math.max(250, Number(process.env.HEARTBEAT_INTERVAL_MS ?? 20_000)),
    leaderLeaseTtlMs: overrides.leaderLeaseTtlMs ?? Math.max(1000, Number(process.env.LEADER_LEASE_TTL_MS ?? 60_000)),
    flushIntervalMs: overrides.flushIntervalMs ?? Math.max(100, Number(process.env.FLUSH_INTERVAL_MS ?? 1500)),
    forceHasTexlive: overrides.forceHasTexlive,
    allowLocalFallbackForTests: overrides.allowLocalFallbackForTests,
    webDistDir: overrides.webDistDir ?? process.env.WEB_DIST_DIR,
  };
}
