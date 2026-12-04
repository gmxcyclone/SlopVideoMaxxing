import type { SynthesizeResult, WordTiming } from "@svm/engine";
import { ffmpeg, probeDurationS } from "../ffmpeg";

/**
 * Voicing lines one request at a time makes the voice drift between lines
 * (ElevenLabs v3 varies a lot from take to take). Instead, consecutive lines
 * by the same speaker are voiced as one take and the audio is cut back into
 * lines at the gaps between their words.
 */

export interface LineRef {
  scene: number;
  line: number;
  characterId: string;
  text: string;
}

export interface Take {
  characterId: string;
  lines: LineRef[];
  text: string;
}

/** Longest take text sent in one request (ElevenLabs v3 allows ~5000 characters). */
export const MAX_TAKE_CHARS = 2400;

/** Groups lines (in play order) into takes: same speaker, consecutive, under MAX_TAKE_CHARS. */
export function groupTakes(lines: LineRef[], maxChars = MAX_TAKE_CHARS): Take[] {
  const takes: Take[] = [];
  for (const l of lines) {
    const last = takes[takes.length - 1];
    if (last && last.characterId === l.characterId && last.text.length + 1 + l.text.length <= maxChars) {
      last.lines.push(l);
      last.text += ` ${l.text}`;
    } else takes.push({ characterId: l.characterId, lines: [l], text: l.text });
  }
  return takes;
}

/** Words as the voice providers count them: audio tags removed, split on whitespace. */
export function lineWordCount(text: string): number {
  return text.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean).length;
}

export interface Cut {
  startS: number;
  endS: number;
  /** Index range into the take's words. */
  from: number;
  to: number;
}

/**
 * Where to cut a take into its lines: halfway through the silence between one
 * line's last word and the next line's first. Null when the take's words
 * don't add up to the lines' words (the caller then voices lines one by one).
 */
export function cutTake(words: WordTiming[], lineTexts: string[], durationS: number): Cut[] | null {
  const counts = lineTexts.map(lineWordCount);
  if (counts.reduce((a, b) => a + b, 0) !== words.length || counts.some((c) => c === 0)) return null;
  const cuts: Cut[] = [];
  let from = 0;
  counts.forEach((n, i) => {
    const to = from + n;
    const startS = i === 0 ? 0 : (words[from - 1].endS + words[from].startS) / 2;
    const endS = i === counts.length - 1 ? durationS : (words[to - 1].endS + words[to].startS) / 2;
    cuts.push({ startS, endS, from, to });
    from = to;
  });
  return cuts;
}

type Voiced = Pick<SynthesizeResult, "audioPath" | "durationS" | "words" | "visemes" | "voiceId" | "characters" | "costUsd">;

/** Cuts one line out of a take's WAV, with its words and visemes shifted to start at 0. */
export async function cutLine(take: Voiced, cut: Cut, outPath: string): Promise<Voiced> {
  await ffmpeg(["-y", "-i", take.audioPath, "-af", `atrim=start=${cut.startS.toFixed(3)}:end=${cut.endS.toFixed(3)},asetpts=PTS-STARTPTS`, "-c:a", "pcm_s16le", outPath]);
  const durationS = await probeDurationS(outPath);
  const shift = <T extends { startS: number; endS: number }>(x: T): T => ({ ...x, startS: Math.max(0, x.startS - cut.startS), endS: Math.min(durationS, Math.max(0, x.endS - cut.startS)) });
  return {
    audioPath: outPath,
    durationS,
    words: take.words.slice(cut.from, cut.to).map(shift),
    visemes: take.visemes.filter((v) => v.startS >= cut.startS && v.startS < cut.endS).map(shift),
    voiceId: take.voiceId,
    // The take was billed once; record its cost on its first line only.
    characters: cut.from === 0 ? take.characters : 0,
    costUsd: cut.from === 0 ? take.costUsd : 0,
  };
}
