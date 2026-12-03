import { CostTracker, parseStyleProfile, ShotList, type LLMProvider, type ShotList as ShotListT, type StyleProfile } from "@svm/engine";
import type { Script } from "@svm/db";
import { CHARACTER_SCHEMA, ORIGINALITY_RULES, SHOTLIST_SCHEMA, profileBrief } from "./prompts";
import { FORMATS, allBeats, formatBrief, resolveFormat, targetWords, type VideoFormat } from "./formats";
import { words } from "../qa/script";

/**
 * Story steps: ideas → script → shot list. Ideas and scripts use the "writer"
 * model tier and the format rules in formats.ts; the script gets a self-check
 * against every beat and at most one rewrite. All outputs are validated
 * before being stored.
 */

export interface Idea {
  title: string;
  logline: string;
  hook: string;
  twist: string;
  /** One sentence a viewer would send to a friend. */
  pitch?: string;
  /** The lead's stubborn flaw. */
  flaw?: string;
  /** How it escalates (the doubling, the ladder of people dragged in). */
  escalation?: string;
}

const IDEA_RULES = `Idea rules:
- Every premise = an everyday, relatable situation + a stubborn character flaw + consequences that escalate out of control. Good seeds: food portions, a parent's advice, the GPS, a scam text, rain, a group chat, a queue, a phone battery.
- The premise must be pitchable in one sentence a viewer would send to a friend ("bro this is literally you").
- Reject abstract, educational, spooky or "what if" premises: no comedy and no character means no shares.
- Vary the premise, sets and props from anything obvious; never reuse a known creator's premise.`;

export async function generateIdeas(llm: LLMProvider, profile: StyleProfile, topic: string, n: number, cost: CostTracker, formatOverride?: VideoFormat | null): Promise<Idea[]> {
  const format = resolveFormat(profile, formatOverride);
  const system = `You are the head writer of a viral comedy shorts channel. ${ORIGINALITY_RULES}\n\n${profileBrief(profile)}\n\n${formatBrief(format)}\n\n${IDEA_RULES}`;
  const user = `Give ${n} distinct story ideas for a ${FORMATS[format].label} video on the topic: "${topic}".
Each idea must have a different premise, flaw and escalation. Return JSON: [{"title","pitch","flaw","escalation","logline","hook","twist"}].
title ≤ 8 words; pitch = the one sentence a viewer sends a friend; flaw ≤ 12 words; escalation ≤ 30 words naming the doubling numbers and who gets dragged in; logline ≤ 30 words; hook = the exact opening line (catchphrase + premise, ≤ 16 words); twist = the ending in ≤ 20 words.`;
  const ideas = await llm.completeJson<Idea[]>({ system, messages: [{ role: "user", content: user }], maxTokens: 3000, tier: "writer" }, cost);
  if (!Array.isArray(ideas) || !ideas.length) throw new Error("LLM returned no ideas");
  const str = (v: unknown) => (v == null ? undefined : String(v));
  return ideas.slice(0, n).map((i) => ({
    title: String(i.title ?? ""),
    logline: String(i.logline ?? ""),
    hook: String(i.hook ?? ""),
    twist: String(i.twist ?? ""),
    pitch: str(i.pitch),
    flaw: str(i.flaw),
    escalation: str(i.escalation),
  }));
}

type SelfCheck = NonNullable<Script["selfCheck"]>[number];

/** Spoken words in a script, audio tags excluded. */
export function scriptWords(lines: Script["lines"]): number {
  return lines.reduce((n, l) => n + words(l.text).length, 0);
}

/** The length beat is measured, not judged: within ±15% of the target. */
export function lengthOk(wordsN: number, target: number): boolean {
  return Math.abs(wordsN - target) <= target * 0.15;
}

async function selfCheck(llm: LLMProvider, format: VideoFormat, script: Script, draft: number, cost: CostTracker): Promise<SelfCheck> {
  const target = targetWords(format);
  const wordsN = scriptWords(script.lines);
  const beats = allBeats(format).filter((b) => b.id !== "length");
  const system = `You are a strict script editor for a viral comedy shorts channel. You check a script against a list of required beats. For each beat, quote or point to the exact lines that satisfy it (evidence), then decide pass or fail. Be strict: a beat that is only partly there fails.`;
  const user = `Beats:\n${beats.map((b) => `- [${b.id}] ${b.rule}`).join("\n")}

Script lines (numbered):
${script.lines.map((l, i) => `${i + 1}. ${l.characterId}: ${l.text}`).join("\n")}

Return JSON: {"checks": [{"beat": "<beat id>", "evidence": "<line numbers and quotes, or what is missing>", "pass": true|false}]} with one entry per beat, in order.`;
  const r = await llm.completeJson<{ checks: SelfCheck["checks"] }>({ system, messages: [{ role: "user", content: user }], maxTokens: 4000, tier: "writer" }, cost);
  const checks = (Array.isArray(r?.checks) ? r.checks : []).map((c) => ({ beat: String(c.beat), pass: Boolean(c.pass), evidence: String(c.evidence ?? "") }));
  for (const b of beats) if (!checks.some((c) => c.beat === b.id)) checks.push({ beat: b.id, pass: false, evidence: "not checked by the editor" });
  checks.push({ beat: "length", pass: lengthOk(wordsN, target), evidence: `${wordsN} spoken words; target ${target} (±15%)` });
  return { draft, checks, words: wordsN, targetWords: target, passed: checks.every((c) => c.pass) };
}

