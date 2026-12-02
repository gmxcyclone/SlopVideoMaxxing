import { join } from "node:path";
import { demoShotList, demoStyleProfile } from "@svm/engine/fixtures";
import { capabilities, OUT_DIR, spendCapsFromEnv } from "../env.js";
import { renderVideo } from "../pipeline/render-video.js";
import { shutdownRenderers } from "../render/index.js";
import { kokoro } from "../providers/voice/index.js";

/**
 * Milestone 1 demo: render the hard-coded shot list.
 *   npm run demo -w worker -- --voice kokoro
 *   npm run demo -w worker -- --voice elevenlabs
 *   npm run demo -w worker -- --voice auto   (default)
 */
async function main() {
  const argv = process.argv.slice(2);
  const voiceArg = (argv[argv.indexOf("--voice") + 1] as "auto" | "elevenlabs" | "kokoro" | undefined) ?? "auto";
  const voice = argv.includes("--voice") ? voiceArg : "auto";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = join(OUT_DIR, `demo-${voice}-${stamp}`);

  console.log("capabilities:");
  for (const c of Object.values(capabilities)) console.log(`  ${c.enabled ? "ON " : "OFF"} ${c.label}${c.reason ? ` — ${c.reason}` : ""}`);
  console.log(`voice: ${voice}\nout: ${outDir}\n`);

  let last = "";
  const { report } = await renderVideo({
    shotList: demoShotList,
    profile: demoStyleProfile,
    voice,
    outDir,
    caps: spendCapsFromEnv(0),
    onProgress: (f, m) => {
      const line = `${Math.round(f * 100).toString().padStart(3)}% ${m ?? ""}`;
      if (line !== last) {
        process.stdout.write(line + "\n");
        last = line;
      }
    },
  });

  console.log("\n=== RESULT ===");
  console.log(`file:      ${report.mp4Path}`);
  console.log(`duration:  ${report.durationS.toFixed(2)} s`);
  console.log(`renderer:  ${report.renderer}`);
  console.log(`voice:     ${report.voiceProviders.join(", ")}${report.voiceNote ? ` (note: ${report.voiceNote})` : ""}`);
  console.log(`cost:      $${report.costUsd.toFixed(4)} ${JSON.stringify(report.costByProvider)}`);
  console.log(`elapsed:   ${report.elapsedS} s`);
  if (report.warnings.length) console.log(`warnings:\n  - ${report.warnings.join("\n  - ")}`);
}

main()
  .catch((e) => {
    console.error("\nFAILED:", e instanceof Error ? e.stack ?? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownRenderers();
    await kokoro.shutdown();
  });
