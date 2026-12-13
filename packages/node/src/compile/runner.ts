import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import {
  parseSynctexEditOutput,
  parseSynctexViewOutput,
} from '@texmesh/latex-core';
import {
  sha256Hex,
  type LatexCompiler,
  type SynctexForwardBox,
  type SynctexInverseLocation,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../blobs/cas.js';
import { detectLocalTexlive, type SandboxDriver } from '../config.js';

export const MAX_COMPILE_LOG_BYTES = 2 * 1024 * 1024; // 2 MiB

const AUX_EXTS = new Set([
  '.aux',
  '.bbl',
  '.blg',
  '.bcf',
  '.toc',
  '.lof',
  '.lot',
  '.out',
  '.fls',
  '.fdb_latexmk',
  '.nav',
  '.snm',
  '.run.xml',
]);

export class UnsafePathError extends Error {
  constructor(message: string) {
    super(`[TeXMesh Sandbox] ${message}`);
    this.name = 'UnsafePathError';
  }
}

export function resolveSafeProjectPath(workDir: string, relPath: string): string {
  if (!relPath || relPath.includes('\0') || path.isAbsolute(relPath)) {
    throw new UnsafePathError(`Ruta rechazada: '${relPath}'`);
  }
  const normalizedRoot = path.resolve(workDir);
  const resolved = path.resolve(normalizedRoot, relPath);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
    throw new UnsafePathError(`Path traversal bloqueado: '${relPath}'`);
  }
  return resolved;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new UnsafePathError(`Identificador inválido: '${raw}'`);
  }
  return cleaned.slice(0, 128);
}

export interface CompileRunnerOptions {
  workRoot: string;
  cas: CasBlobStore;
  sandboxDriver: SandboxDriver;
  dockerTexliveImage: string;
  timeoutMs: number;
  /** Solo para entornos CI/contenedores anidados sin namespaces; siempre false en producción */
  allowLocalFallbackForTests?: boolean;
}

export interface RunCompileInput {
  projectId: string;
  mainFile: string;
  compiler: LatexCompiler;
  docs: Record<string, string>;
  blobs: Record<string, string>;
  forceFull?: boolean;
  /** true cuando se compila código de otro compañero -> sandbox OBLIGATORIO */
  isSharedJob: boolean;
}

export interface RunCompileOutput {
  status: 'success' | 'error';
  pdfBlobHash?: string;
  synctexBlobHash?: string;
  logText: string;
  logTruncated: boolean;
  durationMs: number;
}

interface WorkMeta {
  fileHashes: Record<string, string>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

export class LatexCompileRunner {
  public readonly workRoot: string;
  private readonly cas: CasBlobStore;
  private readonly sandboxDriver: SandboxDriver;
  private readonly dockerTexliveImage: string;
  private readonly timeoutMs: number;
  private readonly allowLocalFallbackForTests: boolean;
  private readonly caps = detectLocalTexlive();

  constructor(options: CompileRunnerOptions) {
    this.workRoot = path.resolve(options.workRoot);
    this.cas = options.cas;
    this.sandboxDriver = options.sandboxDriver;
    this.dockerTexliveImage = options.dockerTexliveImage;
    this.timeoutMs = options.timeoutMs;
    this.allowLocalFallbackForTests = options.allowLocalFallbackForTests ?? false;
    fs.mkdirSync(this.workRoot, { recursive: true });
  }

