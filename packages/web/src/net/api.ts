import type {
  CompileResult,
  InviteRecord,
  LatexCompiler,
  LeaderInfo,
  NodeDescriptor,
  PeerRole,
  ProjectMemberInfo,
  ProjectSummary,
  SnapshotMeta,
  SynctexForwardBox,
  SynctexInverseLocation,
  UserProfile,
} from '@texmesh/protocol';

const STORAGE_KEY = 'texmesh_web_session_v1';

export interface StoredSession {
  edgeUrl: string;
  token: string;
  user: UserProfile | null;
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

export interface LocalNodeHealth {
  ok: boolean;
  nodeId: string;
  role: 'LEADER' | 'REPLICA' | 'OFFLINE';
  hasTexlive: boolean;
  shareCompiler: boolean;
  connectedWorkers: string[];
  edgeUrl?: string;
}

export async function detectServingNode(): Promise<{ url: string; health: LocalNodeHealth } | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(`${window.location.origin}/health`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      const data = (await res.json()) as LocalNodeHealth & { service?: string };
      if (data.service === 'texmesh-node') {
        return { url: window.location.origin, health: data };
      }
    }
  } catch {}
  return null;
}

export async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `HTTP ${res.status}: ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export const EdgeApi = {
  register(edgeUrl: string, input: { email: string; password: string; alias: string; inviteCode?: string }) {
    return apiJson<{ user: UserProfile; token: string }>(edgeUrl, '/api/auth/register', {
      method: 'POST',
      body: input,
    });
  },
  login(edgeUrl: string, input: { email: string; password: string }) {
    return apiJson<{ user: UserProfile; token: string }>(edgeUrl, '/api/auth/login', {
      method: 'POST',
      body: input,
    });
  },
  me(edgeUrl: string, token: string) {
    return apiJson<{ user: UserProfile }>(edgeUrl, '/api/auth/me', { token });
  },
  getLeader(edgeUrl: string) {
    return apiJson<LeaderInfo>(edgeUrl, '/api/leader');
  },
  listNodes(edgeUrl: string) {
    return apiJson<{ nodes: NodeDescriptor[] }>(edgeUrl, '/api/nodes');
  },
  listProjects(edgeUrl: string, token: string) {
    return apiJson<{ projects: ProjectSummary[] }>(edgeUrl, '/api/projects', { token });
  },
  createProject(
    edgeUrl: string,
    token: string,
    input: { name: string; mainFile?: string; compiler?: LatexCompiler; membersOnlyReplication?: boolean }
  ) {
    return apiJson<{ project: ProjectSummary }>(edgeUrl, '/api/projects', {
      method: 'POST',
      token,
      body: input,
    });
  },
  updateProject(
    edgeUrl: string,
    token: string,
    projectId: string,
    patch: { name?: string; mainFile?: string; compiler?: LatexCompiler }
  ) {
    return apiJson<{ project: ProjectSummary }>(edgeUrl, `/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      token,
      body: patch,
    });
  },
  deleteProject(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ deleted: boolean }>(edgeUrl, `/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
      token,
    });
  },
  getProjectToken(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ token: string; role: PeerRole }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/token`,
      { method: 'POST', token }
    );
  },
  listMembers(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ members: ProjectMemberInfo[] }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members`,
      { token }
    );
  },
  createProjectInvite(edgeUrl: string, token: string, projectId: string, role: 'EDITOR' | 'VIEWER') {
    return apiJson<{ invite: InviteRecord }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/invites`,
      { method: 'POST', token, body: { role } }
    );
  },
  acceptProjectInvite(edgeUrl: string, token: string, code: string) {
    return apiJson<{ project: ProjectSummary }>(
      edgeUrl,
      `/api/projects/invites/${encodeURIComponent(code)}/accept`,
      { method: 'POST', token }
    );
  },
  updateMemberRole(edgeUrl: string, token: string, projectId: string, userId: string, role: 'EDITOR' | 'VIEWER') {
    return apiJson<{ ok: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
      { method: 'PATCH', token, body: { role } }
    );
  },
  revokeMember(edgeUrl: string, token: string, projectId: string, userId: string) {
    return apiJson<{ revoked: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE', token }
    );
  },
  createRegisterInvite(edgeUrl: string, token: string, maxUses: number = 10) {
    return apiJson<{ invite: InviteRecord }>(edgeUrl, '/api/admin/invites', {
      method: 'POST',
      token,
      body: { maxUses },
    });
  },
  listUsers(edgeUrl: string, token: string) {
    return apiJson<{ users: UserProfile[] }>(edgeUrl, '/api/admin/users', { token });
  },
};

