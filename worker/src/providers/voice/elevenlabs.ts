import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { PRICES, type CostTracker, type ProviderStatus, type SynthesizeRequest, type SynthesizeResult, type VoiceInfo, type VoiceProvider, type VoiceTraits } from "@svm/engine";
import { env } from "../../env";
import { charsToWords, stripAudioTags, wordsToVisemes } from "./alignment";
import { probeDurationS, toWav } from "../../ffmpeg";

/**
 * ElevenLabs text-to-speech with character-level timestamps. Uses the REST
 * endpoint directly (small surface, no SDK coupling). Default model is
 * eleven_v3: verified on 2026-12-02 that /with-timestamps returns alignment
 * for it, and it reads dialect spelling (patois) far better than v2.
 * Override with ELEVENLABS_MODEL_ID.
 *
 * Voice matching picks a stock or library voice by traits (accent first).
 * No cloning. Library voices need a paid ElevenLabs plan for API use.
 */
const MODEL = env.ELEVENLABS_MODEL_ID ?? "eleven_v3";

export class ElevenLabsVoiceProvider implements VoiceProvider {
  readonly id = "elevenlabs" as const;
  private voicesCache: VoiceInfo[] | null = null;

  private key(): string {
    const k = env.ELEVENLABS_API_KEY?.trim();
    if (!k) throw new Error("ElevenLabs is not configured: ELEVENLABS_API_KEY is not set.");
    return k;
  }

  async status(): Promise<ProviderStatus> {
    const configured = Boolean(env.ELEVENLABS_API_KEY?.trim());
    return { id: this.id, label: "ElevenLabs", configured, reason: configured ? undefined : "ELEVENLABS_API_KEY is not set." };
  }

  async listVoices(): Promise<VoiceInfo[]> {
    if (this.voicesCache) return this.voicesCache;
    const res = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", { headers: { "xi-api-key": this.key() } });
    if (!res.ok) throw new Error(`ElevenLabs voices: ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { voices: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string }> };
    this.voicesCache = data.voices.map((v) => ({
      id: v.voice_id,
      name: v.name,
      previewUrl: v.preview_url,
      category: v.category,
      traits: {
        gender: (v.labels?.gender as VoiceTraits["gender"]) ?? "neutral",
        accent: v.labels?.accent ?? "neutral",
        energy: /energetic|excited|upbeat/i.test(v.labels?.descriptive ?? v.labels?.description ?? "") ? "high" : "medium",
      },
    }));
    return this.voicesCache;
  }

  async pickVoice(traits: VoiceTraits): Promise<string> {
    const voices = await this.listVoices();
    const paid = await this.isPaidPlan();
    const scored = voices
      // Library voices only work via the API on paid plans; skip them on the free tier.
      .filter((v) => paid || v.category !== "shared")
      .map((v) => {
        let s = 0;
        if (v.traits.gender === traits.gender) s += 3;
        if (traits.accent !== "neutral" && (v.traits.accent ?? "").toLowerCase().includes(traits.accent.toLowerCase())) s += 4;
        if (v.traits.energy === traits.energy) s += 1;
        return { v, s };
      })
      .sort((a, b) => b.s - a.s);
    if (!scored.length) throw new Error("ElevenLabs returned no usable voices for this account.");
    return scored[0].v.id;
  }

  private paidCache: boolean | null = null;
  /** Free tier cannot use voice-library voices through the API. */
  private async isPaidPlan(): Promise<boolean> {
    if (this.paidCache !== null) return this.paidCache;
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": this.key() } });
    const tier = res.ok ? ((await res.json()) as { tier?: string }).tier : undefined;
    this.paidCache = Boolean(tier && tier !== "free");
    return this.paidCache;
  }

  async synthesize(req: SynthesizeRequest, cost: CostTracker): Promise<SynthesizeResult> {
    const voiceId = req.voiceId ?? (await this.pickVoice(req.traits ?? ({ gender: "neutral", pitch: "medium", pace: "medium", energy: "medium", accent: "neutral" } as VoiceTraits)));
    const est = req.text.length * PRICES.elevenlabs.perCharacter;
    cost.assertCanSpend(est);

    const speed = req.traits?.pace === "fast" ? 1.1 : req.traits?.pace === "slow" ? 0.9 : 1.0;
    // v3 accepts stability only as 0 (creative), 0.5 (natural) or 1 (robust) and ignores style/speed.
    const model = req.model ?? MODEL;
    const isV3 = /^eleven_v3/.test(model);
    const voice_settings = isV3
      ? { stability: req.traits?.energy === "high" ? 0.0 : 0.5, similarity_boost: 0.8 }
      : { stability: 0.45, similarity_boost: 0.8, style: req.traits?.energy === "high" ? 0.6 : 0.2, speed };
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": this.key(), "content-type": "application/json" },
      // Only v3 performs audio tags; older models would read "[shouts]" aloud.
      body: JSON.stringify({ text: isV3 ? req.text : stripAudioTags(req.text), model_id: model, voice_settings }),
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 402 && /library voices/i.test(body)) {
        throw new Error(`ElevenLabs refused voice ${voiceId}: library voices need a paid ElevenLabs plan for API use (Starter or above). Pick a built-in voice or upgrade the plan.`);
      }
      throw new Error(`ElevenLabs TTS: ${res.status} ${body}`);
    }
    const data = (await res.json()) as {
      audio_base64: string;
      alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | null;
    };
    if (!data.alignment) throw new Error("ElevenLabs returned no alignment; cannot build captions.");

    await mkdir(dirname(req.outPath), { recursive: true });
    const mp3 = req.outPath.replace(/\.wav$/i, "") + ".mp3";
    await writeFile(mp3, Buffer.from(data.audio_base64, "base64"));
    await toWav(mp3, req.outPath);
    const durationS = await probeDurationS(req.outPath);

    const words = charsToWords(data.alignment.characters, data.alignment.character_start_times_seconds, data.alignment.character_end_times_seconds);
    const visemes = wordsToVisemes(words);
    const chars = req.text.length;
    const usd = chars * PRICES.elevenlabs.perCharacter;
    cost.record({ provider: "elevenlabs", kind: "tts", units: chars, unitLabel: "chars", usd, note: model });
    return { audioPath: req.outPath, durationS, words, visemes, voiceId, characters: chars, costUsd: usd };
  }
}
