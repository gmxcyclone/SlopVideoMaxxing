import { config } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Loads the repo-root .env.local then .env into process.env (server side only).
 * Next.js only reads env files from web/, so the shared packages load the root
 * files themselves. Values already present in the environment are never
 * overridden, so hosted deployments keep their dashboard-configured vars.
 */
const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "../../..");

let loaded = false;
export function loadEnv(): NodeJS.ProcessEnv {
  if (!loaded) {
    for (const f of [".env.local", ".env"]) {
      const p = resolve(REPO_ROOT, f);
      if (existsSync(p)) config({ path: p, quiet: true });
    }
    loaded = true;
  }
  return process.env;
}

export function requireEnv(name: string): string {
  const v = loadEnv()[name]?.trim();
  if (!v) throw new Error(`${name} is not set. Add it to .env at the repo root.`);
  return v;
}
