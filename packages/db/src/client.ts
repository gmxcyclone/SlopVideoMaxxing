import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { requireEnv } from "./env";

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * Lazy singleton kept on globalThis so Next.js dev hot-reloads reuse the same
 * pool instead of leaking one per reload (Supabase's session pooler allows
 * 15 clients in total). prepare=false is required by the pooler.
 */
// Only the raw pool is shared globally. The Drizzle wrapper is per module
// instance so a hot reload that changes the schema (new tables) takes effect.
type Holder = { raw: ReturnType<typeof postgres> | null };
const g = globalThis as unknown as { __svmPg?: Holder };
const holder: Holder = (g.__svmPg ??= { raw: null });
let db: Db | null = null;

export function getDb(): Db {
  if (db) return db;
  holder.raw ??= postgres(requireEnv("DATABASE_URL"), { ssl: "require", prepare: false, max: 3, idle_timeout: 30, connect_timeout: 20 });
  db = drizzle(holder.raw, { schema });
  return db;
}

export async function closeDb(): Promise<void> {
  await holder.raw?.end();
  holder.raw = null;
  db = null;
}

export { schema };