  public getProjectWorkDir(projectId: string): string {
    const dir = path.join(this.workRoot, sanitizeId(projectId));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  public async compile(input: RunCompileInput): Promise<RunCompileOutput> {
    const startedAt = Date.now();
    const effectiveDriver = this.resolveEffectiveDriver(input.isSharedJob);
    const workDir = this.getProjectWorkDir(input.projectId);
    const metaPath = path.join(workDir, '.texmesh-meta.json');
    const meta = input.forceFull ? { fileHashes: {} } : this.loadMeta(metaPath);

    if (input.forceFull) {
      this.purgeAuxiliaryFiles(workDir);
    }

    // 1. Validar mainFile
    const safeMainRel = input.mainFile.replace(/\\/g, '/').replace(/^\.\//, '');
    resolveSafeProjectPath(workDir, safeMainRel);

    // 2. Materialización incremental: escribir solo archivos que cambiaron
    const activeRelPaths = new Set<string>();
    for (const [relPath, content] of Object.entries(input.docs)) {
      const cleanRel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      const abs = resolveSafeProjectPath(workDir, cleanRel);
      activeRelPaths.add(cleanRel);
      const hash = await sha256Hex(content);
      if (meta.fileHashes[cleanRel] !== hash || !fs.existsSync(abs)) {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content, 'utf8');
        meta.fileHashes[cleanRel] = hash;
      }
    }

    for (const [relPath, blobHash] of Object.entries(input.blobs)) {
      const cleanRel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      const abs = resolveSafeProjectPath(workDir, cleanRel);
      activeRelPaths.add(cleanRel);
      if (meta.fileHashes[cleanRel] !== blobHash || !fs.existsSync(abs)) {
        const bytes = this.cas.get(blobHash);
        if (!bytes) {
          return {
            status: 'error',
            logText: `[TeXMesh Compile] Blob faltante en CAS para '${cleanRel}' (${blobHash})`,
            logTruncated: false,
            durationMs: Date.now() - startedAt,
          };
        }
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, bytes);
        meta.fileHashes[cleanRel] = blobHash;
      }
    }

    // Eliminar fuentes que ya no existen en el proyecto
    for (const oldRel of Object.keys(meta.fileHashes)) {
      if (!activeRelPaths.has(oldRel)) {
        try {
          const abs = resolveSafeProjectPath(workDir, oldRel);
          if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
        } catch {}
        delete meta.fileHashes[oldRel];
      }
    }

    // 3. Ejecutar compilación (latexmk si existe, o pipeline multi-pasada nativo)
    const baseName = safeMainRel.replace(/\.tex$/i, '');
    const pdfPath = resolveSafeProjectPath(workDir, `${baseName}.pdf`);
    const synctexPath = resolveSafeProjectPath(workDir, `${baseName}.synctex.gz`);
    const texLogPath = resolveSafeProjectPath(workDir, `${baseName}.log`);

    const compiler: LatexCompiler =
      input.compiler === 'xelatex' || input.compiler === 'lualatex' ? input.compiler : 'pdflatex';

    const logChunks: Uint8Array[] = [];
    let logBytes = 0;
    let logTruncated = false;

    const appendLog = (chunk: Uint8Array) => {
      if (logTruncated) return;
      const rem = MAX_COMPILE_LOG_BYTES - logBytes;
      if (chunk.byteLength <= rem) {
        logChunks.push(chunk);
        logBytes += chunk.byteLength;
      } else {
        if (rem > 0) {
          logChunks.push(chunk.subarray(0, rem));
          logBytes += rem;
        }
        logTruncated = true;
      }
    };

    const runResult = this.caps.hasLatexmk
      ? await this.runWithLatexmk(workDir, safeMainRel, compiler, effectiveDriver, appendLog)
      : await this.runMultiPassNative(workDir, safeMainRel, baseName, compiler, effectiveDriver, appendLog);

    // Preferir el .log generado por TeX (formato estándar para LatexLogParser) si existe
    let finalLogText = '';
    if (fs.existsSync(texLogPath)) {
      const rawLog = fs.readFileSync(texLogPath);
      if (rawLog.byteLength > MAX_COMPILE_LOG_BYTES) {
        finalLogText = textDecoder.decode(rawLog.subarray(0, MAX_COMPILE_LOG_BYTES));
        logTruncated = true;
      } else {
        finalLogText = textDecoder.decode(rawLog);
      }
    }
    const mergedStdout = concatBytes(logChunks);
    if (!finalLogText || runResult.timedOut) {
      finalLogText = `${finalLogText}\n${textDecoder.decode(mergedStdout)}`.trim();
    }

    if (runResult.exitCode !== 0 || runResult.timedOut || !fs.existsSync(pdfPath)) {
      this.purgeAuxiliaryFiles(workDir);
      this.saveMeta(metaPath, { fileHashes: {} });
      return {
        status: 'error',
        logText: finalLogText || `[TeXMesh Compile] Falló la compilación (exitCode=${runResult.exitCode})`,
        logTruncated,
        durationMs: Date.now() - startedAt,
      };
    }

    this.saveMeta(metaPath, meta);
    const pdfBlobHash = await this.cas.put(new Uint8Array(fs.readFileSync(pdfPath)));
    let synctexBlobHash: string | undefined;
    if (fs.existsSync(synctexPath)) {
      synctexBlobHash = await this.cas.put(new Uint8Array(fs.readFileSync(synctexPath)));
    }

    return {
      status: 'success',
      pdfBlobHash,
      synctexBlobHash,
      logText: finalLogText,
      logTruncated,
      durationMs: Date.now() - startedAt,
    };
  }

