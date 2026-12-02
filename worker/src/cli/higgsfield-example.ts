import { config, higgsfield } from "@higgsfield/client/v2";
import { higgsfieldCredentials } from "@svm/engine";
import { env } from "../env.js";

/**
 * Minimal Higgsfield SDK check: one Seedance 2.5 text-to-video generation.
 *   npm run higgsfield:example -w worker
 *
 * Billable: 5 s of 720p video. The model page lists Seedance 2.5 from
 * $0.1177 per output second (draft/480p) up to $0.6518 (1080p); check the
 * console for the exact charge. Credentials come from HF_CREDENTIALS in
 * .env.local and are never printed.
 *
 * subscribe() with withPolling resolves once the request reaches a terminal
 * status (completed, failed, nsfw, canceled) or the poll window ends.
 */
const MODEL = "bytedance/seedance-2.5/text-to-video";

async function main() {
  const credentials = higgsfieldCredentials(env);
  if (!credentials) {
    console.error("Blocked: HF_CREDENTIALS is not set. Add HF_CREDENTIALS=key-id:key-secret to .env.local (git-ignored) and rerun.");
    process.exit(2);
  }
  config({ credentials });

  const input = { prompt: "A cinematic scene at sunset", duration: 5, resolution: "720p", aspect_ratio: "16:9", output_format: "mp4", generate_audio: true };
  console.log(`Submitting ${MODEL}`, JSON.stringify(input));
  const started = Date.now();

  const res = await higgsfield.subscribe(MODEL, { input, withPolling: true });
  const elapsed = ((Date.now() - started) / 1000).toFixed(0);
  const status = String(res.status);

  switch (status) {
    case "completed": {
      const url = res.video?.url;
      if (!url) {
        console.error(`Request ${res.request_id} reports completed after ${elapsed}s but returned no video URL. Response: ${JSON.stringify(res)}`);
        process.exit(1);
      }
      console.log(`Completed in ${elapsed}s.\nRequest: ${res.request_id}\nVideo URL: ${url}`);
      return;
    }
    case "nsfw":
      console.error(`Request ${res.request_id} was rejected by moderation (nsfw) after ${elapsed}s. Higgsfield refunds the charge. No video was produced.`);
      process.exit(1);
    case "failed":
      console.error(`Request ${res.request_id} failed after ${elapsed}s. Higgsfield refunds the charge. No video was produced.`);
      process.exit(1);
    case "canceled":
    case "cancelled":
      console.error(`Request ${res.request_id} was canceled after ${elapsed}s. No video was produced.`);
      process.exit(1);
    default:
      console.error(`Request ${res.request_id} is still "${status}" after ${elapsed}s (polling window ended). Check ${res.status_url} later. No video URL yet.`);
      process.exit(1);
  }
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  // Never echo credentials even if an error message contains headers.
  console.error("Higgsfield request error:", msg.replace(/Key\s+[^\s:]+:[^\s]+/g, "Key [redacted]"));
  process.exit(1);
});
