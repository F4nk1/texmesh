import type { ProjectSummary, ProjectTag, UserProfile } from '@texmesh/protocol';
import { getCurrentLocale } from '../i18n/I18nContext.js';

const STORAGE_KEY = 'texmesh_web_session_v1';
const PROJECTS_CACHE_KEY = 'texmesh_projects_cache_v1';
const TAGS_CACHE_KEY = 'texmesh_tags_cache_v1';

export interface StoredSession {
  edgeUrl: string;
  token: string;
  user: UserProfile | null;
}

export interface LocalNodeHealth {
  ok: boolean;
  nodeId: string;
  role: 'LEADER' | 'REPLICA' | 'OFFLINE';
  hasTexlive: boolean;
  shareCompiler: boolean;
  connectedWorkers: string[];
  edgeUrl?: string;
  lastHeartbeatAt?: number | null;
  lastHeartbeatError?: string | null;
}

export function getDefaultEdgeUrl(): string {
  const fromEnv = import.meta.env.VITE_EDGE_URL as string | undefined;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    const { hostname, origin } = window.location;
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'http://127.0.0.1:8787';
    }
    return origin;
  }
  return 'http://127.0.0.1:8787';
}

export function loadStoredSession(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      return {
        edgeUrl: (parsed.edgeUrl || getDefaultEdgeUrl()).replace(/\/+$/, ''),
        token: parsed.token ?? '',
        user: parsed.user ?? null,
      };
    }
  } catch {}
  return { edgeUrl: getDefaultEdgeUrl(), token: '', user: null };
}

export function saveStoredSession(session: StoredSession): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {}
}

export function loadCachedProjects(userId?: string): ProjectSummary[] {
  try {
    const raw = localStorage.getItem(
      userId ? `${PROJECTS_CACHE_KEY}_${userId}` : PROJECTS_CACHE_KEY
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectSummary[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedProjects(projects: ProjectSummary[], userId?: string): void {
  try {
    localStorage.setItem(
      userId ? `${PROJECTS_CACHE_KEY}_${userId}` : PROJECTS_CACHE_KEY,
      JSON.stringify(projects)
    );
  } catch {}
}

export function loadCachedTags(userId?: string): ProjectTag[] {
  try {
    const raw = localStorage.getItem(userId ? `${TAGS_CACHE_KEY}_${userId}` : TAGS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectTag[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedTags(tags: ProjectTag[], userId?: string): void {
  try {
    localStorage.setItem(
      userId ? `${TAGS_CACHE_KEY}_${userId}` : TAGS_CACHE_KEY,
      JSON.stringify(tags)
    );
  } catch {}
}

export async function detectServingNode(): Promise<{ url: string; health: LocalNodeHealth } | null> {
  if (typeof window === 'undefined') return null;
  const candidates = [window.location.origin];
  if (
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '3000'
  ) {
    candidates.push('http://127.0.0.1:3000');
  }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const data = (await res.json()) as LocalNodeHealth & { service?: string };
        if (data.service === 'texmesh-node') {
          return { url: base, health: data };
        }
      }
    } catch {}
  }
  return null;
}

export async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Accept-Language': getCurrentLocale(),
  };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `HTTP ${res.status}: ${res.statusText}`);
  }
  return (await res.json()) as T;
}
