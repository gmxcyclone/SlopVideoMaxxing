/**
 * Download the Whisper small.en model the transcript check uses (~640 MB, once).
 *   npm run qa:setup -w worker
 */
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execa } from "execa";
import { ASR_MODEL_URL, asrModelDir, asrStatus } from "../qa/transcript";

if (asrStatus().configured) {
  console.log(`Whisper model already installed at ${asrModelDir()}`);
} else {
  const parent = dirname(asrModelDir());
  await mkdir(parent, { recursive: true });
  const archive = join(parent, "model.tar.bz2");
  console.log(`downloading ${ASR_MODEL_URL}`);
  const res = await fetch(ASR_MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(archive));
  console.log("unpacking");
  await execa("tar", ["-xjf", archive, "-C", parent]);
  await rm(archive, { force: true });
  const st = asrStatus();
  if (!st.configured) throw new Error(st.reason);
  console.log(`installed at ${asrModelDir()}`);
}
