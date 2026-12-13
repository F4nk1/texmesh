import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CompileResult,
  LatexCompiler,
  SnapshotFileContent,
  SnapshotMeta,
} from '@texmesh/protocol';

export interface LocalProjectRecord {
  id: string;
  name: string;
  mainFile: string;
  compiler: LatexCompiler;
  updatedAt: number;
}

export interface SnapshotRecord extends SnapshotMeta {
  files: SnapshotFileContent[];
}

export class NodeStore {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS local_projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        main_file TEXT NOT NULL DEFAULT 'main.tex',
        compiler TEXT NOT NULL DEFAULT 'pdflatex',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS yjs_docs (
        project_id TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        state BLOB NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, doc_id)
      );

      CREATE TABLE IF NOT EXISTS snapshots (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        label TEXT NOT NULL,
        author_email TEXT NOT NULL,
        files_json TEXT NOT NULL,
        file_count INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_project ON snapshots(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS compile_results (
        job_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        status TEXT NOT NULL,
        compiler TEXT NOT NULL,
        main_file TEXT NOT NULL,
        executed_on_node_id TEXT NOT NULL,
        delegated INTEGER NOT NULL DEFAULT 0,
        pdf_blob_hash TEXT,
        synctex_blob_hash TEXT,
        log_text TEXT NOT NULL,
        log_truncated INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_compile_project ON compile_results(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS kv_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  // ─── KV METADATA ───────────────────────────────────────────────────────────

  public getMeta(key: string): string | null {
    const row = this.db.prepare(`SELECT value FROM kv_meta WHERE key = ?;`).get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  }

  public setMeta(key: string, value: string): void {
    this.db
      .prepare(`INSERT OR REPLACE INTO kv_meta (key, value) VALUES (?, ?);`)
      .run(key, value);
  }

  // ─── PROYECTOS LOCALES ─────────────────────────────────────────────────────

  public upsertLocalProject(project: LocalProjectRecord): void {
    this.db
      .prepare(
        `INSERT INTO local_projects (id, name, main_file, compiler, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           main_file = excluded.main_file,
           compiler = excluded.compiler,
           updated_at = excluded.updated_at;`
      )
      .run(project.id, project.name, project.mainFile, project.compiler, project.updatedAt);
  }

  public getLocalProject(id: string): LocalProjectRecord | null {
    const row = this.db
      .prepare(`SELECT id, name, main_file, compiler, updated_at FROM local_projects WHERE id = ?;`)
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      mainFile: String(row.main_file),
      compiler: String(row.compiler) as LatexCompiler,
      updatedAt: Number(row.updated_at),
    };
  }

  public listLocalProjects(): LocalProjectRecord[] {
    const rows = this.db
      .prepare(`SELECT id, name, main_file, compiler, updated_at FROM local_projects ORDER BY updated_at DESC;`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      mainFile: String(row.main_file),
      compiler: String(row.compiler) as LatexCompiler,
      updatedAt: Number(row.updated_at),
    }));
  }

  // ─── DOCUMENTOS YJS ────────────────────────────────────────────────────────

  public getYjsState(projectId: string, docId: string): Uint8Array | null {
    const row = this.db
      .prepare(`SELECT state FROM yjs_docs WHERE project_id = ? AND doc_id = ?;`)
      .get(projectId, docId) as { state: Uint8Array } | undefined;
    if (!row || !row.state) return null;
    return new Uint8Array(row.state);
  }

  public saveYjsState(projectId: string, docId: string, state: Uint8Array): void {
    this.db
      .prepare(
        `INSERT INTO yjs_docs (project_id, doc_id, state, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, doc_id) DO UPDATE SET
           state = excluded.state,
           updated_at = excluded.updated_at;`
      )
      .run(projectId, docId, state, Date.now());
  }

  public saveYjsStatesBatch(items: Array<{ projectId: string; docId: string; state: Uint8Array }>): void {
    if (items.length === 0) return;
    const now = Date.now();
    const stmt = this.db.prepare(
      `INSERT INTO yjs_docs (project_id, doc_id, state, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id, doc_id) DO UPDATE SET
         state = excluded.state,
         updated_at = excluded.updated_at;`
    );
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const item of items) {
        stmt.run(item.projectId, item.docId, item.state, now);
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {}
      throw err;
    }
  }

  public listProjectDocIds(projectId: string): string[] {
    const rows = this.db
      .prepare(`SELECT doc_id FROM yjs_docs WHERE project_id = ?;`)
      .all(projectId) as Array<{ doc_id: string }>;
    return rows.map((r) => r.doc_id);
  }

  public listStoredProjectIds(): string[] {
    const rows = this.db
      .prepare(`SELECT DISTINCT project_id FROM yjs_docs;`)
      .all() as Array<{ project_id: string }>;
    return rows.map((r) => r.project_id);
  }

  // ─── SNAPSHOTS (HISTORIAL DE VERSIONES) ────────────────────────────────────

  public saveSnapshot(snap: SnapshotRecord): void {
    this.db
      .prepare(
        `INSERT INTO snapshots (id, project_id, label, author_email, files_json, file_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`
      )
      .run(
        snap.id,
        snap.projectId,
        snap.label,
        snap.authorEmail,
        JSON.stringify(snap.files),
        snap.fileCount,
        snap.createdAt
      );
  }

  public listSnapshots(projectId: string, limit: number = 50): SnapshotMeta[] {
    const rows = this.db
      .prepare(
        `SELECT id, project_id, label, author_email, file_count, created_at
         FROM snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT ?;`
      )
      .all(projectId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      label: String(r.label),
      authorEmail: String(r.author_email),
      fileCount: Number(r.file_count),
      createdAt: Number(r.created_at),
    }));
  }

  public getSnapshot(projectId: string, snapshotId: string): SnapshotRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, project_id, label, author_email, files_json, file_count, created_at
         FROM snapshots WHERE project_id = ? AND id = ?;`
      )
      .get(projectId, snapshotId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      label: String(row.label),
      authorEmail: String(row.author_email),
      fileCount: Number(row.file_count),
      createdAt: Number(row.created_at),
      files: JSON.parse(String(row.files_json)) as SnapshotFileContent[],
    };
  }

  // ─── RESULTADOS DE COMPILACIÓN ─────────────────────────────────────────────

  public saveCompileResult(result: CompileResult): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO compile_results
         (job_id, project_id, status, compiler, main_file, executed_on_node_id, delegated,
          pdf_blob_hash, synctex_blob_hash, log_text, log_truncated, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      )
      .run(
        result.jobId,
        result.projectId,
        result.status,
        result.compiler,
        result.mainFile,
        result.executedOnNodeId,
        result.delegated ? 1 : 0,
        result.pdfBlobHash ?? null,
        result.synctexBlobHash ?? null,
        result.logText,
        result.logTruncated ? 1 : 0,
        result.durationMs,
        result.createdAt
      );
  }

  public getLatestCompileResult(projectId: string): CompileResult | null {
    const row = this.db
      .prepare(
        `SELECT * FROM compile_results WHERE project_id = ? ORDER BY created_at DESC LIMIT 1;`
      )
      .get(projectId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      jobId: String(row.job_id),
      projectId: String(row.project_id),
      status: String(row.status) as 'success' | 'error',
      compiler: String(row.compiler) as LatexCompiler,
      mainFile: String(row.main_file),
      executedOnNodeId: String(row.executed_on_node_id),
      delegated: Number(row.delegated) === 1,
      pdfBlobHash: row.pdf_blob_hash ? String(row.pdf_blob_hash) : undefined,
      synctexBlobHash: row.synctex_blob_hash ? String(row.synctex_blob_hash) : undefined,
      logText: String(row.log_text),
      logTruncated: Number(row.log_truncated) === 1,
      durationMs: Number(row.duration_ms),
      createdAt: Number(row.created_at),
    };
  }

  public close(): void {
    this.db.close();
  }
}
