import { capabilities, env } from "./env.js";

/**
 * Queue worker entry point. The pg-boss consumer lands with the database in
 * Milestone 3; until then this prints the capability map and exits with a
 * clear message so nothing pretends to be running.
 */
async function main() {
  console.log("SlopVideoMaxxing worker");
  for (const c of Object.values(capabilities)) console.log(`  ${c.enabled ? "ON " : "OFF"} ${c.label}${c.reason ? ` — ${c.reason}` : ""}`);
  if (!env.DATABASE_URL) {
    console.error("\nDATABASE_URL is not set. The job queue needs Postgres (Supabase). Use `npm run demo -w worker` to render without a database.");
    process.exit(1);
  }
  console.error("\nQueue consumer is not implemented yet (Milestone 3).");
  process.exit(1);
}

main();
