import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { requireEnv } from "./env";

/**
 * Minimal forward-only SQL migrations. Each file in ./migrations runs once,
 * recorded in schema_migrations. Run with `npm run migrate -w @svm/db`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(here, "../migrations");

export async function migrate(log: (s: string) => void = console.log): Promise<string[]> {
  const sql = postgres(requireEnv("DATABASE_URL"), { ssl: "require", max: 1, connect_timeout: 20, onnotice: () => {} });
  const applied: string[] = [];
  try {
    await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name as string));
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const body = await readFile(join(MIGRATIONS_DIR, f), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into schema_migrations (name) values (${f})`;
      });
      applied.push(f);
      log(`applied ${f}`);
    }
    if (!applied.length) log("no pending migrations");
  } finally {
    await sql.end();
  }
  return applied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  migrate().catch((e) => {
    console.error("migration failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
