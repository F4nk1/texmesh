import type {
  CompileResult,
  LatexCompiler,
  ProjectManifestEntry,
  ProjectSummary,
  SnapshotFileContent,
  SnapshotMeta,
  SynctexForwardBox,
  SynctexInverseLocation,
} from '@texmesh/protocol';
import { getCurrentLocale } from '../i18n/I18nContext.js';
import { apiJson } from './session-storage.js';

export interface SnapshotRecord extends SnapshotMeta {
  files: SnapshotFileContent[];
}

export const NodeApi = {
  listLocalProjects(nodeUrl: string, token: string) {
    return apiJson<{ projects: ProjectSummary[] }>(nodeUrl, '/api/local/projects', { token });
  },
  createLocalProject(
    nodeUrl: string,
    token: string,
    input: {
      id?: string;
      name: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      docs?: Record<string, string>;
    }
  ) {
    return apiJson<{ project: ProjectSummary }>(nodeUrl, '/api/local/projects', {
      method: 'POST',
      token,
      body: input,
    });
  },
  syncLocalProjectToEdge(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ synced: boolean; project: ProjectSummary }>(
      nodeUrl,
      `/api/local/projects/${encodeURIComponent(projectId)}/sync-to-edge`,
      { method: 'POST', token }
    );
  },
  seed(
    nodeUrl: string,
    token: string,
    projectId: string,
    input: {
      name: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      docs?: Record<string, string>;
    }
  ) {
    return apiJson<{ entries: ProjectManifestEntry[] }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/seed`,
      {
        method: 'POST',
        token,
        body: input,
      }
    );
  },
  duplicateProject(
    nodeUrl: string,
    token: string,
    sourceProjectId: string,
    input: { targetProjectId: string; targetProjectToken?: string; name?: string }
  ) {
    return apiJson<{ entries: ProjectManifestEntry[] }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(sourceProjectId)}/duplicate`,
      {
        method: 'POST',
        token,
        body: input,
      }
    );
  },
  purgeProject(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ purged: boolean }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/purge`,
      { method: 'DELETE', token }
    );
  },
  getProjectFiles(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{
      docs: Record<string, string>;
      blobs: Record<string, string>;
      folders: string[];
      entries: ProjectManifestEntry[];
    }>(nodeUrl, `/api/projects/${encodeURIComponent(projectId)}/files`, { token });
  },
  compile(
    nodeUrl: string,
    token: string,
    projectId: string,
    input: {
      mainFile?: string;
      compiler?: LatexCompiler;
      forceFull?: boolean;
      draft?: boolean;
      stopOnFirstError?: boolean;
      jobId?: string;
    },
    signal?: AbortSignal
  ) {
    return apiJson<CompileResult>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/compile`,
      {
        method: 'POST',
        token,
        body: input,
        signal,
      }
    );
  },
  stopCompile(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ ok: boolean; stoppedCount: number }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/compile/stop`,
      { method: 'POST', token }
    );
  },
  clearCache(nodeUrl: string, token: string, projectId: string) {
    return apiJson<{ cleared: boolean }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/cache`,
      { method: 'DELETE', token }
    );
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
  getSnapshot(nodeUrl: string, token: string, projectId: string, snapId: string) {
    return apiJson<{ snapshot: SnapshotRecord }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapId)}`,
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
  restoreSnapshotFile(
    nodeUrl: string,
    token: string,
    projectId: string,
    snapId: string,
    filePath: string
  ) {
    return apiJson<{ restored: boolean }>(
      nodeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapId)}/restore-file`,
      { method: 'POST', token, body: { path: filePath } }
    );
  },
  async uploadBlob(
    nodeUrl: string,
    token: string,
    bytes: Uint8Array,
    projectId?: string
  ): Promise<{ hash: string; size: number }> {
    const u = new URL(`${nodeUrl.replace(/\/+$/, '')}/api/blobs`);
    if (projectId) u.searchParams.set('projectId', projectId);
    const res = await fetch(u.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'Accept-Language': getCurrentLocale(),
      },
      body: bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer,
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
          'Accept-Language': getCurrentLocale(),
        },
        body: zipBytes.buffer.slice(
          zipBytes.byteOffset,
          zipBytes.byteOffset + zipBytes.byteLength
        ) as ArrayBuffer,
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
  blobUrl(
    nodeUrl: string,
    token: string,
    hash: string,
    mime?: string,
    downloadFilename?: string,
    projectId?: string
  ): string {
    const u = new URL(`${nodeUrl.replace(/\/+$/, '')}/api/blobs/${hash}`);
    u.searchParams.set('token', token);
    if (mime) u.searchParams.set('mime', mime);
    if (downloadFilename) u.searchParams.set('download', downloadFilename);
    if (projectId) u.searchParams.set('projectId', projectId);
    return u.toString();
  },
  exportZipUrl(nodeUrl: string, token: string, projectId: string): string {
    const u = new URL(
      `${nodeUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/export.zip`
    );
    u.searchParams.set('token', token);
    return u.toString();
  },
  snapshotZipUrl(nodeUrl: string, token: string, projectId: string, snapId: string): string {
    const u = new URL(
      `${nodeUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapId)}/export.zip`
    );
    u.searchParams.set('token', token);
    return u.toString();
  },
};
