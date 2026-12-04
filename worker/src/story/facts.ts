import { ShotList, type CostTracker, type LLMProvider, type ShotList as ShotListT, type StyleProfile } from "@svm/engine";
import type { Script } from "@svm/db";
import { countryNames, resolveCountries } from "../render/cinematic/geo";
import { drawArt } from "./art";
import type { Idea } from "./generate";

/**
 * "Did you know" fact videos for the cinematic renderer: one narrator, true
 * facts, a cut every ~2 s between AI stills, real maps and title cards, with
 * callout labels on the things the narration names.
 *
 * Kept apart from formats.ts (the character-driven formats): nothing here
 * stages characters on sets.
 */

/** A documentary narrator reads faster than dialogue. */
export const FACTS_WORDS_PER_SECOND = 2.5;

/** Map videos: the whole story is told on maps with drawn icons (free), no AI images. */
export function isMaps(profile: StyleProfile): boolean {
  return profile.cinematic.visuals === "maps";
}

export function factsTargetWords(profile: StyleProfile): number {
  const { min, max } = profile.structure.lengthS;
  return Math.round(((min + max) / 2) * FACTS_WORDS_PER_SECOND);
}

/** Words as the caption and shot timing see them: audio tags removed, split on spaces. */
export function spokenWords(text: string): string[] {
  return text.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean);
}

const FACT_RULES = `Accuracy rules (non-negotiable):
- Every claim must be well established and true. Never invent numbers, dates, quotes, studies or names.
- Round numbers are said as "about" or "over". If you are not sure of a fact, or experts disagree, leave it out.
- History is told neutrally and plainly, including its harms; no glorifying, no politics of today, no claims about living people or brands.
- No medical, legal or financial advice.`;

const SCRIPT_BEATS = `Beats, in order:
1. hook: the first line opens with "Did you know" (or a sharper variant) and the single most surprising fact, ≤ 16 words.
2. question: the next line turns it into the question the video answers ("So how does a cloud that heavy just float?").
3. fact ladder: 3 to 5 facts, each bigger or more surprising than the last, said as real numbers.
4. comparisons: at least two comparisons to everyday things so the viewer feels the scale ("about as heavy as 100 elephants").
5. answer: one clear line that answers the question.
6. last surprise: the final line is one more surprising fact or a twist on the hook. No "follow for more", no "tag a friend".`;

const STYLE_RULES = `Writing rules:
- One sentence per line, 6–16 words. Short, spoken, confident. Second person ("you") is fine.
- Every line names something that can be shown: an object, a place, a number of things, a person doing something. No abstract summaries.
- Write numbers the way they are said ("about one point one million pounds", "five hundred tonnes"), so the voice reads them right.
- No audio tags, no stage directions, no emojis.`;

function narrator(profile: StyleProfile): ShotListT["characters"][number] {
  return {
    id: "narrator",
    name: "Narrator",
    look: { age: "adult", skin: "#c58c62", hair: { style: "short", color: "#2b1b10", volume: 1 }, outfit: { top: "shirt", topColor: "#2f3b4c", hat: "none", hatColors: [], glasses: false }, build: { scale: 1, headScale: 1, bodyWidth: 1, legLength: 1 } },
    voice: { provider: "auto", voiceId: {}, traits: profile.audio.narratorTraits },
  };
}

