import type { StyleProfile } from "@svm/engine";

/**
 * The video formats. Skit and storytime come from the quality brief (studied
 * against UncleGravy and RaketSack, 2026-12-02); explainer is an informative
 * format added 2026-12-03. Their beats drive the idea prompt, the script
 * prompt and the script self-check, so all three use the same list.
 */

export type VideoFormat = "skit" | "storytime" | "explainer";
export const VIDEO_FORMATS: VideoFormat[] = ["skit", "storytime", "explainer"];

/** Continuous speech, no built-in pauses (brief §4). */
export const WORDS_PER_SECOND = 2.3;

export interface Beat {
  id: string;
  rule: string;
}

export interface FormatSpec {
  id: VideoFormat;
  label: string;
  lengthS: [number, number];
  person: string;
  beats: Beat[];
  /** Comedy formats also get COMEDY_BEATS (catchphrase, everyday premise). */
  comedy: boolean;
  /** Who the writer is, for the system prompts. */
  role: string;
  /** What decides whether these videos get shared: the paragraph under FORMAT. */
  pitch: string;
  /** Rules for the idea step. */
  ideaRules: string;
  /** What the idea JSON fields mean for this format. */
  ideaFields: string;
  /** Who else may appear besides the narrator. */
  sideCharacters: string;
}

const COMEDY_PITCH = `What decides whether these videos get shared: writing and character, not graphics. A loud, stubborn lead with a quotable catchphrase, a premise a viewer would send to a friend in one sentence, numbers that double, and powerful people reduced to begging. Comedy comes from the gap between what the lead says and what is on screen.`;

const COMEDY_IDEA_RULES = `Idea rules:
- Every premise = an everyday, relatable situation + a stubborn character flaw + consequences that escalate out of control. Good seeds: food portions, a parent's advice, the GPS, a scam text, rain, a group chat, a queue, a phone battery.
- The premise must be pitchable in one sentence a viewer would send to a friend ("bro this is literally you").
- Reject abstract, educational, spooky or "what if" premises: no comedy and no character means no shares.
- Vary the premise, sets and props from anything obvious; never reuse a known creator's premise.`;

const COMEDY_IDEA_FIELDS = `title ≤ 8 words; pitch = the one sentence a viewer sends a friend; flaw ≤ 12 words; escalation ≤ 30 words naming the doubling numbers and who gets dragged in; logline ≤ 30 words; hook = the exact opening line (catchphrase + premise, ≤ 16 words); twist = the ending in ≤ 20 words.`;

const COMEDY_SIDE = "the people the story drags in (a parent, officials); they get short deadpan lines";

export const FORMATS: Record<VideoFormat, FormatSpec> = {
  storytime: {
    id: "storytime",
    label: "Storytime (UncleGravy-style)",
    lengthS: [120, 165],
    person: 'second person: the narrator tells the lead\'s story to "you" ("You ordered one butter chicken…")',
    beats: [
      { id: "cold_open", rule: "The first line is the catchphrase followed by the premise in one sentence (e.g. \"Oh my Goooood! You ordered one plate of rice and one curry.\")." },
      { id: "stubborn_flaw", rule: "One stubborn flaw drives everything: the lead won't stop, won't listen, won't turn. He denies reality while the screen shows otherwise." },
      { id: "doubling_refrain", rule: "One refrain line comes back 4 or more times, and each time a number or the stakes double (1, 2, 4, 8, 16…), said as real numbers." },
      { id: "authority_ladder", rule: "Bigger and bigger figures get dragged in, in order: a waiter or local official, then a boss or the police, then a minister, the military, other countries, the planet or the moon. Each is shown losing status (begging, crying, underwater)." },
      { id: "parent_call", rule: "Around the midpoint a parent calls (\"Beta…\"), grounds the story with one small piece of advice, and is ignored or dragged in too." },
      { id: "quotable_dialect", rule: "At least 3 fresh dialect lines people will quote, in the profile's register (like \"What nonsense!\", \"Why are you like this?\", \"kindly\"), written new for this episode." },
      { id: "concrete_images", rule: "Every sentence names something the renderer can show: an object, a number of people, a place, a reaction. No abstract summaries." },
      { id: "loop_ending", rule: "The ending lands back on the opening situation with the flaw starting again on a smaller object, then the catchphrase as the last words." },
    ],
    comedy: true,
    role: "the head writer of a viral comedy shorts channel",
    pitch: COMEDY_PITCH,
    ideaRules: COMEDY_IDEA_RULES,
    ideaFields: COMEDY_IDEA_FIELDS,
    sideCharacters: COMEDY_SIDE,
  },
  skit: {
    id: "skit",
    label: "Skit (RaketSack-style)",
    lengthS: [40, 60],
    person: "third person: a narrator describes a named lead (\"Ravi has a big problem.\"), plus the characters' own shouted lines",
    beats: [
      { id: "named_problem", rule: "The first sentence names the lead and the problem (e.g. \"Ravi has a big problem.\")." },
      { id: "doubling_counter", rule: "A counter doubles with each step, said out loud (\"Times two… times four…\") up to at least sixty-four. Each step has its own new visual consequence that gets bigger. (The on-screen x2/x4 label comes from the shot list, not the script.)" },
      { id: "punchline_exclamations", rule: "Every step ends on a 1–3 word exclamation punchline." },
      { id: "twist_callback", rule: "A twist that calls back to the first line, then a one-line closing (an anticlimax like \"Sorry sir.\" or a one-line moral)." },
    ],
    comedy: true,
    role: "the head writer of a viral comedy shorts channel",
    pitch: COMEDY_PITCH,
    ideaRules: COMEDY_IDEA_RULES,
    ideaFields: COMEDY_IDEA_FIELDS,
    sideCharacters: COMEDY_SIDE,
  },
  explainer: {
    id: "explainer",
    label: "Explainer (informative)",
    lengthS: [50, 75],
    person: "a narrator explains to \"you\" in the profile's voice, with one curious side character who reacts and asks the viewer's questions",
    beats: [
      { id: "curiosity_hook", rule: "The first line is a surprising fact or a question the viewer can't answer yet, ≤ 14 words (e.g. \"Your phone has more power than the computers that sent people to the Moon.\")." },
      { id: "one_question", rule: "The whole video answers one specific question, stated plainly in the first 3 lines. No tangents." },
      { id: "fact_ladder", rule: "3 to 5 fact steps, each building on the last and more surprising or bigger in scale than the one before, said as real numbers where there are numbers." },
      { id: "accurate", rule: "Every fact is well established and true. Never invent statistics, studies, quotes, dates or names. Round numbers are said as \"about\"; if a fact is uncertain or disputed, leave it out." },
      { id: "everyday_comparison", rule: "At least two comparisons to everyday things so the viewer can feel the scale (\"as heavy as three elephants\", \"a stack of paper taller than a house\")." },
      { id: "reaction_lines", rule: "The side character reacts to at least 3 facts with short lines (\"Wait, what?\", \"No way.\") or asks the question the viewer is thinking, and gets it answered." },
      { id: "concrete_images", rule: "Every sentence names something the renderer can show: an object, a number of things, a place, a reaction. No abstract summaries." },
      { id: "payoff", rule: "The ending answers the opening question in one clear line, then lands one last surprising or funny fact as the final line." },
    ],
    comedy: false,
    role: "the head writer of a viral explainer shorts channel: facts that are true, told fast and funny",
    pitch: `What decides whether these videos get shared: a question people didn't know they wanted answered, facts that make the viewer say "no way" and repeat them to a friend, and a narrator with personality. Keep the profile's humour and voice; the jokes serve the facts, never replace them.`,
    ideaRules: `Idea rules:
- Every idea = one specific question about the topic + a ladder of 3–5 true facts that get more surprising + an answer.
- The question must make a viewer stop scrolling ("why is the sky blue but sunsets are orange?"), not a broad subject ("the sky").
- Use only facts that are well established; skip anything disputed, recent or that you are not sure of.
- No medical, legal or financial advice, no politics, no claims about real living people or brands.`,
    ideaFields: `title ≤ 8 words; pitch = the one surprising fact a viewer would repeat to a friend; flaw = the question the video answers, ≤ 14 words; escalation ≤ 30 words listing the fact ladder in order; logline ≤ 30 words; hook = the exact opening line (≤ 14 words); twist = the last surprising fact in ≤ 20 words.`,
    sideCharacters: "one curious side character who reacts and asks questions; extra characters only if a fact needs someone shown",
  },
};

