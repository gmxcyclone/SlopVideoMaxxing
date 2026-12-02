import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFile, writeFile } from "node:fs/promises";
import WebSocket from "ws";
import type { BlobStore } from "@svm/engine";
import { loadEnv } from "./env";

/**
 * Supabase Storage behind the BlobStore interface. One private bucket; keys
 * are paths like renders/<projectId>/<renderId>.mp4. URLs are signed.
 */
export const BUCKET = "svm";

export class SupabaseBlobStore implements BlobStore {
  readonly id = "supabase";
  private client: SupabaseClient | null = null;

  private get sb(): SupabaseClient {
    if (this.client) return this.client;
    const env = loadEnv();
    const url = env.SUPABASE_URL?.trim();
    const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set.");
    // Node 20 has no global WebSocket; supabase-js's realtime client needs one even though we only use Storage.
    this.client = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: WebSocket as unknown as typeof globalThis.WebSocket } });
    return this.client;
  }

  async ensureBucket(): Promise<void> {
    const { data } = await this.sb.storage.getBucket(BUCKET);
    if (data) return;
    const { error } = await this.sb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: "50MB" });
    if (error && !/already exists/i.test(error.message)) throw new Error(`createBucket: ${error.message}`);
  }

  async put(key: string, localPath: string, contentType: string): Promise<{ key: string; url: string }> {
    const body = await readFile(localPath);
    const { error } = await this.sb.storage.from(BUCKET).upload(key, body, { contentType, upsert: true });
    if (error) throw new Error(`storage upload ${key}: ${error.message}`);
    return { key, url: await this.url(key) };
  }

  async get(key: string, localPath: string): Promise<string> {
    const { data, error } = await this.sb.storage.from(BUCKET).download(key);
    if (error || !data) throw new Error(`storage download ${key}: ${error?.message}`);
    await writeFile(localPath, Buffer.from(await data.arrayBuffer()));
    return localPath;
  }

  /** Signed URL valid for one hour. */
  async url(key: string, expiresInS = 3600): Promise<string> {
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(key, expiresInS);
    if (error || !data) throw new Error(`storage sign ${key}: ${error?.message}`);
    return data.signedUrl;
  }

  async delete(key: string): Promise<void> {
    const { error } = await this.sb.storage.from(BUCKET).remove([key]);
    if (error) throw new Error(`storage delete ${key}: ${error.message}`);
  }
}

let store: SupabaseBlobStore | null = null;
export function getBlobStore(): SupabaseBlobStore {
  return (store ??= new SupabaseBlobStore());
}