export async function generateFactsIdeas(llm: LLMProvider, profile: StyleProfile, topic: string, n: number, cost: CostTracker): Promise<Idea[]> {
  const system = `You are the head writer of a viral "Did you know" shorts channel: true facts, told fast, with visuals for every sentence.\n${FACT_RULES}`;
  const user = `Give ${n} distinct video ideas on the topic "${topic}" for ${profile.structure.lengthS.min}–${profile.structure.lengthS.max} second vertical videos.
Each idea is one specific question a viewer would stop scrolling for (not a broad subject) plus a ladder of true facts that answer it.
Return JSON: [{"title" ≤ 8 words, "pitch": the one fact a viewer would repeat to a friend, "flaw": the question the video answers ≤ 14 words, "escalation": the fact ladder in order ≤ 35 words, "logline" ≤ 30 words, "hook": the exact first line starting with "Did you know" ≤ 16 words, "twist": the last surprising fact ≤ 20 words}]`;
  const ideas = await llm.completeJson<Idea[]>({ system, messages: [{ role: "user", content: user }], maxTokens: 2500, tier: "writer" }, cost);
  if (!Array.isArray(ideas) || !ideas.length) throw new Error("LLM returned no ideas");
  const str = (v: unknown) => (v == null ? undefined : String(v));
  return ideas.slice(0, n).map((i) => ({ title: String(i.title ?? ""), logline: String(i.logline ?? ""), hook: String(i.hook ?? ""), twist: String(i.twist ?? ""), pitch: str(i.pitch), flaw: str(i.flaw), escalation: str(i.escalation) }));
}

interface RawFactsScript {
  title?: string;
  hook?: string;
  beats?: string[];
  lines?: Array<{ text?: string } | string>;
  facts?: Array<{ claim: string; sure: string }>;
  notes?: string;
}

function toScript(raw: RawFactsScript, profile: StyleProfile): Script {
  const lines = (raw.lines ?? [])
    .map((l) => (typeof l === "string" ? l : String(l?.text ?? "")).trim())
    .filter(Boolean)
    .map((text) => ({ characterId: "narrator", text, emotion: "neutral" }));
  if (lines.length < 6) throw new Error(`the writer returned only ${lines.length} lines`);
  return {
    title: String(raw.title ?? "Did you know?"),
    hook: lines[0].text,
    beats: (raw.beats ?? []).map(String),
    characters: [narrator(profile)],
    lines,
    notes: raw.notes ? String(raw.notes) : (raw.facts ?? []).map((f) => `${f.claim} (${f.sure})`).join(" · "),
    format: "facts",
  };
}

export async function generateFactsScript(llm: LLMProvider, profile: StyleProfile, topic: string, idea: Idea | null, cost: CostTracker): Promise<Script> {
  const target = factsTargetWords(profile);
  const mapsRule = isMaps(profile) ? `\n\nThis video is told on a map: every line happens somewhere. Name the places (cities, regions, rivers, countries) as the story moves, and when things happen in a sequence or there are a number of them, count them out ("first", "second", "the third swap").` : "";
  const system = `You are the head writer of a viral "Did you know" shorts channel. Voice: ${profile.structure.tone}. Language: ${profile.structure.language}.\n${FACT_RULES}\n\n${SCRIPT_BEATS}\n\n${STYLE_RULES}${mapsRule}`;
  const user = `Write the narration for one ${profile.structure.lengthS.min}–${profile.structure.lengthS.max} second video.
Topic: "${topic}"${idea ? `\nChosen idea: ${JSON.stringify(idea)}` : ""}
Target: ${target} spoken words in total (±10%), continuous narration.
Return JSON: { "title" ≤ 8 words, "beats": [one short sentence per beat, in order], "lines": [ { "text" } ], "facts": [ { "claim": each factual claim you made, "sure": "certain" | "likely" } ] }`;
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [{ role: "user", content: user }];
  let raw = await llm.completeJson<RawFactsScript>({ system, messages, maxTokens: 4000, tier: "writer" }, cost);
  let script = toScript(raw, profile);

  // Fact check: a second pass that only looks for claims that are wrong or shaky.
  const check = await llm.completeJson<{ problems: Array<{ line: number; claim: string; why: string }> }>(
    {
      system: `You are a strict fact checker for an educational shorts channel. You flag any claim that is false, exaggerated, disputed, or stated more precisely than the evidence allows. Common myths count as false. Do not flag style.`,
      messages: [{ role: "user", content: `Check every factual claim in these lines:\n${script.lines.map((l, i) => `${i + 1}. ${l.text}`).join("\n")}\nReturn JSON: { "problems": [ { "line": number, "claim", "why" } ] } (empty if all claims are sound).` }],
      maxTokens: 1500,
      tier: "writer",
    },
    cost,
  );
  const problems = Array.isArray(check?.problems) ? check.problems : [];
  const wordsN = script.lines.reduce((n, l) => n + spokenWords(l.text).length, 0);
  const lengthOff = Math.abs(wordsN - target) / target > 0.15;
  if (problems.length || lengthOff) {
    messages.push({ role: "assistant", content: JSON.stringify(raw) });
    const asks = [
      problems.length ? `A fact checker flagged these claims. Fix each one (correct it, soften it with "about", or replace it with a fact you are certain of):\n${problems.map((p) => `- line ${p.line}: "${p.claim}" — ${p.why}`).join("\n")}` : "",
      lengthOff ? `The narration is ${wordsN} words; it must be about ${target}. ${wordsN > target ? "Cut" : "Add"} lines, keeping the beats.` : "",
    ].filter(Boolean);
    messages.push({ role: "user", content: `${asks.join("\n\n")}\nReturn the whole script again in the same JSON shape.` });
    raw = await llm.completeJson<RawFactsScript>({ system, messages, maxTokens: 4000, tier: "writer" }, cost);
    script = toScript(raw, profile);
  }
  script.notes = [script.notes, problems.length ? `Fact check fixed: ${problems.map((p) => p.claim).join("; ")}` : "Fact check: no problems found"].filter(Boolean).join("\n");
  return script;
}

