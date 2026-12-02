import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { requireEnv } from "./env";

export type Db = PostgresJsDatabase<typeof schema>;

let db: Db | null = null;
let raw: ReturnType<typeof postgres> | null = null;

/** Lazy singleton. Supabase's session pooler needs prepare=false. */
export function getDb(): Db {
  if (db) return db;
  raw = postgres(requireEnv("DATABASE_URL"), { ssl: "require", prepare: false, max: 5, connect_timeout: 20 });
  db = drizzle(raw, { schema });
  return db;
}

export async function closeDb(): Promise<void> {
  await raw?.end();
  raw = null;
  db = null;
}

export { schema };
