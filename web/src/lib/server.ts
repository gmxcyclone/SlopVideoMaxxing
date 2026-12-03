import "server-only";
import { cookies } from "next/headers";
import { computeCapabilities, type Capabilities } from "@svm/engine";
import { loadEnv } from "@svm/db/env";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";

/** Server-side helpers: env loading, auth guard for actions, capability map. */

export function env(): NodeJS.ProcessEnv {
  return loadEnv();
}

export async function assertAuthed(): Promise<void> {
  const ok = await isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!ok) throw new Error("Unauthorized");
}

export function capabilities(): Capabilities {
  return computeCapabilities(env());
}
