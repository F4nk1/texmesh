export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

function resolveLogLevel(): LogLevel {
  const raw = (process.env.TEXMESH_LOG_LEVEL ?? '').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' || raw === 'silent') {
    return raw;
  }
  return process.env.VITEST ? 'error' : 'info';
}

export function formatErr(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export const logger = {
  debug(scope: string, message: string, meta?: Record<string, unknown>): void {
    if (LEVEL_RANK.debug < LEVEL_RANK[resolveLogLevel()]) return;
    console.debug(`[TeXMesh Node:${scope}] ${message}`, meta ?? '');
  },
  info(scope: string, message: string, meta?: Record<string, unknown>): void {
    if (LEVEL_RANK.info < LEVEL_RANK[resolveLogLevel()]) return;
    if (meta) console.log(`[TeXMesh Node:${scope}] ${message}`, meta);
    else console.log(`[TeXMesh Node:${scope}] ${message}`);
  },
  warn(scope: string, message: string, meta?: Record<string, unknown>): void {
    if (LEVEL_RANK.warn < LEVEL_RANK[resolveLogLevel()]) return;
    if (meta) console.warn(`[TeXMesh Node:${scope}] ${message}`, meta);
    else console.warn(`[TeXMesh Node:${scope}] ${message}`);
  },
  error(scope: string, message: string, meta?: Record<string, unknown>): void {
    if (LEVEL_RANK.error < LEVEL_RANK[resolveLogLevel()]) return;
    if (meta) console.error(`[TeXMesh Node:${scope}] ${message}`, meta);
    else console.error(`[TeXMesh Node:${scope}] ${message}`);
  },
};
