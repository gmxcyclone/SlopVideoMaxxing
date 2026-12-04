/**
 * Make one "Did you know" fact video end to end on this machine: idea →
 * narration (with a fact-check pass) → shot list → voice → cinematic render
 * → quality gate. Uses the built-in facts style profile; needs no database.
 *
 *   npm run facts -w worker -- --style maps --topic "how the gyro travelled the world"   (free: maps + Claude-drawn icons)
 *   npm run facts -w worker -- --topic "clouds are heavy" --images placeholder
 *   npm run facts -w worker -- --topic "the British Empire at its largest"
 *   npm run facts -w worker -- --from out/facts-...  [--images placeholder]   (re-use the script, and the shot list if it was made, from an earlier run; --new-shots makes a fresh shot list)
 *
 * Options: --style facts|maps (default facts: AI stills/clips; maps: map-only story with drawn icons, no paid images),
 *          --images higgsfield|placeholder (default: the profile's, higgsfield),
 *          --video higgsfield|none (default higgsfield: each still becomes a 5 s Kling clip; none = camera moves only),
 *          --voice auto|elevenlabs|kokoro (default auto), --no-render.
 * Output: worker/out/facts-<time>/ (working files: script, shot list, voice pieces, clips) and the finished
 * video with voice, music and captions copied to worker/out/videos/<title>-<time>.mp4.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CostTracker, parseStyleProfile, ShotList } from "@svm/engine";
import { factsStyleProfile, mapFactsStyleProfile } from "@svm/engine/fixtures";
import type { Script } from "@svm/db";
import { OUT_DIR, spendCapsFromEnv } from "../env";
import { anthropic } from "../providers/llm/anthropic";
import { artFailure, drawShotListArt, generateFactsIdeas, generateFactsScript, generateFactsShotList, spokenWords } from "../story/facts";
import { renderVideo } from "../pipeline/render-video";
import { shutdownRenderers } from "../render/index";
import { qaTable, type QaReport } from "../qa/index";

const { values } = parseArgs({
  options: {
    topic: { type: "string" },
    style: { type: "string", default: "facts" },
    from: { type: "string" },
    images: { type: "string" },
    video: { type: "string" },
    voice: { type: "string", default: "auto" },
    "no-render": { type: "boolean", default: false },
    "new-shots": { type: "boolean", default: false },
  },
});

async function main() {
  if (!values.topic && !values.from) throw new Error('give --topic "..." (or --from <earlier output folder>)');
  if (values.style !== "facts" && values.style !== "maps") throw new Error("--style must be facts or maps");
  const profile = parseStyleProfile(values.style === "maps" ? mapFactsStyleProfile : factsStyleProfile);
  if (values.images) {
    if (values.images !== "higgsfield" && values.images !== "placeholder") throw new Error("--images must be higgsfield or placeholder");
    profile.cinematic.images = values.images;
  }
  if (values.video) {
    if (values.video !== "higgsfield" && values.video !== "none") throw new Error("--video must be higgsfield or none");
    profile.cinematic.video = values.video;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = values.from ? resolve(values.from) : join(OUT_DIR, `facts-${stamp}`);
  await mkdir(outDir, { recursive: true });
  const cost = new CostTracker(spendCapsFromEnv(0));
  const t0 = Date.now();
  const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s $${cost.totalUsd.toFixed(3)}] ${m}`);
  const save = (name: string, v: unknown) => writeFile(join(outDir, name), JSON.stringify(v, null, 2));
  if (profile.cinematic.visuals === "maps") log(`style: maps with Claude-drawn icons (no paid images)
out: ${outDir}`);
  else log(`images: ${profile.cinematic.images === "placeholder" ? "placeholder cards (free)" : profile.cinematic.imageModel}, clips: ${profile.cinematic.images !== "placeholder" && profile.cinematic.video === "higgsfield" ? profile.cinematic.videoModel : "none"}\nout: ${outDir}`);

  let script: Script;
  let shotList: ShotList;
  const fromShotList = values.from && !values["new-shots"] && existsSync(join(outDir, "shotlist.json"));
  if (values.from) {
    script = JSON.parse(await readFile(join(outDir, "script.json"), "utf8"));
    log(`re-using script "${script.title}"`);
  } else {
    const ideas = await generateFactsIdeas(anthropic, profile, values.topic!, 3, cost);
    await save("ideas.json", ideas);
    for (const [i, idea] of ideas.entries()) log(`idea ${i + 1}: ${idea.title} — ${idea.flaw ?? idea.logline}`);
    script = await generateFactsScript(anthropic, profile, values.topic!, ideas[0], cost);
    await save("script.json", script);
    const n = script.lines.reduce((s, l) => s + spokenWords(l.text).length, 0);
    console.log(`\n--- ${script.title} (${n} words) ---`);
    for (const l of script.lines) console.log(`  ${l.text}`);
    console.log(`\n${script.notes ?? ""}\n`);
  }
  if (fromShotList) {
    shotList = ShotList.parse(JSON.parse(await readFile(join(outDir, "shotlist.json"), "utf8")));
    log(`re-using shot list: ${shotList.scenes.length} scenes`);
  } else {
    shotList = await generateFactsShotList(anthropic, profile, script, cost, { drawArt: false });
    await save("shotlist.json", shotList);
    const shots = shotList.scenes.flatMap((s) => s.shots ?? []);
    const kinds = shots.reduce<Record<string, number>>((m, s) => ((m[s.kind] = (m[s.kind] ?? 0) + 1), m), {});
    log(`shot list: ${shotList.scenes.length} scenes, ${shots.length} shots (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(", ")}), ${shotList.images.length} images, ${shotList.art.length} drawings to make, ${shots.reduce((n, s) => n + s.callouts.length, 0)} callouts`);
  }

  if (shotList.art.some((a) => !a.svg)) {
    log(`drawing ${shotList.art.filter((a) => !a.svg).length} pictures with Claude…`);
    const drawn = await drawShotListArt(anthropic, shotList, cost);
    shotList = drawn.shotList;
    // Saved either way: a re-run with --from redraws only what is missing.
    await save("shotlist.json", shotList);
    if (drawn.failed.length) throw new Error(`${artFailure(drawn)}
Re-run with --from ${outDir} to retry just those.`);
    log("drawings done");
  }

  if (values["no-render"]) return log("stopping before render (--no-render)");

  let last = "";
  const { report } = await renderVideo({
    shotList,
    profile,
    voice: values.voice as "auto" | "elevenlabs" | "kokoro",
    outDir,
    caps: { ...spendCapsFromEnv(0), spentTodayUsd: cost.totalUsd },
    onProgress: (f, m) => {
      const line = `${Math.round(f * 100)}% ${m ?? ""}`;
      if (line !== last && (!/frame \d+\//.test(line) || /frame (\d+)\/\1$/.test(line))) log(line);
      last = line;
    },
  });
  log(`rendered ${report.durationS.toFixed(1)} s, render cost $${report.costUsd.toFixed(3)}, total $${(cost.totalUsd + report.costUsd).toFixed(3)}\n${report.mp4Path}`);
  for (const w of report.warnings) console.log(`  ! ${w}`);
  // One obvious place for finished videos; the run folder keeps the working pieces.
  const videosDir = join(OUT_DIR, "videos");
  await mkdir(videosDir, { recursive: true });
  const slug = script.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "fact-video";
  const finished = join(videosDir, `${slug}-${stamp}.mp4`);
  await copyFile(report.mp4Path, finished);
  console.log(`\nFINISHED VIDEO (voice, music, captions): ${finished}`);
  if (report.qa && "gate" in report.qa) {
    const qa = report.qa as QaReport;
    console.log(`\n${qaTable(qa, "This fact video")}\n\nGate: ${qa.gate.status.toUpperCase()}`);
    for (const r of qa.gate.reasons) console.log(`  - ${r}`);
    console.log(`Contact sheet: ${qa.contactSheet}`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownRenderers().catch(() => {});
  });
