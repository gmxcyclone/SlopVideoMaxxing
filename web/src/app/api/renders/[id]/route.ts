import { cookies } from "next/headers";
import { getBlobStore, getDb, renders } from "@svm/db";
import { eq } from "drizzle-orm";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";
import { env } from "@/lib/server";

/**
 * Same-origin proxy for finished renders. Streams the MP4 from Supabase
 * Storage with Range support so the <video> element can seek and play, and
 * with `?download=1` sets Content-Disposition so the Download link saves a
 * file (browsers ignore the `download` attribute on cross-origin URLs).
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  env();
  const authed = await isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!authed) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const row = await getDb().query.renders.findFirst({ where: eq(renders.id, id) });
  if (!row?.mp4Key || row.status !== "done") return new Response("Render not found", { status: 404 });

  const signed = await getBlobStore().url(row.mp4Key, 600);
  const range = request.headers.get("range");
  const upstream = await fetch(signed, { headers: range ? { range } : {} });
  if (!upstream.ok && upstream.status !== 206) return new Response(`Storage error ${upstream.status}`, { status: 502 });

  const url = new URL(request.url);
  const headers = new Headers();
  headers.set("content-type", "video/mp4");
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "private, max-age=3600");
  for (const h of ["content-length", "content-range"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (url.searchParams.get("download") === "1") {
    headers.set("content-disposition", `attachment; filename="render-${id.slice(0, 8)}.mp4"`);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