/* ---------- shot list ---------- */

interface RawShot {
  fromWord?: number;
  kind?: "image" | "map" | "title" | "art";
  imageId?: string;
  artId?: string;
  map?: { highlight?: string[]; reveal?: boolean; projection?: "flat" | "globe"; center?: [number, number]; zoom?: number; color?: string; route?: Array<[number, number]> };
  title?: string;
  motion?: string;
  focus?: [number, number];
  zoom?: number;
  zoomEnd?: number;
  callouts?: Array<{ text: string; target?: string; x?: number; y?: number; lonLat?: [number, number]; atWord?: number; style?: "pointer" | "place" }>;
  headline?: { text: string; sub?: string };
  steps?: { current: number; total: number };
  icons?: Array<{ artId: string; lonLat?: [number, number]; x?: number; y?: number; size?: number; atWord?: number }>;
  card?: { artId: string; atWord?: number };
}

interface RawFactsShotList {
  images?: Array<{ id: string; prompt: string; motion?: string }>;
  art?: Array<{ id: string; kind: "icon" | "card" | "scene"; description: string }>;
  scenes?: Array<{ line: number; shots: RawShot[] }>;
}

function shotListPrompt(profile: StyleProfile): string {
  return `You are the editor of a viral "Did you know" shorts channel. You turn narration into a fast vertical edit: a new shot every 1.5–2.5 seconds (about every 4–6 spoken words), and a cut at every sentence.

Shot kinds:
- "image": a generated still with a slow camera move. Look of every image: ${profile.cinematic.stylePrompt}.
- "map": a real world map; countries in "highlight" fill in red one after another. Use it whenever a line is about where something is, how big a territory was, or a route. Country names must come from the allowed list. "projection": "flat" (the world laid out; zoom 1.8–3 for a vertical frame, then pan across) for things spread over several continents, "globe" (a 3D globe tilted toward "center"; zoom 1–1.6) for one region or country. Today's borders are drawn, so a historical territory is shown as the modern countries it covered.
- "title": a big yellow headline card for one huge number or date ("1922", "500 TONNES"). At most 3 in the video, never two in a row.

Images:
- Each image prompt describes one concrete subject in a clear composition: what it is, where, era, camera angle (low angle, close-up, aerial, cutaway/cross-section when explaining how something works). Keep people, objects and era consistent across images (repeat the key details in every prompt).
- Keep the main subject in the upper two-thirds of the frame; the bottom third is behind the captions.
- Never ask for text, labels, letters, flags with writing, or logos in the image. Labels are added as callouts.
- No gore, no real living people, no brand names.
- One image may serve 2–3 shots with different focus/zoom/motion (a wide shot, then a push in on a detail), but never the same framing twice in a row.${profile.cinematic.video !== "none" ? `
- Every image is animated into a ${profile.cinematic.clipSeconds}-second AI video clip that starts on the image. Give each image a "motion": one clear, physically plausible action that shows the fact (the tank lurches forward over the trench, mud spraying; the bullet slowly spins on the table; droplets drift down and are pushed back up by rising air), plus how the camera moves (slow push in, slow orbit, steady). Keep the subject in frame and its shape the same; no new objects appearing, no text. Shots that reuse an image play different moments of its clip.` : ""}

Camera: "motion" is one of push_in, pull_out, pan_left, pan_right, pan_up, pan_down. "focus" is [x, y] in 0..1 of the image, the point the camera frames. "zoom" 1–2.5 is how close the shot starts (1 = whole image, 1.6 = a detail). Vary the motion from shot to shot.

Callouts ("NO GLASS" labels on a pointer line): 1–3 words, UPPERCASE, naming the thing the narration is talking about at that moment. "target" describes exactly what the line points at in the image ("the open side door of the helicopter"); "x","y" is your best guess of where it is (0..1). "atWord" is the scene word index when it should pop in (the word that names it). Use callouts on at least 40% of image shots, at most 2 per shot. On map shots, give "lonLat" [longitude, latitude] instead of x/y to label a place or a region.`;
}

