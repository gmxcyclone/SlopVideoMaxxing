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
type Holder = { db: Db | null; raw: ReturnType<typeof postgres> | null };
const g = globalThis as unknown as { __svmDb?: Holder };
const holder: Holder = (g.__svmDb ??= { db: null, raw: null });

export function getDb(): Db {
  if (holder.db) return holder.db;
  holder.raw = postgres(requireEnv("DATABASE_URL"), { ssl: "require", prepare: false, max: 3, idle_timeout: 30, connect_timeout: 20 });
  holder.db = drizzle(holder.raw, { schema });
  return holder.db;
}

export async function closeDb(): Promise<void> {
  await holder.raw?.end();
  holder.raw = null;
  holder.db = null;
}

export { schema };
