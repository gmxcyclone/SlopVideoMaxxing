import { CostTracker, parseStyleProfile, ShotList, type LLMProvider, type ShotList as ShotListT, type StyleProfile } from "@svm/engine";
import type { Script } from "@svm/db";
import { CHARACTER_SCHEMA, ORIGINALITY_RULES, SHOTLIST_SCHEMA, profileBrief } from "./prompts";

/** Story steps: ideas → script → shot list. Each is one LLM call (plus one
 * validation retry for the shot list). All outputs are validated with Zod
 * before being stored. */

export interface Idea {
  title: string;
  logline: string;
  hook: string;
  twist: string;
}

export async function generateIdeas(llm: LLMProvider, profile: StyleProfile, topic: string, n: number, cost: CostTracker): Promise<Idea[]> {
  const system = `You are a short-form video writer. ${ORIGINALITY_RULES}\n\n${profileBrief(profile)}`;
  const user = `Give ${n} distinct story ideas for a ${profile.structure.lengthS.min}–${profile.structure.lengthS.max} second video on the topic: "${topic}".
Each idea must have a different premise and a different twist. Return JSON: [{"title","logline","hook","twist"}]. Titles ≤ 8 words, logline ≤ 30 words, hook is the exact opening line (≤ 14 words), twist is the ending in ≤ 20 words.`;
  const ideas = await llm.completeJson<Idea[]>({ system, messages: [{ role: "user", content: user }], maxTokens: 2000 }, cost);
  if (!Array.isArray(ideas) || !ideas.length) throw new Error("LLM returned no ideas");
  return ideas.slice(0, n).map((i) => ({ title: String(i.title ?? ""), logline: String(i.logline ?? ""), hook: String(i.hook ?? ""), twist: String(i.twist ?? "") }));
}

export async function generateScript(llm: LLMProvider, profile: StyleProfile, topic: string, idea: Idea | null, cost: CostTracker, cast: ShotListT["characters"] = []): Promise<Script> {
  const system = `You are a short-form video writer. ${ORIGINALITY_RULES}\n\n${profileBrief(profile)}\n\n${CHARACTER_SCHEMA}`;
  const wordsTarget = Math.round(((profile.structure.lengthS.min + profile.structure.lengthS.max) / 2) * 2.4);
  const castNote = cast.length
    ? `\nCAST (use these exact Character objects verbatim in "characters", same ids; the first one is the narrator; invent at most one extra character only if the story needs it):\n${JSON.stringify(cast)}`
    : "\nUse 2 or 3 characters. The narrator is the main character and speaks most lines.";
  const user = `Write the script for one video.
Topic: "${topic}"${idea ? `\nChosen idea: ${JSON.stringify(idea)}` : ""}
Target: about ${wordsTarget} spoken words total, in ${profile.structure.language}, ${profile.structure.tone}. Follow the beats ${profile.structure.beats.join(" → ")}. First line is the hook. Last line should ${profile.structure.endingDevice}.${castNote}
Return JSON: { "title", "hook", "beats": [string per beat, one sentence each], "characters": [Character...], "lines": [ { "characterId", "text" (≤ 140 chars, one sentence or two short ones), "emotion": one of neutral|happy|sad|angry|scared|surprised|smug|confused } ], "notes": "one line on the comedic engine" }`;
  const script = await llm.completeJson<Script>({ system, messages: [{ role: "user", content: user }], maxTokens: 4000 }, cost);
  const chars = ShotList.shape.characters.safeParse(script.characters);
  if (!chars.success) throw new Error(`script characters invalid: ${JSON.stringify(chars.error.issues.slice(0, 3))}`);
  if (!Array.isArray(script.lines) || script.lines.length < 3) throw new Error("script has too few lines");
  // Pinned cast members keep their exact catalogue look/voice even if the model paraphrased them.
  const merged = chars.data.map((c) => cast.find((k) => k.id === c.id) ?? c);
  for (const k of cast) if (!merged.some((c) => c.id === k.id)) merged.unshift(k);
  const ids = new Set(merged.map((c) => c.id));
  for (const l of script.lines) if (!ids.has(l.characterId)) throw new Error(`script line references unknown character ${l.characterId}`);
  return { ...script, characters: merged, title: String(script.title ?? idea?.title ?? topic), hook: String(script.hook ?? script.lines[0]?.text ?? ""), beats: Array.isArray(script.beats) ? script.beats.map(String) : [] };
}

export async function generateShotList(llm: LLMProvider, profile: StyleProfile, script: Script, cost: CostTracker): Promise<ShotListT> {
  const system = `You are a storyboard artist turning a script into a shot list for a ${profile.visual.renderType} renderer. ${profileBrief(profile)}\n\n${SHOTLIST_SCHEMA}`;
  const captions = parseStyleProfile(profile).captions;
  const user = `Script (use these characters and lines verbatim, in order; you may split lines across scenes but do not rewrite them):\n${JSON.stringify(script, null, 1)}\n
Default caption style to copy into "captionStyle": ${JSON.stringify(captions)}.
Stage it: choose a set per scene that fits the beat, place characters, add 1–3 actions per scene that match the emotion (point/shrug on claims, shocked/facepalm on twists, laugh on jokes, nod/head_shake on replies), add 1–2 sfx per scene (whoosh on scene 0, record_scratch or gasp on the twist, laugh_track or thud on the punchline), camera push_in on the narrator for emotional lines and static for replies. Put the hook as overlayText on scene 0. Return the ShotList JSON only.`;
  let draft = await llm.completeJson<unknown>({ system, messages: [{ role: "user", content: user }], maxTokens: 8000 }, cost);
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
        maxTokens: 8000,
      },
      cost,
    );
    parsed = ShotList.safeParse(draft);
    if (!parsed.success) throw new Error(`shot list failed validation twice: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return parsed.data;
}