function mapsShotListPrompt(): string {
  return `You are the editor of a viral map-history shorts channel. The video alternates between a living map (the camera flies from place to place, countries light up, routes draw themselves) and full-screen drawn scenes of what happened there. It must never feel repetitive: a new picture every 1.5–2.5 seconds (about every 4–6 spoken words), and every shot looks clearly different from the one before.

Shot kinds:
- "art": a full-screen drawn scene (an illustration, like a frame from an animated documentary) with a camera move. Use it for every moment that is about people, events or things rather than where they are: the battle, the ship at sea, the famine, the emperor signing the paper, the soldiers marching, the crowd in the stadium. At least 40% of all shots are "art". Each scene is drawn once and may be used for at most 2 shots (a wide one, then a push in on a detail); never two shots of the same scene in a row.
- "map": a real world map with terrain. "center" [lon, lat] is where the camera looks; "zoom" is how close: 1 = the whole world, 3 = a continent, 6–10 = a country, 15–25 = a region, 30–40 = a city. "projection": "flat" for most shots; "globe" (zoom 1–1.6) only for an opening or a planet-wide moment. Countries in "highlight" are tinted one after another (names from the allowed list; today's borders are drawn). Use "route": [[lon, lat], …] (2–6 points) whenever something travels (a fleet sailing from London round Africa to India, an army marching, a trade route): a line draws itself with an arrow. Use maps when the narration says where something is or moves. Never two map shots with nearly the same framing in a row: change the place, the zoom (at least 1.5× closer or wider) or what is highlighted. At most 2 map shots in a row.
- No "image" and no "title" shots in this style. Big numbers and dates go in a "headline" on top of a map or art shot.

Camera for art shots: "motion" one of push_in, pull_out, pan_left, pan_right, pan_up, pan_down; "focus" [x, y] in 0..1 of the drawing; "zoom" 1–1.6. Vary it.

Overlays (keep every frame clean: a viewer must read it in one second):
- Art shots carry only the headline. No callouts, icons or cards on art shots.
- A map shot carries at most 2 of: place labels, icons, a card. A map shot with a card has no icons.
- "callouts" with "style": "place" label a place on a map: "text" in caps (1–3 words), "lonLat", "atWord". At most 2 per map shot, only for places the narration names; keep them away from the top third of the frame.
- "headline": { "text" ≤ 18 chars UPPERCASE ("1757", "200,000 SOLDIERS", "THE CHARTER"), "sub"?: a small badge ≤ 28 chars }. Use on about half the shots; keep it across the shots of one beat, change it when the beat changes.
- "steps": { "current", "total" } while the narration counts through a sequence ("first", "second"…).
- "icons": up to 3 drawn icons standing on the map at "lonLat" (map shots only), "size" 0.25–0.4 of the frame width, "atWord" when they pop in. A soldier where the army is, a ship on the sea route, a crown on the capital. An icon id may appear on at most 3 shots.
- "card": a tilted picture card under the headline on a map shot, at most 3 in the video.

Art list: every "art" shot, icon and card id is listed in "art" with "kind" ("scene", "icon" or "card") and a "description" an illustrator can draw from: the subject and action, era, clothing, setting, time of day, colours, viewpoint ("dusk over a muddy battlefield near Plassey, 1757; British redcoats in a firing line in the foreground left, Bengal war elephants charging through smoke on the right, orange sky"). No text, flags with writing or logos in the art. Keep people and objects described the same way across pieces. Around 10–14 scenes, up to 6 icons, up to 4 cards.`;
}