  public async synctexForward(
    projectId: string,
    mainFile: string,
    file: string,
    line: number,
    column: number,
    synctexBlobHash?: string
  ): Promise<SynctexForwardBox[]> {
    const workDir = this.getProjectWorkDir(projectId);
    const baseName = mainFile.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\.tex$/i, '');
    await this.ensureSynctexFile(workDir, baseName, synctexBlobHash);
    const safeFile = file.replace(/\\/g, '/').replace(/^\.\//, '');
    resolveSafeProjectPath(workDir, safeFile);

    const out = await this.execQuick(
      'synctex',
      ['view', '-i', `${Math.max(1, line)}:${Math.max(0, column)}:${safeFile}`, '-o', `${baseName}.pdf`],
      workDir,
      5000
    );
    return parseSynctexViewOutput(out);
  }

  public async synctexInverse(
    projectId: string,
    mainFile: string,
    page: number,
    x: number,
    y: number,
    synctexBlobHash?: string
  ): Promise<SynctexInverseLocation[]> {
    const workDir = this.getProjectWorkDir(projectId);
    const baseName = mainFile.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\.tex$/i, '');
    await this.ensureSynctexFile(workDir, baseName, synctexBlobHash);

    const out = await this.execQuick(
      'synctex',
      ['edit', '-o', `${Math.max(1, page)}:${x}:${y}:${baseName}.pdf`],
      workDir,
      5000
    );
    return parseSynctexEditOutput(out, workDir);
  }

  private async ensureSynctexFile(
    workDir: string,
    baseName: string,
    synctexBlobHash?: string
  ): Promise<void> {
    const synctexPath = resolveSafeProjectPath(workDir, `${baseName}.synctex.gz`);
    if (fs.existsSync(synctexPath)) return;
    if (synctexBlobHash) {
      const bytes = this.cas.get(synctexBlobHash);
      if (bytes) {
        fs.mkdirSync(path.dirname(synctexPath), { recursive: true });
        fs.writeFileSync(synctexPath, bytes);
      }
    }
  }

  private resolveEffectiveDriver(isSharedJob: boolean): SandboxDriver {
    if (isSharedJob) {
      if (this.sandboxDriver === 'bwrap' && this.caps.hasBwrap) return 'bwrap';
      if (this.sandboxDriver === 'docker' && this.caps.hasDocker) return 'docker';
      if (this.caps.hasBwrap) return 'bwrap';
      if (this.caps.hasDocker) return 'docker';
      if (this.allowLocalFallbackForTests) return 'local';
      throw new Error(
        '[TeXMesh Security] Compilación compartida rechazada: se requiere Bubblewrap (bwrap) o Docker para aislar trabajos de terceros.'
      );
    }
    if (this.sandboxDriver === 'bwrap' && this.caps.hasBwrap) return 'bwrap';
    if (this.sandboxDriver === 'docker' && this.caps.hasDocker) return 'docker';
    return 'local';
  }

