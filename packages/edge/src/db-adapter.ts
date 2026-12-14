/**
 * Adaptador SQL mínimo común entre Cloudflare D1 (producción) y node:sqlite (desarrollo/tests).
 */

export type SqlParam = string | number | null;

export interface SqlRunResult {
  changes: number;
}

export interface EdgeSqlAdapter {
  exec(sql: string): Promise<void>;
  get<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  all<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  run(sql: string, params?: SqlParam[]): Promise<SqlRunResult>;
}

export class D1SqlAdapter implements EdgeSqlAdapter {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  public async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  public async get<T extends Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const bound = params.length > 0 ? stmt.bind(...params) : stmt;
    const row = await bound.first<T>();
    return row ?? null;
  }

  public async all<T extends Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const bound = params.length > 0 ? stmt.bind(...params) : stmt;
    const res = await bound.all<T>();
    return res.results ?? [];
  }

  public async run(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
    const stmt = this.db.prepare(sql);
    const bound = params.length > 0 ? stmt.bind(...params) : stmt;
    const res = await bound.run();
    return { changes: res.meta?.changes ?? 0 };
  }
}

export const EDGE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS kv_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  alias TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  can_be_host INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id),
  main_file TEXT NOT NULL DEFAULT 'main.tex',
  compiler TEXT NOT NULL DEFAULT 'pdflatex',
  members_only_replication INTEGER NOT NULL DEFAULT 0,
  trashed_at INTEGER DEFAULT NULL,
  last_updated_by TEXT DEFAULT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('OWNER', 'EDITOR', 'VIEWER')),
  archived INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('REGISTER', 'PROJECT')),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  role TEXT CHECK(role IN ('EDITOR', 'VIEWER')),
  created_by TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 5,
  uses_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS node_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER DEFAULT NULL,
  revoked_at INTEGER DEFAULT NULL
);
CREATE TABLE IF NOT EXISTS user_tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#138a07',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS project_tags (
  tag_id TEXT NOT NULL REFERENCES user_tags(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (tag_id, project_id)
);
CREATE TABLE IF NOT EXISTS nodes (
  node_id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  public_url TEXT NOT NULL,
  can_lead INTEGER NOT NULL DEFAULT 1,
  share_compiler INTEGER NOT NULL DEFAULT 0,
  has_texlive INTEGER NOT NULL DEFAULT 0,
  active_jobs INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS leader_lease (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  leader_node_id TEXT,
  leader_url TEXT,
  term INTEGER NOT NULL DEFAULT 0,
  lease_expires_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO leader_lease (id, leader_node_id, leader_url, term, lease_expires_at)
VALUES (1, NULL, NULL, 0, 0);
`;