/** Map videos must not look repetitive: enough cuts, enough drawn scenes, no near-identical shots in a row. */
function mapsVarietyProblems(script: Script, byLine: Map<number, RawShot[]>): string[] {
  const problems: string[] = [];
  const all: Array<{ line: number; sh: RawShot }> = [];
  script.lines.forEach((l, i) => {
    const shots = byLine.get(i) ?? [];
    const words = spokenWords(l.text).length;
    if (words > 8 && shots.length < 2) problems.push(`line ${i} has ${words} words but only ${shots.length} shot; give it 2–3 shots`);
    for (const sh of shots) all.push({ line: i, sh });
  });
  const totalWords = script.lines.reduce((n, l) => n + spokenWords(l.text).length, 0);
  const minShots = Math.round(totalWords / 5.5);
  if (all.length < minShots) problems.push(`only ${all.length} shots for ${totalWords} words; use at least ${minShots} (a new picture every 4–6 words)`);
  const artShots = all.filter((x) => x.sh.kind === "art").length;
  if (all.length && artShots / all.length < 0.35) problems.push(`only ${artShots} of ${all.length} shots are drawn scenes ("art"); make at least 40% of shots "art" so the video isn't all maps`);
  const sceneUses = new Map<string, number>();
  let mapRun = 0;
  all.forEach(({ line, sh }, k) => {
    if (sh.kind === "art" && sh.artId) sceneUses.set(sh.artId, (sceneUses.get(sh.artId) ?? 0) + 1);
    mapRun = sh.kind === "map" ? mapRun + 1 : 0;
    if (mapRun === 3) problems.push(`line ${line}: three map shots in a row; put a drawn scene between them`);
    const prev = all[k - 1]?.sh;
    if (!prev) return;
    if (sh.kind === "art" && prev.kind === "art" && sh.artId === prev.artId) problems.push(`line ${line}: scene "${sh.artId}" is used twice in a row`);
    if (sh.kind === "map" && prev.kind === "map" && sh.map && prev.map) {
      const [a, b] = [prev.map, sh.map];
      const za = a.zoom ?? 1.6, zb = b.zoom ?? 1.6;
      const ca = a.center ?? [10, 20], cb = b.center ?? [10, 20];
      const dist = Math.hypot(ca[0] - cb[0], ca[1] - cb[1]);
      const sameHighlight = JSON.stringify([...(a.highlight ?? [])].sort()) === JSON.stringify([...(b.highlight ?? [])].sort());
      if (Math.max(za, zb) / Math.min(za, zb) < 1.5 && dist < 30 / Math.max(za, zb) && sameHighlight && !b.route) problems.push(`line ${line}: two map shots in a row with nearly the same framing (centre ${JSON.stringify(cb)}, zoom ${zb}); change the place, the zoom or the highlight, or use a drawn scene`);
    }
  });
  for (const [id, n] of sceneUses) if (n > 2) problems.push(`scene "${id}" is used for ${n} shots (max 2); draw another scene`);
  return problems;
}