export const NodeApi = {
  seed(nodeUrl: string, token: string, projectId: string, name: string) {
    return apiJson(nodeUrl, `/api/projects/${encodeURIComponent(projectId)}/seed`, {
      method: 'POST',
      token,
      body: { name },
    });
  },
  compile(
    nodeUrl: string,
    token: string,
    projectId: string,
    input: { mainFile?: string; compiler?: LatexCompiler; forceFull?: boolean }
  ) {
    return apiJson<CompileResult>(nodeUrl, `/api/projects/${encodeURIComponent(projectId)}/compile`, {
      method: 'POST',
      token,
      body: input,
    });
  },
  latestCompile(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ result: CompileResult | null }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/compile/latest`,
      { token }
    );
  },
  synctexForward(
    nodeUrl: string,
    token: string,
    projectId: string,
    input: { file: string; line: number; column?: number; mainFile?: string }
  ) {
    return apiJson<{ boxes: SynctexForwardBox[] }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/synctex/forward`,
      { method: 'POST', token, body: input }
    );
  },
  synctexInverse(
    nodeUrl: string,
    token: string,
    projectId: string,
    input: { page: number; x: number; y: number; mainFile?: string }
  ) {
    return apiJson<{ locations: SynctexInverseLocation[] }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/synctex/inverse`,
      { method: 'POST', token, body: input }
    );
  },
  listSnapshots(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ snapshots: SnapshotMeta[] }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/snapshots`,
      { token }
    );
  },
  createSnapshot(nodeUrl: string, token: string, projectId: string, label: string) {
    return apiJson<{ snapshot: SnapshotMeta }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/snapshots`,
      { method: 'POST', token, body: { label } }
    );
  },
  restoreSnapshot(nodeUrl: string, token: string, projectId: string, snapId: string) {
    return apiJson<{ restored: boolean }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapId)}/restore`,
      { method: 'POST', token }
    );
  },
  async uploadBlob(nodeUrl: string, token: string, bytes: Uint8Array): Promise<{ hash: string; size: number }> {
    const res = await fetch(`${nodeUrl.replace(/\/+$/, '')}/api/blobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
      },
      body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? `Upload failed (HTTP ${res.status})`);
    }
    return (await res.json()) as { hash: string; size: number };
  },
  async importZip(
    nodeUrl: string,
    token: string,
    projectId: string,
    zipBytes: Uint8Array
  ): Promise<{ importedDocs: number; importedBlobs: number; detectedMainFile?: string | null }> {
    const res = await fetch(
      `${nodeUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/import.zip`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/zip',
        },
        body: zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength) as ArrayBuffer,
      }
    );
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? `ZIP import failed (HTTP ${res.status})`);
    }
    return (await res.json()) as {
      importedDocs: number;
      importedBlobs: number;
      detectedMainFile?: string | null;
    };
  },
  blobUrl(nodeUrl: string, token: string, hash: string, mime?: string): string {
    const u = new URL(`${nodeUrl.replace(/\/+$/, '')}/api/blobs/${hash}`);
    u.searchParams.set('token', token);
    if (mime) u.searchParams.set('mime', mime);
    return u.toString();
  },
  exportZipUrl(nodeUrl: string, token: string, projectId: string): string {
    const u = new URL(`${nodeUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/export.zip`);
    u.searchParams.set('token', token);
    return u.toString();
  },
};