  private async runWithLatexmk(
    workDir: string,
    mainFile: string,
    compiler: LatexCompiler,
    driver: SandboxDriver,
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean }> {
    const flag = compiler === 'xelatex' ? '-xelatex' : compiler === 'lualatex' ? '-lualatex' : '-pdf';
    const inner = [
      'latexmk',
      flag,
      '-interaction=nonstopmode',
      '-file-line-error',
      '-synctex=1',
      '-no-shell-escape',
      mainFile,
    ];
    return await this.spawnSandboxed(inner, workDir, driver, this.timeoutMs, onLog);
  }

  private async runMultiPassNative(
    workDir: string,
    mainFile: string,
    baseName: string,
    compiler: LatexCompiler,
    driver: SandboxDriver,
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean }> {
    const texCmd = [
      compiler,
      '-interaction=nonstopmode',
      '-file-line-error',
      '-synctex=1',
      '-no-shell-escape',
      mainFile,
    ];

    const deadline = Date.now() + this.timeoutMs;
    const remaining = () => Math.max(1000, deadline - Date.now());

    // Pasada 1
    let res = await this.spawnSandboxed(texCmd, workDir, driver, remaining(), onLog);
    if (res.exitCode !== 0 || res.timedOut) return res;

    // Detectar si requiere Biber o BibTeX
    const bcfPath = resolveSafeProjectPath(workDir, `${baseName}.bcf`);
    const auxPath = resolveSafeProjectPath(workDir, `${baseName}.aux`);
    let ranBib = false;

    if (fs.existsSync(bcfPath) && this.caps.hasBiber) {
      await this.spawnSandboxed(['biber', baseName], workDir, driver, remaining(), onLog);
      ranBib = true;
    } else if (fs.existsSync(auxPath) && this.caps.hasBibtex) {
      const auxText = fs.readFileSync(auxPath, 'utf8');
      if (auxText.includes('\\bibdata{') && auxText.includes('\\citation{')) {
        await this.spawnSandboxed(['bibtex', baseName], workDir, driver, remaining(), onLog);
        ranBib = true;
      }
    }

    // Re-pasadas si corrió bibliografía o TeX pide Rerun para referencias/TOC
    const logPath = resolveSafeProjectPath(workDir, `${baseName}.log`);
    for (let pass = 0; pass < 3; pass++) {
      const logContent = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
      const needsRerun =
        (ranBib && pass === 0) ||
        /Rerun to get cross-references right|Label\(s\) may have changed|There were undefined references|Rerun to get outlines right/i.test(
          logContent
        );
      if (!needsRerun) break;
      res = await this.spawnSandboxed(texCmd, workDir, driver, remaining(), onLog);
      if (res.exitCode !== 0 || res.timedOut) return res;
    }

    return res;
  }

  private ensureSecureTexmfCnf(): string {
    const cnfDir = path.join(this.workRoot, '.texmesh-cnf');
    fs.mkdirSync(cnfDir, { recursive: true });
    const cnfFile = path.join(cnfDir, 'texmf.cnf');
    if (!fs.existsSync(cnfFile)) {
      fs.writeFileSync(
        cnfFile,
        'openin_any = p\nopenout_any = p\nshell_escape = f\nshell_escape_commands =\n',
        'utf8'
      );
    }
    return cnfDir;
  }

