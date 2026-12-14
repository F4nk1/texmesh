import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { gunzipSync } from 'fflate';
import {
  parseSynctexEditOutput,
  parseSynctexViewOutput,
} from '@texmesh/latex-core';
import {
  sha256Hex,
  type CompileOutputFile,
  type LatexCompiler,
  type SynctexForwardBox,
  type SynctexInverseLocation,
} from '@texmesh/protocol';
import type { CasBlobStore } from '../blobs/cas.js';
import { detectLocalTexlive, type SandboxDriver } from '../config.js';

export const MAX_COMPILE_LOG_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_OUTPUT_ARTIFACT_BYTES = 10 * 1024 * 1024; // 10 MiB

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
  '.vrb',
  '.run.xml',
]);

const EXPORTABLE_AUX_ARTIFACTS: ReadonlyArray<{ ext: string; label: string; mime: string }> = [
  { ext: '.bbl', label: 'output.bbl', mime: 'text/plain; charset=utf-8' },
  { ext: '.log', label: 'output.log', mime: 'text/plain; charset=utf-8' },
  { ext: '.blg', label: 'output.blg', mime: 'text/plain; charset=utf-8' },
  { ext: '.aux', label: 'output.aux', mime: 'text/plain; charset=utf-8' },
  { ext: '.toc', label: 'output.toc', mime: 'text/plain; charset=utf-8' },
  { ext: '.out', label: 'output.out', mime: 'text/plain; charset=utf-8' },
];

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

