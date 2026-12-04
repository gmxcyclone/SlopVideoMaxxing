/**
 * One paid Higgsfield text-to-image call, to check the account and a model.
 *   npx tsx src/cli/hf-still-test.ts <model> <outDir>
 */
import { CostTracker, parseStyleProfile } from "@svm/engine";
import { factsStyleProfile } from "@svm/engine/fixtures";
import { HiggsfieldStills } from "../render/cinematic/images";
import { env } from "../env";

const profile = parseStyleProfile(factsStyleProfile);
const cost = new CostTracker({ perVideoUsd: 0.5, perDayUsd: 5, spentTodayUsd: 0 });
const prompt = `A First World War British tank crossing a muddy battlefield with a soldier in a steel helmet crouching behind sandbags in the foreground. ${profile.cinematic.stylePrompt}`;
const started = Date.now();
new HiggsfieldStills(env)
  .generate({ prompt, model: process.argv[2] ?? profile.cinematic.imageModel }, process.argv[3] ?? "out/hf-test", cost)
  .then((r) => console.log(`ok in ${((Date.now() - started) / 1000).toFixed(0)}s: ${r.path} $${cost.totalUsd}`))
  .catch((e) => {
    console.error("FAILED:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