  private buildSandboxedCommand(
    inner: string[],
    workDir: string,
    driver: SandboxDriver
  ): { cmd: string; args: string[]; cwd: string; texmfCnfDir: string } {
    const texmfCnfDir = this.ensureSecureTexmfCnf();
    if (driver === 'docker') {
      return {
        cmd: 'docker',
        args: [
          'run',
          '--rm',
          '--network=none',
          '--read-only',
          '--tmpfs',
          '/tmp:rw,noexec,nosuid,size=256m',
          '--memory',
          '1024m',
          '--cpus',
          '2',
          '--pids-limit',
          '128',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '-e',
          'TEXMFCNF=/texmesh-cnf:',
          '-e',
          'openin_any=p',
          '-e',
          'openout_any=p',
          '-v',
          `${texmfCnfDir}:/texmesh-cnf:ro`,
          '-v',
          `${workDir}:/work:rw`,
          '-w',
          '/work',
          this.dockerTexliveImage,
          ...inner,
        ],
        cwd: workDir,
        texmfCnfDir,
      };
    }

    if (driver === 'bwrap') {
      const roBinds: string[] = [];
      for (const sysDir of [
        '/usr',
        '/bin',
        '/sbin',
        '/lib',
        '/lib64',
        '/etc/texmf',
        '/etc/fonts',
        '/etc/ld.so.cache',
        '/etc/localtime',
        '/var/lib/texmf',
      ]) {
        if (fs.existsSync(sysDir)) {
          roBinds.push('--ro-bind', sysDir, sysDir);
        }
      }
      return {
        cmd: 'bwrap',
        args: [
          ...roBinds,
          '--ro-bind',
          texmfCnfDir,
          '/texmesh-cnf',
          '--proc',
          '/proc',
          '--dev',
          '/dev',
          '--tmpfs',
          '/tmp',
          '--bind',
          workDir,
          '/work',
          '--chdir',
          '/work',
          '--unshare-net',
          '--unshare-pid',
          '--die-with-parent',
          '--setenv',
          'HOME',
          '/work',
          '--setenv',
          'TMPDIR',
          '/tmp',
          '--setenv',
          'TEXMFCNF',
          '/texmesh-cnf:',
          '--setenv',
          'openin_any',
          'p',
          '--setenv',
          'openout_any',
          'p',
          '--setenv',
          'TEXMFVAR',
          '/tmp/texmf-var',
          ...inner,
        ],
        cwd: workDir,
        texmfCnfDir,
      };
    }

    return {
      cmd: inner[0]!,
      args: inner.slice(1),
      cwd: workDir,
      texmfCnfDir,
    };
  }

  private spawnSandboxed(
    inner: string[],
    workDir: string,
    driver: SandboxDriver,
    timeoutMs: number,
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean }> {
    const { cmd, args, cwd, texmfCnfDir } = this.buildSandboxedCommand(inner, workDir, driver);
    return new Promise((resolve) => {
      let timedOut = false;
      const child = spawn(cmd, args, {
        cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
          HOME: workDir,
          TMPDIR: os.tmpdir(),
          LANG: 'C.UTF-8',
          TEXMFCNF: `${texmfCnfDir}:`,
          openin_any: 'p',
          openout_any: 'p',
        },
      });

      const timer = setTimeout(() => {
        timedOut = true;
        onLog(textEncoder.encode(`\n[TeXMesh Watchdog] Compilación cancelada tras ${timeoutMs}ms.\n`));
        if (child.pid) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            try {
              child.kill('SIGKILL');
            } catch {}
          }
        }
      }, timeoutMs);
      timer.unref();

      child.stdout?.on('data', (chunk: Buffer) => onLog(new Uint8Array(chunk)));
      child.stderr?.on('data', (chunk: Buffer) => onLog(new Uint8Array(chunk)));

      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ exitCode: timedOut ? 124 : (code ?? 1), timedOut });
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        onLog(textEncoder.encode(`[TeXMesh Compile Error] ${err.message}\n`));
        resolve({ exitCode: 1, timedOut: false });
      });
    });
  }

  private execQuick(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve) => {
      let stdout = '';
      const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
      }, timeoutMs);
      timer.unref();
      child.stdout?.on('data', (d: Buffer) => {
        stdout += d.toString('utf8');
      });
      child.on('close', () => {
        clearTimeout(timer);
        resolve(stdout);
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve('');
      });
    });
  }

  private loadMeta(metaPath: string): WorkMeta {
    try {
      if (fs.existsSync(metaPath)) {
        const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<WorkMeta>;
        return { fileHashes: parsed.fileHashes ?? {} };
      }
    } catch {}
    return { fileHashes: {} };
  }

  private saveMeta(metaPath: string, meta: WorkMeta): void {
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  }

  private purgeAuxiliaryFiles(dir: string): void {
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          this.purgeAuxiliaryFiles(full);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (AUX_EXTS.has(ext) || entry.name.endsWith('.run.xml')) {
            fs.rmSync(full, { force: true });
          }
        }
      }
    } catch {}
  }
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