/** Numbered narration so the editor can pick word indexes that match the captions. */
function numberedLines(script: Script): string {
  return script.lines.map((l, i) => `Line ${i}: ${spokenWords(l.text).map((w, j) => `${j}:${w}`).join(" ")}`).join("\n");
}

export function buildFactsShotList(profile: StyleProfile, script: Script, raw: RawFactsShotList): { shotList: ShotListT | null; problems: string[] } {
  const problems: string[] = [];
  const byLine = new Map<number, RawShot[]>();
  for (const s of raw.scenes ?? []) if (Number.isInteger(s.line)) byLine.set(s.line, s.shots ?? []);
  const scenes = script.lines.map((line, i) => {
    const shots = byLine.get(i);
    if (!shots?.length) problems.push(`line ${i} has no shots`);
    for (const sh of shots ?? []) {
      if (sh.kind === "map") {
        const { unknown } = resolveCountries(sh.map?.highlight ?? []);
        if (unknown.length) problems.push(`line ${i}: unknown country names ${JSON.stringify(unknown)}; use names from the allowed list`);
      }
      if (isMaps(profile) && sh.kind === "image") problems.push(`line ${i}: this style has no image shots; use a map or art shot`);
      if (isMaps(profile) && sh.kind === "art" && (sh.callouts?.length || sh.icons?.length || sh.card)) problems.push(`line ${i}: art shots carry only the headline; remove their callouts, icons and card`);
      if (isMaps(profile) && sh.card && sh.icons?.length) problems.push(`line ${i}: a map shot with a card has no icons; drop one of them`);
      if (isMaps(profile) && sh.kind === "title") problems.push(`line ${i}: this style has no title cards; put the number in a headline over a map or art shot`);
    }
    return {
      index: i,
      set: "living_room" as const,
      camera: { type: "static" as const, target: "set" },
      placements: [{ characterId: "narrator", position: [0, 0, 0] as [number, number, number], facingDeg: 0 }],
      lines: [{ characterId: "narrator", text: line.text, emotion: "neutral" as const, pauseAfterS: 0 }],
      sfx: i === 0 ? [] : [{ id: "whoosh" as const, atS: 0, gainDb: -14 }],
      padS: 0.05,
      shots: (shots ?? []).map((sh, j) => ({ ...sh, fromWord: j === 0 ? 0 : sh.fromWord })),
    };
  });
  if (isMaps(profile)) problems.push(...mapsVarietyProblems(script, byLine));
  const parsed = ShotList.safeParse({
    id: `facts-${Date.now().toString(36)}`,
    title: script.title,
    characters: script.characters,
    captionStyle: profile.captions,
    images: isMaps(profile) ? [] : (raw.images ?? []),
    art: (raw.art ?? []).map((a) => ({ id: String(a.id), kind: a.kind, description: String(a.description ?? "") })),
    scenes,
  });
  if (!parsed.success) problems.push(...parsed.error.issues.slice(0, 15).map((iss) => `${iss.path.join(".")}: ${iss.message}`));
  return { shotList: parsed.success && !problems.length ? parsed.data : null, problems };
}

