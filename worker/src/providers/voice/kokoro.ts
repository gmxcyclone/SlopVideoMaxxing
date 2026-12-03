import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import type { CostTracker, ProviderStatus, SynthesizeRequest, SynthesizeResult, VoiceInfo, VoiceProvider, VoiceTraits } from "@svm/engine";
import { CACHE_DIR } from "../../env";
import { headttsToTimings, shiftTimings, stripAudioTags } from "./alignment";
import { probeDurationS, toWav } from "../../ffmpeg";

/**
 * Free, local voice: Kokoro-82M through the HeadTTS Node server
 * (MIT; model Apache-2.0). English only. Word and viseme timestamps come
 * straight from the model's timestamped ONNX export. First run downloads
 * ~330 MB of weights from Hugging Face into the transformers cache.
 */

const require = createRequire(import.meta.url);
const HEADTTS_DIR = dirname(require.resolve("@met4citizen/headtts/package.json"));
const PORT = Number(process.env.KOKORO_PORT ?? 8882);
const MAX_CHARS = 450; // server limit is 500 per input item

/** Kokoro English voices with rough traits for matching. */
const VOICES: VoiceInfo[] = [
  { id: "af_bella", name: "Bella", traits: { gender: "female", pitch: "medium", energy: "high" } },
  { id: "af_heart", name: "Heart", traits: { gender: "female", pitch: "medium", energy: "medium" } },
  { id: "af_nicole", name: "Nicole", traits: { gender: "female", pitch: "medium", energy: "calm" } },
  { id: "af_sarah", name: "Sarah", traits: { gender: "female", pitch: "low", energy: "medium" } },
  { id: "am_fenrir", name: "Fenrir", traits: { gender: "male", pitch: "low", energy: "high" } },
  { id: "am_michael", name: "Michael", traits: { gender: "male", pitch: "medium", energy: "medium" } },
  { id: "am_adam", name: "Adam", traits: { gender: "male", pitch: "high", energy: "high" } },
  { id: "bf_emma", name: "Emma", traits: { gender: "female", pitch: "medium", energy: "calm" } },
  { id: "bm_george", name: "George", traits: { gender: "male", pitch: "low", energy: "calm" } },
];

export class KokoroVoiceProvider implements VoiceProvider {
  readonly id = "kokoro" as const;
  private proc: ChildProcess | null = null;
  private ready: Promise<void> | null = null;

  async status(): Promise<ProviderStatus> {
    return { id: this.id, label: "Kokoro (free, local, English only)", configured: true };
  }

  async listVoices(): Promise<VoiceInfo[]> {
    return VOICES;
  }

  async pickVoice(traits: VoiceTraits): Promise<string> {
    const scored = VOICES.map((v) => {
      let s = 0;
      if (v.traits.gender === traits.gender) s += 3;
      if (v.traits.pitch === traits.pitch) s += 2;
      if (v.traits.energy === traits.energy) s += 1;
      return { v, s };
    }).sort((a, b) => b.s - a.s);
    return scored[0].v.id;
  }

