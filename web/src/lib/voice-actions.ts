"use server";

import { getCharacter, updateCharacter } from "@svm/db";
import { assertAuthed, capabilities, env } from "./server";

/** Voice options for pickers: the ElevenLabs account's voices (with previews) plus the free Kokoro set. */
export interface VoiceOption {
  provider: "elevenlabs" | "kokoro";
  id: string;
  name: string;
  /** "library" (added from the voice library), "premade" (built-in), or "kokoro". */
  group: string;
  gender?: string;
  accent?: string;
  age?: string;
  previewUrl?: string;
}

const KOKORO: VoiceOption[] = [
  ["af_bella", "Bella", "female"], ["af_heart", "Heart", "female"], ["af_nicole", "Nicole (Kokoro)", "female"], ["af_sarah", "Sarah", "female"],
  ["am_fenrir", "Fenrir", "male"], ["am_michael", "Michael", "male"], ["am_adam", "Adam", "male"], ["bf_emma", "Emma", "female"], ["bm_george", "George", "male"],
].map(([id, name, gender]) => ({ provider: "kokoro" as const, id, name, group: "kokoro", gender, accent: "american/british" }));

let cache: { at: number; voices: VoiceOption[] } | null = null;

export async function listVoiceOptions(): Promise<{ voices: VoiceOption[]; elevenlabs: boolean; note?: string }> {
  await assertAuthed();
  const caps = capabilities();
  if (!caps.voiceElevenLabs.enabled) return { voices: KOKORO, elevenlabs: false, note: caps.voiceElevenLabs.reason };
  if (cache && Date.now() - cache.at < 60_000) return { voices: cache.voices, elevenlabs: true };
  const res = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", { headers: { "xi-api-key": env().ELEVENLABS_API_KEY! } });
  if (!res.ok) return { voices: KOKORO, elevenlabs: false, note: `ElevenLabs voices request failed: ${res.status}` };
  const data = (await res.json()) as { voices: Array<{ voice_id: string; name: string; category?: string; preview_url?: string; labels?: Record<string, string> }> };
  const el: VoiceOption[] = data.voices
    .map((v) => ({
      provider: "elevenlabs" as const,
      id: v.voice_id,
      name: v.name,
      group: v.category === "premade" ? "premade" : "library",
      gender: v.labels?.gender,
      accent: v.labels?.accent,
      age: v.labels?.age,
      previewUrl: v.preview_url,
    }))
    .sort((a, b) => (a.group === b.group ? a.name.localeCompare(b.name) : a.group === "library" ? -1 : 1));
  cache = { at: Date.now(), voices: [...el, ...KOKORO] };
  return { voices: cache.voices, elevenlabs: true };
}

/** Pin a voice on a catalogue character. Renders always use the catalogue's choice. */
export async function setCharacterVoice(characterId: string, provider: "elevenlabs" | "kokoro" | "auto", voiceId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await assertAuthed();
    const row = await getCharacter(characterId);
    if (!row) return { ok: false, error: "Character not found." };
    const voice = { ...row.character.voice };
    const ids = { ...voice.voiceId };
    if (provider === "auto") {
      delete ids.elevenlabs;
      delete ids.kokoro;
      voice.provider = "auto";
    } else if (voiceId) {
      ids[provider] = voiceId;
      voice.provider = provider;
    }
    voice.voiceId = ids;
    await updateCharacter(characterId, { character: { ...row.character, voice } });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
