import { cookies } from "next/headers";
import { getBlobStore, getDb, renders } from "@svm/db";
import { eq } from "drizzle-orm";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";
import { env } from "@/lib/server";

/** Same-origin proxy for a render's quality-gate contact sheet (PNG in private storage). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  env();
  const authed = await isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!authed) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const row = await getDb().query.renders.findFirst({ where: eq(renders.id, id) });
  const key = (row?.report as { qa?: { contactSheetKey?: string } } | null)?.qa?.contactSheetKey;
  if (!key) return new Response("No contact sheet for this render", { status: 404 });

  const upstream = await fetch(await getBlobStore().url(key, 600));
  if (!upstream.ok) return new Response(`Storage error ${upstream.status}`, { status: 502 });
  return new Response(upstream.body, { headers: { "content-type": "image/png", "cache-control": "private, max-age=3600" } });
}
