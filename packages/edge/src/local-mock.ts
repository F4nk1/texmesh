import { DatabaseSync } from 'node:sqlite';
import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { EDGE_SCHEMA_SQL, type EdgeSqlAdapter, type SqlParam, type SqlRunResult } from './db-adapter.js';
import { createEdgeApp } from './app.js';

export class NodeSqliteAdapter implements EdgeSqlAdapter {
  public readonly db: DatabaseSync;

  constructor(dbPath: string = ':memory:') {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    this.db.exec(EDGE_SCHEMA_SQL);
  }

  public async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  public async get<T extends Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T | null> {
    const row = this.db.prepare(sql).get(...params) as T | undefined;
    return row ?? null;
  }

  public async all<T extends Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T[]> {
    return this.db.prepare(sql).all(...params) as T[];
  }

  public async run(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
    const res = this.db.prepare(sql).run(...params);
    return { changes: Number(res.changes ?? 0) };
  }

  public close(): void {
    this.db.close();
  }
}

export interface LocalEdgeServerHandle {
  url: string;
  port: number;
  adapter: NodeSqliteAdapter;
  close(): Promise<void>;
}

export async function startLocalEdgeServer(options: {
  port?: number;
  hostname?: string;
  dbPath?: string;
  maxUsers?: number;
  defaultLeaseTtlMs?: number;
} = {}): Promise<LocalEdgeServerHandle> {
  const adapter = new NodeSqliteAdapter(options.dbPath ?? ':memory:');
  const app = createEdgeApp({
    db: adapter,
    maxUsers: options.maxUsers,
    defaultLeaseTtlMs: options.defaultLeaseTtlMs,
  });

  const hostname = options.hostname ?? '127.0.0.1';
  const requestedPort = options.port ?? 0;

  let server!: Server;
  const actualPort = await new Promise<number>((resolve) => {
    server = serve(
      {
        fetch: app.fetch,
        port: requestedPort,
        hostname,
      },
      (info: AddressInfo) => resolve(info.port)
    ) as unknown as Server;
  });

  return {
    url: `http://${hostname}:${actualPort}`,
    port: actualPort,
    adapter,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      adapter.close();
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.EDGE_PORT ?? 8787);
  const dbPath = process.env.EDGE_DB_PATH ?? './data/edge-dev.db';
  const fs = await import('node:fs');
  const path = await import('node:path');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const handle = await startLocalEdgeServer({ port, hostname: '0.0.0.0', dbPath });
  console.log(`[TeXMesh Edge Mock] Escuchando en http://127.0.0.1:${handle.port} (DB: ${dbPath})`);
}