  async synthesize(req: SynthesizeRequest, cost: CostTracker): Promise<SynthesizeResult> {
    await this.ensureServer();
    const voiceId = req.voiceId ?? (await this.pickVoice(req.traits ?? ({} as VoiceTraits)));
    const speed = req.traits?.pace === "fast" ? 1.15 : req.traits?.pace === "slow" ? 0.9 : 1.0;
    // Kokoro can't perform ElevenLabs audio tags and would read them aloud.
    const chunks = splitText(stripAudioTags(req.text), MAX_CHARS);

    const wavParts: string[] = [];
    let words: SynthesizeResult["words"] = [];
    let visemes: SynthesizeResult["visemes"] = [];
    let offsetS = 0;
    await mkdir(dirname(req.outPath), { recursive: true });

    for (let i = 0; i < chunks.length; i++) {
      const res = await fetch(`http://127.0.0.1:${PORT}/v1/synthesize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: chunks[i], voice: voiceId, language: "en-us", speed, audioEncoding: "wav" }),
      });
      if (!res.ok) throw new Error(`Kokoro server error ${res.status}: ${await res.text()}`);
      const msg = (await res.json()) as { audio: string; words?: string[]; wtimes?: number[]; wdurations?: number[]; visemes?: string[]; vtimes?: number[]; vdurations?: number[]; error?: string };
      if (msg.error) throw new Error(`Kokoro: ${msg.error}`);
      const part = req.outPath.replace(/\.wav$/i, "") + `.part${i}.wav`;
      await writeFile(part, Buffer.from(msg.audio, "base64"));
      const t = headttsToTimings(msg);
      words = words.concat(shiftTimings(t.words, offsetS));
      visemes = visemes.concat(shiftTimings(t.visemes, offsetS));
      offsetS += await probeDurationS(part);
      wavParts.push(part);
    }

    if (wavParts.length === 1) {
      await toWav(wavParts[0], req.outPath);
    } else {
      const list = req.outPath + ".txt";
      await writeFile(list, wavParts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
      const { ffmpeg } = await import("../../ffmpeg");
      await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", req.outPath]);
    }
    const durationS = await probeDurationS(req.outPath);
    if (words.length === 0) throw new Error("Kokoro returned no word timings");

    cost.record({ provider: "kokoro", kind: "tts", units: req.text.length, unitLabel: "chars", usd: 0 });
    return { audioPath: req.outPath, durationS, words, visemes, voiceId, characters: req.text.length, costUsd: 0 };
  }

  /** Start headtts-node once per process and wait until it answers. */
  private ensureServer(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      if (await this.ping()) return; // already running (another process or a previous run)
      const cfgPath = resolve(CACHE_DIR, "headtts-node.json");
      await mkdir(CACHE_DIR, { recursive: true });
      const voiceDir = await ensureVoices();
      const cfg = {
        server: { port: PORT, certFile: null, keyFile: null, websocket: false, rest: true, connectionTimeout: 20000, corsOrigin: "*" },
        tts: {
          threads: 1,
          transformersModule: "@huggingface/transformers",
          model: "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped",
          dtype: "fp32",
          device: "cpu",
          styleDim: 256,
          frameRate: 40,
          audioSampleRate: 24000,
          languages: ["en-us"],
          dictionaryPath: resolve(HEADTTS_DIR, "dictionaries").replace(/\\/g, "/"),
          voicePath: voiceDir.replace(/\\/g, "/"),
          voices: VOICES.map((v) => v.id),
          deltaStart: -10,
          deltaEnd: 10,
          defaults: { voice: "af_bella", language: "en-us", speed: 1, audioEncoding: "wav" },
        },
        trace: 0,
      };
      await writeFile(cfgPath, JSON.stringify(cfg, null, 2));
      const entry = resolve(HEADTTS_DIR, "modules/headtts-node.mjs");
      this.proc = spawn(process.execPath, [entry, "--config", cfgPath], {
        cwd: HEADTTS_DIR,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, HF_HUB_CACHE: resolve(CACHE_DIR, "hf") },
      });
      let log = "";
      this.proc.stdout?.on("data", (d) => (log += d.toString()));
      this.proc.stderr?.on("data", (d) => (log += d.toString()));
      this.proc.on("exit", (code) => {
        this.ready = null;
        if (code && code !== 0) console.error(`[kokoro] headtts-node exited ${code}\n${log.slice(-2000)}`);
      });
      process.on("exit", () => this.proc?.kill());
      const deadline = Date.now() + 10 * 60_000; // first run downloads the model
      while (Date.now() < deadline) {
        if (await this.ping()) return;
        if (this.proc.exitCode !== null) throw new Error(`headtts-node exited early (${this.proc.exitCode}):\n${log.slice(-2000)}`);
        await new Promise((r) => setTimeout(r, 1000));
      }
      throw new Error(`Kokoro server did not become ready in time.\n${log.slice(-2000)}`);
    })();
    return this.ready;
  }

  private async ping(): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/v1/synthesize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: "ok", voice: "af_bella", audioEncoding: "wav" }),
        signal: AbortSignal.timeout(30_000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async shutdown(): Promise<void> {
    this.proc?.kill();
    this.proc = null;
    this.ready = null;
  }
}

const VOICE_BASE_URL = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/voices/";

/** HeadTTS reads voice style vectors from disk; fetch them once into the cache. */
async function ensureVoices(): Promise<string> {
  const dir = resolve(CACHE_DIR, "kokoro-voices");
  await mkdir(dir, { recursive: true });
  for (const v of VOICES) {
    const file = resolve(dir, `${v.id}.bin`);
    if (existsSync(file) && statSync(file).size > 10_000) continue;
    const res = await fetch(VOICE_BASE_URL + `${v.id}.bin`);
    if (!res.ok) throw new Error(`could not download Kokoro voice ${v.id}: ${res.status}`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
  }
  return dir;
}

/** Split on sentence boundaries so each chunk stays under the server limit. */
export function splitText(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = s;
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length ? out : [text];
}
