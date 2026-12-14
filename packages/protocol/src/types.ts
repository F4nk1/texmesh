/**
 * Contratos de dominio y API compartidos entre Edge (Cloudflare Worker + D1),
 * Node (servidor unificado Líder/Réplica/Worker) y Web (SPA React + CodeMirror 6).
 */

export type PeerRole = 'OWNER' | 'EDITOR' | 'VIEWER';

export type LatexCompiler = 'pdflatex' | 'xelatex' | 'lualatex';

export type NodeRole = 'LEADER' | 'REPLICA' | 'OFFLINE';

export type AuthTokenType = 'user_session' | 'project_access' | 'node_host' | 'worker_job';

export type UiLocale = 'es' | 'en';

export interface UserProfile {
  id: string;
  email: string;
  alias: string;
  isAdmin: boolean;
  canBeHost: boolean;
  createdAt: number;
}

export interface ProjectTag {
  id: string;
  name: string;
  color: string;
  projectIds: string[];
  createdAt: number;
}

export interface NodeHostTokenRecord {
  id: string;
  userId: string;
  label: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  ownerId: string;
  ownerAlias?: string;
  lastUpdatedBy?: string;
  mainFile: string;
  compiler: LatexCompiler;
  membersOnlyReplication: boolean;
  archived?: boolean;
  trashed?: boolean;
  trashedAt?: number | null;
  tagIds?: string[];
  role: PeerRole;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectMemberInfo {
  projectId: string;
  userId: string;
  email: string;
  alias: string;
  role: PeerRole;
  updatedAt: number;
}

export interface InviteRecord {
  code: string;
  kind: 'REGISTER' | 'PROJECT';
  projectId?: string;
  role?: 'EDITOR' | 'VIEWER';
  createdBy: string;
  expiresAt: number;
  maxUses: number;
  usesCount: number;
}

export interface AuthJwtClaims {
  sub: string;
  email: string;
  alias: string;
  isAdmin: boolean;
  canBeHost: boolean;
  /** Tipo explícito de token para aislar sesiones de cuenta, acceso a proyecto, nodos host y jobs */
  tokenType?: AuthTokenType;
  /** Identificador único opcional (p. ej. para revocación de tokens de nodo) */
  jti?: string;
  /** Mapa opcional de permisos de proyecto incluidos en tokens de proyecto */
  projects?: Record<string, PeerRole>;
  iat: number;
  exp: number;
  iss: string;
}

export interface NodeDescriptor {
  nodeId: string;
  ownerUserId: string;
  publicUrl: string;
  canLead: boolean;
  shareCompiler: boolean;
  hasTexlive: boolean;
  activeJobs: number;
  lastSeenAt: number;
}

export interface LeaderInfo {
  leaderNodeId: string | null;
  leaderUrl: string | null;
  term: number;
  leaseExpiresAt: number;
  activeNodesCount: number;
  compileWorkersCount: number;
  serverTime: number;
}

export interface HeartbeatRequest {
  nodeId: string;
  publicUrl: string;
  canLead: boolean;
  shareCompiler: boolean;
  hasTexlive: boolean;
  activeJobs: number;
  leaseTtlMs?: number;
}

export interface HeartbeatResponse {
  ok: boolean;
  isLeader: boolean;
  leader: LeaderInfo;
}

/**
 * Entrada en el manifestDoc (Nivel 1 de Yjs).
 * Indexado por fileId (UUID inmutable) para evitar conflictos al renombrar offline.
 */
export interface ProjectManifestEntry {
  fileId: string;
  path: string;
  kind: 'doc' | 'blob' | 'folder';
  docId?: string;
  blobHash?: string;
  mimeType?: string;
  size?: number;
  updatedAt: number;
}

/**
 * Hilo de comentarios anclado a un documento usando Y.RelativePosition codificado en base64.
 */
export interface CommentMessage {
  id: string;
  authorId: string;
  authorAlias: string;
  body: string;
  createdAt: number;
  editedAt?: number;
}

export interface CommentThread {
  id: string;
  docId: string;
  filePath?: string;
  anchorFromB64: string;
  anchorToB64: string;
  quotedText: string;
  resolved: boolean;
  createdAt: number;
  messages: CommentMessage[];
}

export interface SnapshotMeta {
  id: string;
  projectId: string;
  label: string;
  authorEmail: string;
  createdAt: number;
  fileCount: number;
  auto?: boolean;
}

export interface SnapshotFileContent {
  path: string;
  kind: 'doc' | 'blob' | 'folder';
  content?: string;
  blobHash?: string;
}

export interface CompileOutputFile {
  name: string;
  path: string;
  blobHash: string;
  size: number;
  mimeType: string;
}

export interface CompileRequest {
  projectId: string;
  mainFile?: string;
  compiler?: LatexCompiler;
  forceFull?: boolean;
  draft?: boolean;
  stopOnFirstError?: boolean;
  jobId?: string;
}

export interface CompileResult {
  jobId: string;
  projectId: string;
  status: 'success' | 'error';
  stopped?: boolean;
  compiler: LatexCompiler;
  mainFile: string;
  executedOnNodeId: string;
  delegated: boolean;
  pdfBlobHash?: string;
  synctexBlobHash?: string;
  outputFiles?: CompileOutputFile[];
  logText: string;
  logTruncated: boolean;
  durationMs: number;
  createdAt: number;
}

export interface SynctexForwardBox {
  page: number;
  h: number;
  v: number;
  width: number;
  height: number;
}

export interface SynctexInverseLocation {
  file: string;
  line: number;
  column: number;
}

export interface WorkerJobPayload {
  jobId: string;
  projectId: string;
  mainFile: string;
  compiler: LatexCompiler;
  forceFull: boolean;
  draft?: boolean;
  stopOnFirstError?: boolean;
  /** Documentos de texto (path -> contenido UTF-8) */
  docs: Record<string, string>;
  /** Mapa path -> sha256 para binarios requeridos */
  blobs: Record<string, string>;
  /** URL base del Líder para descargar blobs faltantes por HTTP */
  leaderBaseUrl: string;
  /** Token temporal para descargar/subir blobs durante este job */
  jobToken: string;
}

export interface WorkerJobResult {
  jobId: string;
  status: 'success' | 'error';
  stopped?: boolean;
  pdfBlobHash?: string;
  synctexBlobHash?: string;
  outputFiles?: CompileOutputFile[];
  logText: string;
  logTruncated: boolean;
  durationMs: number;
}

export function canEditRole(role: PeerRole | undefined): boolean {
  return role === 'OWNER' || role === 'EDITOR';
}
