import fs from "node:fs";
import path from "node:path";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  close?(): Promise<void>;
}

// Kept on globalThis so Next.js hot reloads in development reuse one connection.
const holder = globalThis as unknown as { __chasingPacesDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  return (holder.__chasingPacesDb ??= connect());
}

export function setDbForTests(db: Db | undefined) {
  holder.__chasingPacesDb = db ? Promise.resolve(db) : undefined;
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 5 });
    return {
      query: async <T,>(text: string, params?: unknown[]) => (await pool.query(text, params)).rows as T[],
    };
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL is not set");
  }
  // Local development without a database server: Postgres embedded in the Node process.
  return createEmbeddedDb(path.join(process.cwd(), ".data", "pglite"));
}

export async function createEmbeddedDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pglite = new PGlite(dataDir);
  await pglite.exec(fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"));
  return {
    query: async <T,>(text: string, params?: unknown[]) => (await pglite.query(text, params)).rows as T[],
    close: () => pglite.close(),
  };
}