function validateScript(script: Script, cast: ShotListT["characters"]): Script {
  const chars = ShotList.shape.characters.safeParse(script.characters);
  if (!chars.success) throw new Error(`script characters invalid: ${JSON.stringify(chars.error.issues.slice(0, 3))}`);
  if (!Array.isArray(script.lines) || script.lines.length < 3) throw new Error("script has too few lines");
  // Pinned cast members keep their exact catalogue look/voice even if the model paraphrased them.
  const merged = chars.data.map((c) => cast.find((k) => k.id === c.id) ?? c);
  for (const k of cast) if (!merged.some((c) => c.id === k.id)) merged.unshift(k);
  const ids = new Set(merged.map((c) => c.id));
  for (const l of script.lines) if (!ids.has(l.characterId)) throw new Error(`script line references unknown character ${l.characterId}`);
  return { ...script, characters: merged, title: String(script.title ?? ""), hook: String(script.hook ?? script.lines[0]?.text ?? ""), beats: Array.isArray(script.beats) ? script.beats.map(String) : [] };
}

export async function generateScript(
  llm: LLMProvider,
  profile: StyleProfile,
  topic: string,
  idea: Idea | null,
  cost: CostTracker,
  cast: ShotListT["characters"] = [],
  formatOverride?: VideoFormat | null,
): Promise<Script> {
  const format = resolveFormat(profile, formatOverride);
  const target = targetWords(format);
  const system = `You are the head writer of a viral comedy shorts channel. ${ORIGINALITY_RULES}\n\n${profileBrief(profile)}\n\n${formatBrief(format)}\n\n${CHARACTER_SCHEMA}`;
  const castNote = cast.length
    ? `\nCAST (use these exact Character objects verbatim in "characters", same ids and names; the first one is the narrator; invent extra characters only for the people the story drags in):\n${JSON.stringify(cast)}`
    : "\nThe narrator is the lead and speaks most lines. Add side characters for the people the story drags in (a parent, officials); they get short deadpan lines.";
  const user = `Write the script for one video.
Topic: "${topic}"${idea ? `\nChosen idea: ${JSON.stringify(idea)}` : ""}
Target: ${target} spoken words (audio tags don't count), ${FORMATS[format].lengthS[0]}–${FORMATS[format].lengthS[1]} seconds of continuous speech, in ${profile.structure.language}, ${profile.structure.tone}.${castNote}
Write short sentences: about one sentence per 2.3 seconds. Each line is one sentence, or two very short ones.
Return JSON: { "title", "catchphrase", "hook" (the first line), "beats": [one sentence per beat of the format, in order], "characters": [Character...], "lines": [ { "characterId", "text" (≤ 140 chars, audio tags inline), "emotion": one of neutral|happy|sad|angry|scared|surprised|smug|confused } ], "notes": "one line on the comedic engine" }`;

  const messages: Array<{ role: "user" | "assistant"; content: string }> = [{ role: "user", content: user }];
  let script = validateScript(await llm.completeJson<Script>({ system, messages, maxTokens: 6000, tier: "writer" }, cost), cast);
  const checks: SelfCheck[] = [await selfCheck(llm, format, script, 1, cost)];

  if (!checks[0].passed) {
    const failed = checks[0].checks.filter((c) => !c.pass);
    messages.push(
      { role: "assistant", content: JSON.stringify(script) },
      {
        role: "user",
        content: `An editor checked this draft against the beats. These failed:\n${failed.map((c) => `- [${c.beat}] ${c.evidence}`).join("\n")}\nRewrite the script so every beat passes, keeping what works. Target ${target} spoken words. Return the full script JSON in the same shape.`,
      },
    );
    script = validateScript(await llm.completeJson<Script>({ system, messages, maxTokens: 6000, tier: "writer" }, cost), cast);
    checks.push(await selfCheck(llm, format, script, 2, cost));
  }

  return {
    ...script,
    title: script.title || idea?.title || topic,
    format,
    catchphrase: script.catchphrase ? String(script.catchphrase) : undefined,
    selfCheck: checks,
  };
}

export async function generateShotList(llm: LLMProvider, profile: StyleProfile, script: Script, cost: CostTracker): Promise<ShotListT> {
  const system = `You are a storyboard artist turning a script into a shot list for a ${profile.visual.renderType} renderer. ${profileBrief(profile)}\n\n${SHOTLIST_SCHEMA}`;
  const captions = parseStyleProfile(profile).captions;
  const user = `Script (use these characters and lines verbatim, in order; you may split lines across scenes but do not rewrite them):\n${JSON.stringify(script, null, 1)}\n
Default caption style to copy into "captionStyle": ${JSON.stringify(captions)}.
Stage it: choose a set per scene that fits the beat, place characters, add 1–3 actions per scene that match the emotion (point/shrug on claims, shocked/facepalm on twists, laugh on jokes, nod/head_shake on replies), add 1–2 sfx per scene (whoosh on scene 0, record_scratch or gasp on the twist, laugh_track or thud on the punchline), camera push_in on the narrator for emotional lines and static for replies. Put the hook as overlayText on scene 0. Return the ShotList JSON only.`;
  let draft = await llm.completeJson<unknown>({ system, messages: [{ role: "user", content: user }], maxTokens: 32000 }, cost);
  let parsed = ShotList.safeParse(draft);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    draft = await llm.completeJson<unknown>(
      {
        system,
        messages: [
          { role: "user", content: user },
          { role: "assistant", content: JSON.stringify(draft) },
          { role: "user", content: `That shot list failed validation:\n${issues}\nFix every issue and return the full corrected ShotList JSON only.` },
        ],
        maxTokens: 32000,
      },
      cost,
    );
    parsed = ShotList.safeParse(draft);
    if (!parsed.success) throw new Error(`shot list failed validation twice: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return parsed.data;
}