export function normalizeSandboxSourcePath(rawFile: string, workDir?: string): string {
  let cleaned = rawFile.trim().replace(/\\/g, '/');
  if (workDir) {
    const normWork = path.resolve(workDir).replace(/\\/g, '/').replace(/\/+$/, '');
    if (cleaned.startsWith(normWork + '/')) {
      cleaned = cleaned.slice(normWork.length + 1);
    }
  }
  cleaned = cleaned
    .replace(/^\/work\/\.\//, '')
    .replace(/^\/work\//, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  // Normalizar segmentos foo/./bar -> foo/bar
  const parts: string[] = [];
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Parser SyncTeX ligero en TypeScript puro (sobre `.synctex.gz` descomprimido con `fflate`).
 * Permite que nodos Líder `lite` sin TeXLive instalado (o compilaciones bajo `/work`) resuelvan
 * SyncTeX directo e inverso con precisión (FUN-07).
 */
export function querySynctexGzPure(
  gzBytes: Uint8Array,
  query:
    | { mode: 'forward'; file: string; line: number }
    | { mode: 'inverse'; page: number; x: number; y: number }
): { boxes: SynctexForwardBox[]; locations: SynctexInverseLocation[] } {
  let text: string;
  try {
    const raw =
      gzBytes.length >= 2 && gzBytes[0] === 0x1f && gzBytes[1] === 0x8b
        ? gunzipSync(gzBytes)
        : gzBytes;
    text = new TextDecoder('utf-8', { fatal: false }).decode(raw);
  } catch {
    return { boxes: [], locations: [] };
  }

  const lines = text.split(/\r?\n/);
  let unit = 1;
  let mag = 1000;
  let xOffsetSp = 0;
  let yOffsetSp = 0;
  const tagToFile = new Map<number, string>();

  let idx = 0;
  for (; idx < lines.length; idx++) {
    const ln = lines[idx]!;
    if (ln === 'Content:') {
      idx++;
      break;
    }
    if (ln.startsWith('Unit:')) unit = Number(ln.slice(5).trim()) || 1;
    else if (ln.startsWith('Magnification:')) mag = Number(ln.slice(14).trim()) || 1000;
    else if (ln.startsWith('X Offset:')) xOffsetSp = Number(ln.slice(9).trim()) || 0;
    else if (ln.startsWith('Y Offset:')) yOffsetSp = Number(ln.slice(9).trim()) || 0;
    else if (ln.startsWith('Input:')) {
      const firstColon = 6;
      const secondColon = ln.indexOf(':', firstColon);
      if (secondColon !== -1) {
        const tag = Number(ln.slice(firstColon, secondColon));
        const filePath = normalizeSandboxSourcePath(ln.slice(secondColon + 1));
        if (!Number.isNaN(tag) && filePath) {
          tagToFile.set(tag, filePath);
        }
      }
    }
  }

  // Factor de conversión desde unidades SyncTeX a puntos PDF (1 bp = 65781.76 sp)
  const spToBp = (unit * (mag / 1000)) / 65781.76;
  const xOffBp = xOffsetSp * spToBp;
  const yOffBp = yOffsetSp * spToBp;

  const boxRe = /^[(\[hv](\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+):(-?\d+),(-?\d+),(-?\d+)/;
  const ptRe = /^[xkg$](\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+)/;

  if (query.mode === 'forward') {
    const targetFile = normalizeSandboxSourcePath(query.file);
    const matchingTags = new Set<number>();
    for (const [tag, f] of tagToFile.entries()) {
      if (f === targetFile || f.endsWith(`/${targetFile}`) || targetFile.endsWith(`/${f}`)) {
        matchingTags.add(tag);
      }
    }
    if (matchingTags.size === 0) return { boxes: [], locations: [] };

    let currentPage = 0;
    let bestDist = Infinity;
    let bestBoxes: SynctexForwardBox[] = [];

    for (let i = idx; i < lines.length; i++) {
      const ln = lines[i]!;
      if (!ln) continue;
      const c0 = ln[0];
      if (c0 === '{') {
        currentPage = Number(ln.slice(1)) || currentPage + 1;
        continue;
      }
      if (currentPage <= 0) continue;

      let tag = 0;
      let recLine = 0;
      let h = 0;
      let v = 0;
      let w = 48;
      let height = 12;

      const bm = boxRe.exec(ln);
      if (bm) {
        tag = Number(bm[1]);
        recLine = Number(bm[2]);
        h = Number(bm[3]) * spToBp + xOffBp;
        v = Number(bm[4]) * spToBp + yOffBp;
        w = Math.max(8, Math.abs(Number(bm[5]) * spToBp));
        height = Math.max(8, Math.abs(Number(bm[6]) * spToBp));
      } else {
        const pm = ptRe.exec(ln);
        if (!pm) continue;
        tag = Number(pm[1]);
        recLine = Number(pm[2]);
        h = Number(pm[3]) * spToBp + xOffBp;
        v = Number(pm[4]) * spToBp + yOffBp;
      }

      if (!matchingTags.has(tag) || recLine <= 0) continue;
      const dist = Math.abs(recLine - query.line);
      if (dist < bestDist) {
        bestDist = dist;
        bestBoxes = [{ page: currentPage, h, v, width: w, height }];
      } else if (dist === bestDist && bestBoxes.length < 6) {
        bestBoxes.push({ page: currentPage, h, v, width: w, height });
      }
    }
    return { boxes: bestBoxes, locations: [] };
  }

  // Inverse SyncTeX: encontrar el registro más cercano en la página solicitada
  let currentPage = 0;
  let bestScore = Infinity;
  let bestLoc: SynctexInverseLocation | null = null;

  for (let i = idx; i < lines.length; i++) {
    const ln = lines[i]!;
    if (!ln) continue;
    if (ln[0] === '{') {
      currentPage = Number(ln.slice(1)) || currentPage + 1;
      continue;
    }
    if (currentPage !== query.page) continue;

    let tag = 0;
    let recLine = 0;
    let h = 0;
    let v = 0;
    let w = 12;
    let height = 12;

    const bm = boxRe.exec(ln);
    if (bm) {
      tag = Number(bm[1]);
      recLine = Number(bm[2]);
      h = Number(bm[3]) * spToBp + xOffBp;
      v = Number(bm[4]) * spToBp + yOffBp;
      w = Math.max(4, Math.abs(Number(bm[5]) * spToBp));
      height = Math.max(4, Math.abs(Number(bm[6]) * spToBp));
    } else {
      const pm = ptRe.exec(ln);
      if (!pm) continue;
      tag = Number(pm[1]);
      recLine = Number(pm[2]);
      h = Number(pm[3]) * spToBp + xOffBp;
      v = Number(pm[4]) * spToBp + yOffBp;
    }

    const filePath = tagToFile.get(tag);
    if (!filePath || recLine <= 0) continue;

    const dx = query.x < h ? h - query.x : query.x > h + w ? query.x - (h + w) : 0;
    const top = v - height;
    const dy = query.y < top ? top - query.y : query.y > v ? query.y - v : 0;
    // Priorizar fuertemente la cercanía vertical (línea) sobre la horizontal
    const score = dy * 4 + dx;
    if (score < bestScore) {
      bestScore = score;
      bestLoc = { file: filePath, line: recLine, column: 1 };
    }
  }

  return { boxes: [], locations: bestLoc ? [bestLoc] : [] };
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
  jobId?: string;
  projectId: string;
  mainFile: string;
  compiler: LatexCompiler;
  docs: Record<string, string>;
  blobs: Record<string, string>;
  folders?: string[];
  forceFull?: boolean;
  draft?: boolean;
  stopOnFirstError?: boolean;
  /** true cuando se compila código delegado/compartido -> sandbox OBLIGATORIO */
  isSharedJob: boolean;
}

export interface RunCompileOutput {
  status: 'success' | 'error';
  stopped?: boolean;
  pdfBlobHash?: string;
  synctexBlobHash?: string;
  outputFiles?: CompileOutputFile[];
  logText: string;
  logTruncated: boolean;
  durationMs: number;
}

interface WorkMeta {
  fileHashes: Record<string, string>;
}

interface RunningProcessHandle {
  projectId: string;
  abortedByUser: boolean;
  kill: () => void;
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
  private readonly runningJobs = new Map<string, RunningProcessHandle>();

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

  public abortJob(jobId: string): boolean {
    const handle = this.runningJobs.get(jobId);
    if (!handle) return false;
    handle.abortedByUser = true;
    handle.kill();
    return true;
  }

  public abortProjectCompiles(projectId: string): number {
    let count = 0;
    for (const handle of this.runningJobs.values()) {
      if (handle.projectId === projectId) {
        handle.abortedByUser = true;
        handle.kill();
        count++;
      }
    }
    return count;
  }

  public clearProjectCache(projectId: string): void {
    const workDir = this.getProjectWorkDir(projectId);
    this.purgeAuxiliaryFiles(workDir, true);
    const metaPath = path.join(workDir, '.texmesh-meta.json');
    this.saveMeta(metaPath, { fileHashes: {} });
  }

  public async compile(input: RunCompileInput): Promise<RunCompileOutput> {
    const startedAt = Date.now();
    const jobKey = input.jobId ?? `local_${startedAt}_${Math.random().toString(36).slice(2, 8)}`;
    const effectiveDriver = this.resolveEffectiveDriver(input.isSharedJob);
    const workDir = this.getProjectWorkDir(input.projectId);
    const metaPath = path.join(workDir, '.texmesh-meta.json');
    const meta = input.forceFull ? { fileHashes: {} } : this.loadMeta(metaPath);

    if (input.forceFull) {
      this.purgeAuxiliaryFiles(workDir, true);
    }

    // 1. Validar mainFile
    const safeMainRel = input.mainFile.replace(/\\/g, '/').replace(/^\.\//, '');
    resolveSafeProjectPath(workDir, safeMainRel);

    // Crear carpetas explícitas vacías si existen en el manifiesto
    if (input.folders) {
      for (const folderRel of input.folders) {
        const cleanFolder = folderRel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
        if (!cleanFolder) continue;
        const absFolder = resolveSafeProjectPath(workDir, cleanFolder);
        fs.mkdirSync(absFolder, { recursive: true });
      }
    }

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

    // 3. Ejecutar compilación (soportando mainFile en subdirectorios, draft, stopOnFirstError y cancelación)
    const baseName = safeMainRel.replace(/\.tex$/i, '');
    const shortBaseName = path.posix.basename(baseName);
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

    const runOpts = {
      jobKey,
      projectId: input.projectId,
      draft: Boolean(input.draft),
      stopOnFirstError: Boolean(input.stopOnFirstError),
    };

    const runResult =
      this.caps.hasLatexmk && !runOpts.draft
        ? await this.runWithLatexmk(workDir, safeMainRel, compiler, effectiveDriver, runOpts, appendLog)
        : await this.runMultiPassNative(
            workDir,
            safeMainRel,
            baseName,
            compiler,
            effectiveDriver,
            runOpts,
            appendLog
          );

    // Resolver ubicación de artefactos (tanto en subcarpeta de mainFile como en raíz de workDir)
    const resolveArtifactPath = (ext: string): string => {
      const subCandidate = resolveSafeProjectPath(workDir, `${baseName}${ext}`);
      if (fs.existsSync(subCandidate)) return subCandidate;
      const rootCandidate = resolveSafeProjectPath(workDir, `${shortBaseName}${ext}`);
      if (fs.existsSync(rootCandidate)) return rootCandidate;
      return subCandidate;
    };

    const pdfPath = resolveArtifactPath('.pdf');
    const synctexPath = resolveArtifactPath('.synctex.gz');
    const texLogPath = resolveArtifactPath('.log');
    const blgPath = resolveArtifactPath('.blg');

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

    // Conservar siempre errores/warnings de BibTeX o Biber (.blg y stdout) (FUN-02)
    if (fs.existsSync(blgPath)) {
      const blgText = fs.readFileSync(blgPath, 'utf8').trim();
      if (blgText) {
        finalLogText = `${finalLogText}\n\n=== BibTeX / Biber Log (.blg) ===\n${blgText}`.trim();
      }
    }

    const mergedStdout = textDecoder.decode(concatBytes(logChunks)).trim();
    if (
      !finalLogText ||
      runResult.timedOut ||
      runResult.aborted ||
      (runResult.exitCode !== 0 && mergedStdout && !finalLogText.includes(mergedStdout.slice(0, 120)))
    ) {
      finalLogText = `${finalLogText}\n${mergedStdout}`.trim();
    }

    const outputFiles = await this.collectOutputArtifacts(resolveArtifactPath, baseName);

    if (runResult.aborted) {
      return {
        status: 'error',
        stopped: true,
        outputFiles,
        logText: finalLogText || '[TeXMesh Compile] Compilación detenida por el usuario.',
        logTruncated,
        durationMs: Date.now() - startedAt,
      };
    }

    if (runResult.exitCode !== 0 || runResult.timedOut || !fs.existsSync(pdfPath)) {
      let partialPdfBlobHash: string | undefined;
      let partialSynctexBlobHash: string | undefined;
      if (!runResult.timedOut && fs.existsSync(pdfPath)) {
        try {
          const pdfStat = fs.statSync(pdfPath);
          if (pdfStat.isFile() && pdfStat.size > 0 && pdfStat.mtimeMs >= startedAt - 1500) {
            partialPdfBlobHash = await this.cas.put(new Uint8Array(fs.readFileSync(pdfPath)));
            if (fs.existsSync(synctexPath)) {
              const stStat = fs.statSync(synctexPath);
              if (stStat.isFile() && stStat.size > 0 && stStat.mtimeMs >= startedAt - 1500) {
                partialSynctexBlobHash = await this.cas.put(
                  new Uint8Array(fs.readFileSync(synctexPath))
                );
                fs.writeFileSync(`${synctexPath}.sha256`, partialSynctexBlobHash, 'utf8');
              }
            }
          }
        } catch {}
      }

      this.purgeAuxiliaryFiles(workDir, false);
      this.saveMeta(metaPath, { fileHashes: {} });
      return {
        status: 'error',
        pdfBlobHash: partialPdfBlobHash,
        synctexBlobHash: partialSynctexBlobHash,
        outputFiles,
        logText:
          finalLogText || `[TeXMesh Compile] Falló la compilación (exitCode=${runResult.exitCode})`,
        logTruncated,
        durationMs: Date.now() - startedAt,
      };
    }

    this.saveMeta(metaPath, meta);
    const pdfBlobHash = await this.cas.put(new Uint8Array(fs.readFileSync(pdfPath)));
    let synctexBlobHash: string | undefined;
    if (fs.existsSync(synctexPath)) {
      synctexBlobHash = await this.cas.put(new Uint8Array(fs.readFileSync(synctexPath)));
      fs.writeFileSync(`${synctexPath}.sha256`, synctexBlobHash, 'utf8');
    }

    return {
      status: 'success',
      pdfBlobHash,
      synctexBlobHash,
      outputFiles,
      logText: finalLogText,
      logTruncated,
      durationMs: Date.now() - startedAt,
    };
  }

  private async collectOutputArtifacts(
    resolveArtifactPath: (ext: string) => string,
    baseName: string
  ): Promise<CompileOutputFile[]> {
    const out: CompileOutputFile[] = [];
    for (const item of EXPORTABLE_AUX_ARTIFACTS) {
      const abs = resolveArtifactPath(item.ext);
      if (!fs.existsSync(abs)) continue;
      try {
        const stat = fs.statSync(abs);
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_OUTPUT_ARTIFACT_BYTES) continue;
        const bytes = new Uint8Array(fs.readFileSync(abs));
        const blobHash = await this.cas.put(bytes);
        out.push({
          name: item.label,
          path: `${baseName}${item.ext}`,
          blobHash,
          size: bytes.byteLength,
          mimeType: item.mime,
        });
      } catch {}
    }
    return out;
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
    const synctexPath = await this.ensureSynctexFile(workDir, baseName, synctexBlobHash);
    const safeFile = normalizeSandboxSourcePath(file, workDir);
    if (!safeFile) return [];
    resolveSafeProjectPath(workDir, safeFile);

    if (this.caps.hasSynctex && synctexPath && fs.existsSync(synctexPath)) {
      const pdfRel = `${baseName}.pdf`;
      for (const candidateInput of [safeFile, `/work/${safeFile}`, `/work/./${safeFile}`, `./${safeFile}`]) {
        const out = await this.execQuick(
          'synctex',
          ['view', '-i', `${Math.max(1, line)}:${Math.max(0, column)}:${candidateInput}`, '-o', pdfRel],
          workDir,
          4000
        );
        const parsed = parseSynctexViewOutput(out);
        if (parsed.length > 0) return parsed;
      }
    }

    // Fallback en TypeScript puro (cubre nodos Líder `lite` sin TeXLive y rutas `/work/`)
    const gzBytes = this.readSynctexBytes(synctexPath, synctexBlobHash);
    if (!gzBytes) return [];
    return querySynctexGzPure(gzBytes, { mode: 'forward', file: safeFile, line: Math.max(1, line) })
      .boxes;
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
    const synctexPath = await this.ensureSynctexFile(workDir, baseName, synctexBlobHash);

    if (this.caps.hasSynctex && synctexPath && fs.existsSync(synctexPath)) {
      const out = await this.execQuick(
        'synctex',
        ['edit', '-o', `${Math.max(1, page)}:${x}:${y}:${baseName}.pdf`],
        workDir,
        4000
      );
      const parsed = parseSynctexEditOutput(out, workDir).map((loc) => ({
        ...loc,
        file: normalizeSandboxSourcePath(loc.file, workDir),
      }));
      if (parsed.length > 0) return parsed;
    }

    const gzBytes = this.readSynctexBytes(synctexPath, synctexBlobHash);
    if (!gzBytes) return [];
    return querySynctexGzPure(gzBytes, {
      mode: 'inverse',
      page: Math.max(1, page),
      x,
      y,
    }).locations;
  }

  private readSynctexBytes(synctexPath: string | null, synctexBlobHash?: string): Uint8Array | null {
    if (synctexBlobHash) {
      const casBytes = this.cas.get(synctexBlobHash);
      if (casBytes) return casBytes;
    }
    if (synctexPath && fs.existsSync(synctexPath)) {
      return new Uint8Array(fs.readFileSync(synctexPath));
    }
    return null;
  }

  private async ensureSynctexFile(
    workDir: string,
    baseName: string,
    synctexBlobHash?: string
  ): Promise<string | null> {
    const synctexPath = resolveSafeProjectPath(workDir, `${baseName}.synctex.gz`);
    const hashMarker = `${synctexPath}.sha256`;

    if (synctexBlobHash) {
      const currentMarker = fs.existsSync(hashMarker)
        ? fs.readFileSync(hashMarker, 'utf8').trim()
        : '';
      if (!fs.existsSync(synctexPath) || currentMarker !== synctexBlobHash) {
        const bytes = this.cas.get(synctexBlobHash);
        if (bytes) {
          fs.mkdirSync(path.dirname(synctexPath), { recursive: true });
          fs.writeFileSync(synctexPath, bytes);
          fs.writeFileSync(hashMarker, synctexBlobHash, 'utf8');
        }
      }
    }
    return fs.existsSync(synctexPath) ? synctexPath : null;
  }

  private resolveEffectiveDriver(isSharedJob: boolean): SandboxDriver {
    // Siempre preferir aislamiento real (bwrap o docker) cuando esté disponible en el host (SEC-03, SEC-04)
    if (this.sandboxDriver === 'bwrap' && this.caps.hasBwrap) return 'bwrap';
    if (this.sandboxDriver === 'docker' && this.caps.hasDocker) return 'docker';
    if (this.sandboxDriver !== 'local') {
      if (this.caps.hasBwrap) return 'bwrap';
      if (this.caps.hasDocker) return 'docker';
    }
    if (isSharedJob) {
      if (this.caps.hasBwrap) return 'bwrap';
      if (this.caps.hasDocker) return 'docker';
      if (this.allowLocalFallbackForTests) return 'local';
      throw new Error(
        '[TeXMesh Security] Compilación compartida rechazada: se requiere Bubblewrap (bwrap) o Docker para aislar trabajos de terceros.'
      );
    }
    return 'local';
  }

  private async runWithLatexmk(
    workDir: string,
    mainFile: string,
    compiler: LatexCompiler,
    driver: SandboxDriver,
    opts: { jobKey: string; projectId: string; draft: boolean; stopOnFirstError: boolean },
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean; aborted: boolean }> {
    const flag = compiler === 'xelatex' ? '-xelatex' : compiler === 'lualatex' ? '-lualatex' : '-pdf';
    const inner = [
      'latexmk',
      '-cd',
      flag,
      '-interaction=nonstopmode',
      ...(opts.stopOnFirstError ? ['-halt-on-error'] : []),
      '-file-line-error',
      '-synctex=1',
      '-no-shell-escape',
      mainFile,
    ];
    return await this.spawnSandboxed(inner, workDir, driver, this.timeoutMs, opts, onLog);
  }

  private async runMultiPassNative(
    workDir: string,
    mainFile: string,
    baseName: string,
    compiler: LatexCompiler,
    driver: SandboxDriver,
    opts: { jobKey: string; projectId: string; draft: boolean; stopOnFirstError: boolean },
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean; aborted: boolean }> {
    const mainDir = path.posix.dirname(mainFile);
    const shortJobName = path.posix.basename(baseName);
    const outDirArgs = mainDir && mainDir !== '.' ? [`-output-directory=${mainDir}`] : [];
    const errArgs = opts.stopOnFirstError ? ['-halt-on-error'] : [];

    const texInputArg = opts.draft
      ? `\\PassOptionsToClass{draft}{article,report,book,beamer}\\PassOptionsToPackage{draft}{graphicx}\\input{${mainFile}}`
      : mainFile;

    const texCmd = [
      compiler,
      '-interaction=nonstopmode',
      ...errArgs,
      '-file-line-error',
      '-synctex=1',
      '-no-shell-escape',
      ...(opts.draft ? [`-jobname=${shortJobName}`] : []),
      ...outDirArgs,
      texInputArg,
    ];

    const deadline = Date.now() + this.timeoutMs;
    const remaining = () => Math.max(1000, deadline - Date.now());

    // Pasada 1
    let res = await this.spawnSandboxed(texCmd, workDir, driver, remaining(), opts, onLog);
    if (opts.draft || res.aborted || res.timedOut || (opts.stopOnFirstError && res.exitCode !== 0)) {
      return res;
    }

    // Detectar si requiere Biber o BibTeX
    const bcfPath = resolveSafeProjectPath(workDir, `${baseName}.bcf`);
    const auxPath = resolveSafeProjectPath(workDir, `${baseName}.aux`);
    let ranBib = false;

    if (fs.existsSync(bcfPath) && this.caps.hasBiber) {
      const bibRes = await this.spawnSandboxed(
        ['biber', baseName],
        workDir,
        driver,
        remaining(),
        opts,
        onLog
      );
      if (bibRes.aborted || bibRes.timedOut) return bibRes;
      ranBib = true;
    } else if (fs.existsSync(auxPath) && this.caps.hasBibtex) {
      const auxText = fs.readFileSync(auxPath, 'utf8');
      if (auxText.includes('\\bibdata{') && auxText.includes('\\citation{')) {
        const bibRes = await this.spawnSandboxed(
          ['bibtex', baseName],
          workDir,
          driver,
          remaining(),
          opts,
          onLog
        );
        if (bibRes.aborted || bibRes.timedOut) return bibRes;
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
      res = await this.spawnSandboxed(texCmd, workDir, driver, remaining(), opts, onLog);
      if (res.aborted || res.timedOut || (opts.stopOnFirstError && res.exitCode !== 0)) return res;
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
    driver: SandboxDriver,
    extraTexInputsDir?: string
  ): { cmd: string; args: string[]; cwd: string; texmfCnfDir: string; texInputsEnv: string } {
    const texmfCnfDir = this.ensureSecureTexmfCnf();
    const texInputsEnv =
      extraTexInputsDir && extraTexInputsDir !== '.' ? `.:./${extraTexInputsDir}//:` : '.:';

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
          `TEXINPUTS=${texInputsEnv}`,
          '-e',
          `BIBINPUTS=${texInputsEnv}`,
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
        texInputsEnv,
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
      const procFlags =
        this.caps.bwrapMode === 'full' ? ['--proc', '/proc', '--unshare-pid'] : [];
      return {
        cmd: 'bwrap',
        args: [
          ...roBinds,
          '--ro-bind',
          texmfCnfDir,
          '/texmesh-cnf',
          ...procFlags,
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
          'TEXINPUTS',
          texInputsEnv,
          '--setenv',
          'BIBINPUTS',
          texInputsEnv,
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
        texInputsEnv,
      };
    }

    return {
      cmd: inner[0]!,
      args: inner.slice(1),
      cwd: workDir,
      texmfCnfDir,
      texInputsEnv,
    };
  }

  private spawnSandboxed(
    inner: string[],
    workDir: string,
    driver: SandboxDriver,
    timeoutMs: number,
    opts: { jobKey: string; projectId: string },
    onLog: (chunk: Uint8Array) => void
  ): Promise<{ exitCode: number; timedOut: boolean; aborted: boolean }> {
    const lastArg = inner[inner.length - 1] ?? '';
    const inferredSubDir =
      lastArg.endsWith('.tex') && !lastArg.startsWith('\\')
        ? path.posix.dirname(lastArg)
        : undefined;
    const { cmd, args, cwd, texmfCnfDir, texInputsEnv } = this.buildSandboxedCommand(
      inner,
      workDir,
      driver,
      inferredSubDir
    );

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
          TEXINPUTS: texInputsEnv,
          BIBINPUTS: texInputsEnv,
          openin_any: 'p',
          openout_any: 'p',
        },
      });

      const killChild = () => {
        if (child.pid) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            try {
              child.kill('SIGKILL');
            } catch {}
          }
        }
      };

      const handle: RunningProcessHandle = {
        projectId: opts.projectId,
        abortedByUser: false,
        kill: killChild,
      };
      this.runningJobs.set(opts.jobKey, handle);

      const timer = setTimeout(() => {
        timedOut = true;
        onLog(textEncoder.encode(`\n[TeXMesh Watchdog] Compilación cancelada tras ${timeoutMs}ms.\n`));
        killChild();
      }, timeoutMs);
      timer.unref();

      child.stdout?.on('data', (chunk: Buffer) => onLog(new Uint8Array(chunk)));
      child.stderr?.on('data', (chunk: Buffer) => onLog(new Uint8Array(chunk)));

      child.on('close', (code) => {
        clearTimeout(timer);
        this.runningJobs.delete(opts.jobKey);
        resolve({
          exitCode: timedOut || handle.abortedByUser ? 124 : (code ?? 1),
          timedOut,
          aborted: handle.abortedByUser,
        });
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        this.runningJobs.delete(opts.jobKey);
        onLog(textEncoder.encode(`[TeXMesh Compile Error] ${err.message}\n`));
        resolve({ exitCode: 1, timedOut: false, aborted: handle.abortedByUser });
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

  private purgeAuxiliaryFiles(dir: string, includePdfAndSynctex: boolean): void {
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          this.purgeAuxiliaryFiles(full, includePdfAndSynctex);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (
            AUX_EXTS.has(ext) ||
            entry.name.endsWith('.run.xml') ||
            (includePdfAndSynctex &&
              (entry.name.endsWith('.synctex.gz') || entry.name.endsWith('.synctex.gz.sha256')))
          ) {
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
