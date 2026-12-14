import type { EdgeSqlAdapter } from '../db-adapter.js';

/**
 * Creates a resilient idempotent migration runner for Cloudflare D1 / local SQLite.
 * Clears the cached promise on transient errors so a single D1 glitch never poisons the Worker isolate.
 */
export function createMigrationRunner(db: EdgeSqlAdapter): () => Promise<void> {
  let completed = false;
  let inFlight: Promise<void> | null = null;

  return async function ensureMigrations(): Promise<void> {
    if (completed) return;
    if (inFlight) return await inFlight;

    inFlight = (async () => {
      await db.run(
        `CREATE TABLE IF NOT EXISTS node_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          last_used_at INTEGER DEFAULT NULL,
          revoked_at INTEGER DEFAULT NULL
        );`
      );
      await db.run(
        `CREATE TABLE IF NOT EXISTS user_tags (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#138a07',
          created_at INTEGER NOT NULL
        );`
      );
      await db.run(
        `CREATE TABLE IF NOT EXISTS project_tags (
          tag_id TEXT NOT NULL REFERENCES user_tags(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          PRIMARY KEY (tag_id, project_id)
        );`
      );
      for (const alterSql of [
        `ALTER TABLE projects ADD COLUMN trashed_at INTEGER DEFAULT NULL;`,
        `ALTER TABLE projects ADD COLUMN last_updated_by TEXT DEFAULT NULL;`,
        `ALTER TABLE project_members ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`,
      ]) {
        try {
          await db.run(alterSql);
        } catch {
          // Column already exists on fresh or migrated databases
        }
      }
      completed = true;
    })();

    try {
      await inFlight;
    } finally {
      inFlight = null;
    }
  };
}
