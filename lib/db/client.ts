// Database client. Production: Neon Postgres over WebSockets (real transactions + SELECT … FOR UPDATE).
// Local dev and tests: PGlite (Postgres in-process). Same Drizzle schema for both.

import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { DDL } from "./ddl.generated";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Exec = DB | Tx;

const g = globalThis as unknown as { __glowDb?: Promise<DB>; __glowDbUrl?: string };

async function connect(url: string): Promise<DB> {
  if (url.startsWith("pglite:") || url === "memory") {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const path = url.replace(/^pglite:(\/\/)?/, "");
    const client = !path || path === "memory" ? new PGlite() : new PGlite(path);
    return drizzle({ client, schema }) as unknown as DB;
  }
  const { Pool, neonConfig } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-serverless");
  if (typeof WebSocket === "undefined") {
    const ws = (await import("ws")).default;
    neonConfig.webSocketConstructor = ws;
  }
  const pool = new Pool({ connectionString: url, max: 5 });
  return drizzle({ client: pool, schema }) as unknown as DB;
}

export async function bootstrap(db: DB): Promise<void> {
  for (const stmt of DDL) await db.execute(sql.raw(stmt));
  await seed(db);
  const { runDataMigrations } = await import("./migrations");
  await runDataMigrations(db);
}

async function seed(db: DB): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.brandProfile)
    .values({
      id: "brand-default",
      name: "Glowleaf",
      senderName: "The Glowleaf Partnerships Team",
      signature: "Warm regards,\nThe Glowleaf Partnerships Team\nGlowleaf Skincare, Mumbai",
      timezone: "Asia/Kolkata",
      isActive: true,
    })
    .onConflictDoNothing();
  const { DEFAULT_SETTINGS } = await import("../settings-defaults");
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.insert(schema.settings).values({ key, value, updatedAt: now }).onConflictDoNothing();
  }
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url) return url;
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Add the Neon connection string in Vercel → Settings → Environment Variables.");
  return "pglite://./.pglite";
}

export function getDb(): Promise<DB> {
  const url = databaseUrl();
  if (!g.__glowDb || g.__glowDbUrl !== url) {
    g.__glowDbUrl = url;
    g.__glowDb = (async () => {
      const db = await connect(url);
      await bootstrap(db);
      return db;
    })();
    g.__glowDb.catch(() => {
      g.__glowDb = undefined;
    });
  }
  return g.__glowDb;
}

/** Isolated in-memory database (tests and the live /evals self-test). Never touches production data. */
export async function createMemoryDb(): Promise<DB> {
  const db = await connect("memory");
  await bootstrap(db);
  return db;
}
