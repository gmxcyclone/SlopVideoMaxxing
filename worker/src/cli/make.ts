/**
 * Make one video end to end on this machine: ideas → script (with self-check)
 * → shot list → render → quality gate. Reads the style profile and cast from
 * the database but writes nothing to it and never touches the job queue, so it
 * is safe while another machine's worker is running.
 *
 *   npm run make -w worker -- --profile RaketSack --format skit --topic "my phone battery" [--cast "Nigar,Hardik,Mummy"]
 *   npm run make -w worker -- --profile RaketSack --format storytime --topic "..." --no-render
 *
 *   npm run make -w worker -- --profile RaketSack --from out/make-skit-...   (render a script and shot list made earlier)
 *
 * Options: --voice auto|elevenlabs|kokoro (default auto), --ideas N (default 3; the first idea is used).
 * Output: worker/out/make-<format>-<time>/ (ideas.json, script.json, shotlist.json, final.mp4, qa.json, contact.png).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CostTracker, parseStyleProfile, ShotList } from "@svm/engine";
import type { Script } from "@svm/db";
import { closeDb, listCharacters, listProfiles } from "@svm/db";
import { OUT_DIR, spendCapsFromEnv } from "../env";
import { anthropic } from "../providers/llm/anthropic";
import {
  generateIdeas,
  generateScript,
  generateShotList,
} from "../story/generate";
import { resolveFormat, type VideoFormat } from "../story/formats";
import { renderVideo } from "../pipeline/render-video";
import { shutdownRenderers } from "../render/index";
import { qaTable, type QaReport } from "../qa/index";

const { values } = parseArgs({
  options: {
    profile: { type: "string" },
    topic: { type: "string" },
    format: { type: "string" },
    cast: { type: "string" },
    voice: { type: "string", default: "auto" },
    ideas: { type: "string", default: "3" },
    from: { type: "string" },
    "no-render": { type: "boolean", default: false },
  },
});

async function main() {
  if (!values.profile || (!values.topic && !values.from))
    throw new Error(
      'give --profile <name or part of it> and --topic "..." (or --from <earlier output folder>)',
    );
  const profiles = await listProfiles();
  const row = profiles.find((p) =>
    p.name.toLowerCase().includes(values.profile!.toLowerCase()),
  );
  if (!row)
    throw new Error(
      `no style profile matches "${values.profile}". Profiles: ${profiles.map((p) => p.name).join(" | ")}`,
    );
  const profile = parseStyleProfile(row.profile);
  const format = resolveFormat(
    profile,
    (values.format as VideoFormat | undefined) ?? null,
  );

  const castNames = (values.cast ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const catalogue = castNames.length ? await listCharacters() : [];
  const cast = castNames.map((n) => {
    const c = catalogue.find((r) => r.name.toLowerCase() === n.toLowerCase());
    if (!c) throw new Error(`no catalogue character named "${n}"`);
    return c.character;
  });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = values.from
    ? resolve(values.from)
    : join(OUT_DIR, `make-${format}-${stamp}`);
  await mkdir(outDir, { recursive: true });
  const cost = new CostTracker(spendCapsFromEnv(0));
  const save = (name: string, v: unknown) =>
    writeFile(join(outDir, name), JSON.stringify(v, null, 2));
  const log = (m: string) =>
    console.log(
      `[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s $${cost.totalUsd.toFixed(3)}] ${m}`,
    );
  const t0 = Date.now();

  log(
    `profile "${row.name}", format ${format}, cast ${cast.map((c) => c.name).join(", ") || "(invented)"}\nout: ${outDir}`,
  );

  let script: Script;
  let shotList: ShotList;
  if (values.from) {
    script = JSON.parse(await readFile(join(outDir, "script.json"), "utf8"));
    shotList = ShotList.parse(
      JSON.parse(await readFile(join(outDir, "shotlist.json"), "utf8")),
    );
    log(`re-using ${script.title}: ${shotList.scenes.length} scenes`);
  } else {
    const ideas = await generateIdeas(
      anthropic,
      profile,
      values.topic!,
      Number(values.ideas),
      cost,
      format,
    );
    await save("ideas.json", ideas);
    for (const [i, idea] of ideas.entries())
      log(`idea ${i + 1}: ${idea.title} — ${idea.pitch ?? idea.logline}`);

    script = await generateScript(
      anthropic,
      profile,
      values.topic!,
      ideas[0],
      cost,
      cast,
      format,
    );
    await save("script.json", script);
    for (const c of script.selfCheck ?? []) {
      log(
        `self-check draft ${c.draft}: ${c.passed ? "PASS" : "FAIL"} (${c.words}/${c.targetWords} words)`,
      );
      for (const k of c.checks)
        console.log(
          `      ${k.pass ? "✓" : "✗"} ${k.beat}: ${k.evidence.slice(0, 140)}`,
        );
    }
    console.log(
      `\n--- ${script.title} (catchphrase: ${script.catchphrase ?? "?"}) ---`,
    );
    for (const l of script.lines)
      console.log(`${l.characterId.padEnd(10)} ${l.text}`);
    console.log("");

    shotList = await generateShotList(anthropic, profile, script, cost);
    await save("shotlist.json", shotList);
    log(
      `shot list: ${shotList.scenes.length} scenes, sets ${[...new Set(shotList.scenes.map((s) => s.set))].join(", ")}`,
    );
  }

  if (values["no-render"]) {
    log("stopping before render (--no-render)");
    return;
  }

  let last = "";
  const { report } = await renderVideo({
    shotList,
    profile,
    voice: values.voice as "auto" | "elevenlabs" | "kokoro",
    outDir,
    caps: { ...spendCapsFromEnv(0), spentTodayUsd: cost.totalUsd },
    onProgress: (f, m) => {
      const line = `${Math.round(f * 100)}% ${m ?? ""}`;
      if (
        line !== last &&
        (!/frame \d+\//.test(line) || /frame (\d+)\/\1$/.test(line))
      )
        log(line);
      last = line;
    },
  });
  const total = cost.totalUsd + report.costUsd;
  log(
    `rendered ${report.durationS.toFixed(1)}s, render cost $${report.costUsd.toFixed(3)}, total $${total.toFixed(3)}`,
  );
  for (const w of report.warnings) console.log(`  ! ${w}`);
  if (report.qa && "gate" in report.qa) {
    const qa = report.qa as QaReport;
    console.log(
      `\n${qaTable(qa, `This ${format}`)}\n\nGate: ${qa.gate.status.toUpperCase()}`,
    );
    for (const r of qa.gate.reasons) console.log(`  - ${r}`);
    for (const w of qa.gate.warnings) console.log(`  ! ${w}`);
    console.log(`Contact sheet: ${qa.contactSheet}`);
  } else if (report.qa)
    console.log(
      `quality check crashed: ${(report.qa as { error: string }).error}`,
    );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownRenderers().catch(() => {});
    await closeDb();
  });