/** Rules for the comedy formats only (brief §4 "For both formats"). */
export const COMEDY_BEATS: Beat[] = [
  { id: "catchphrase", rule: "The lead has one catchphrase used 3 or more times, including in the first and the last line. Stretch its vowels in the text (\"Oh my Goooood!\")." },
  { id: "everyday_premise", rule: "The premise is an everyday, relatable situation (food portions, a parent's advice, the GPS, a scam text, rain) plus a stubborn flaw plus consequences that escalate out of control. Not abstract, not educational." },
];

/** Rules for every format (brief §4 "For both formats"). */
export const SHARED_BEATS: Beat[] = [
  { id: "short_exclamations", rule: "Exclamation lines are 1–3 words." },
  { id: "audio_tags", rule: "ElevenLabs v3 audio tags are written inline at the start of lines — [shouts], [gasps], [panicked], [whispers], [laughs], [crying], [sighs] — at least one every 2–3 lines, and on every exclamation and outburst." },
  { id: "length", rule: "The spoken word count matches the target (continuous speech at 2.3 words per second, no built-in pauses)." },
  { id: "family_safe", rule: "Family-safe: no swear words in any language or dialect (this includes patois swears like bombaclat/rassclaat), no slurs. Outbursts use clean exclamations (\"Aiyooo!\", \"Arey yaar!\", \"Oh my Goooood!\")." },
  { id: "no_engagement_bait", rule: "Do not end with \"tag a friend\" or similar engagement bait." },
];

/**
 * The format for a profile: storytime when the profile is built for long
 * videos (max length ≥ 100 s), otherwise skit. An explicit choice wins.
 */
export function resolveFormat(profile: StyleProfile, override?: VideoFormat | null): VideoFormat {
  if (override && VIDEO_FORMATS.includes(override)) return override;
  return profile.structure.lengthS.max >= 100 ? "storytime" : "skit";
}

export function targetWords(format: VideoFormat): number {
  const [lo, hi] = FORMATS[format].lengthS;
  return Math.round(((lo + hi) / 2) * WORDS_PER_SECOND);
}

export function allBeats(format: VideoFormat): Beat[] {
  const f = FORMATS[format];
  return [...f.beats, ...(f.comedy ? COMEDY_BEATS : []), ...SHARED_BEATS];
}

/** The format brief pasted into the idea and script prompts. */
export function formatBrief(format: VideoFormat): string {
  const f = FORMATS[format];
  return [
    `FORMAT: ${f.label}, ${f.lengthS[0]}–${f.lengthS[1]} seconds, ${f.person}.`,
    f.pitch,
    `Beats (all required):`,
    ...allBeats(format).map((b, i) => `${i + 1}. [${b.id}] ${b.rule}`),
    `These format rules override the style profile's beats, length and ending device where they conflict. Keep the profile's voice, language register, setting and characters.`,
  ].join("\n");
}