/** Shot list for a fact video. With drawArt (default) the Claude-drawn art is filled in too; pass false to draw it separately with drawShotListArt. */
export async function generateFactsShotList(llm: LLMProvider, profile: StyleProfile, script: Script, cost: CostTracker, opts: { drawArt?: boolean } = {}): Promise<ShotListT> {
  const system = `${isMaps(profile) ? mapsShotListPrompt() : shotListPrompt(profile)}\n\nAllowed country names for maps: ${countryNames().join(" | ")}`;
  const shape = isMaps(profile)
    ? `{
  "art": [ { "id": "plassey_battle", "kind": "scene"|"icon"|"card", "description": "..." } ],
  "scenes": [ { "line": line number, "shots": [ { "fromWord": word index where the shot starts (0 for the first shot of each line), "kind": "map"|"art", "artId"?: for art shots, "motion"?, "focus"?: [x, y], "zoom"?: for art shots, "map"?: { "highlight": [country names], "reveal": true, "projection": "flat"|"globe", "center": [lon, lat], "zoom": 1–40, "route"?: [[lon, lat], ...] }, "callouts"?: [ { "text", "lonLat"?, "x"?, "y"?, "atWord", "style": "place"|"pointer" } ], "headline"?: { "text", "sub"? }, "steps"?: { "current", "total" }, "icons"?: [ { "artId", "lonLat", "size", "atWord" } ], "card"?: { "artId", "atWord" } } ] } ]
}`
    : `{
  "images": [ { "id": "img1", "prompt": "..."${profile.cinematic.video !== "none" ? ', "motion": "..."' : ""} } ],
  "scenes": [ { "line": line number, "shots": [ { "fromWord": word index where the shot starts (0 for the first shot of each line), "kind": "image"|"map"|"title", "imageId"?: for image shots, "map"?: { "highlight": [country names], "reveal": true, "projection": "flat"|"globe", "center": [lon, lat], "zoom": 1–6 }, "title"?: for title shots, "motion", "focus": [x, y], "zoom", "callouts": [ { "text", "target", "x", "y", "lonLat"?, "atWord" } ] } ] } ]
}`;
  const user = `Narration (one scene per line; words numbered from 0 within each line):
${numberedLines(script)}

Return JSON: ${shape}
Every line needs at least one shot; lines longer than 6 words need 2–3 shots.`;
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [{ role: "user", content: user }];
  let raw = await llm.completeJson<RawFactsShotList>({ system, messages, maxTokens: 32000 }, cost);
  let built = buildFactsShotList(profile, script, raw);
  for (let pass = 0; pass < 2 && !built.shotList; pass++) {
    messages.push({ role: "assistant", content: JSON.stringify(raw) });
    messages.push({ role: "user", content: `Fix these problems and return the whole JSON again:\n${built.problems.map((p) => `- ${p}`).join("\n")}` });
    raw = await llm.completeJson<RawFactsShotList>({ system, messages, maxTokens: 32000 }, cost);
    built = buildFactsShotList(profile, script, raw);
  }
  if (!built.shotList) throw new Error(`fact shot list is still invalid after two repair passes:\n${built.problems.join("\n")}`);
  if (opts.drawArt === false) return built.shotList;
  const drawn = await drawShotListArt(llm, built.shotList, cost);
  if (drawn.failed.length) throw new Error(artFailure(drawn));
  return drawn.shotList;
}

export function artFailure(d: { shotList: ShotListT; failed: string[] }): string {
  return `the artist step failed for ${d.failed.length} of ${d.shotList.art.length} pieces:\n${d.failed.join("\n")}`;
}

/** Draws every art piece of the shot list that has no SVG yet. Pieces that fail twice are listed in failed (nothing is faked). */
export async function drawShotListArt(llm: LLMProvider, shotList: ShotListT, cost: CostTracker): Promise<{ shotList: ShotListT; failed: string[] }> {
  if (!shotList.art.some((a) => !a.svg)) return { shotList, failed: [] };
  const { art, failed } = await drawArt(llm, shotList.art, cost, 6);
  return { shotList: { ...shotList, art }, failed };
}
