import type { VoiceProvider } from "@svm/engine";
import { capabilities } from "../../env.js";
import { ElevenLabsVoiceProvider } from "./elevenlabs.js";
import { KokoroVoiceProvider } from "./kokoro.js";

const kokoro = new KokoroVoiceProvider();
const elevenlabs = new ElevenLabsVoiceProvider();

export const voiceProviders: Record<string, VoiceProvider> = { kokoro, elevenlabs };

/**
 * "auto" means ElevenLabs when configured, otherwise Kokoro. The choice is
 * returned so callers can record it on the render and show it in the UI.
 */
export function resolveVoiceProvider(requested: "auto" | "elevenlabs" | "kokoro"): { provider: VoiceProvider; note?: string } {
  if (requested === "elevenlabs") {
    if (!capabilities.voiceElevenLabs.enabled) throw new Error(`ElevenLabs was requested but ${capabilities.voiceElevenLabs.reason}`);
    return { provider: elevenlabs };
  }
  if (requested === "kokoro") return { provider: kokoro };
  if (capabilities.voiceElevenLabs.enabled) return { provider: elevenlabs };
  return { provider: kokoro, note: capabilities.voiceElevenLabs.reason };
}

export { kokoro, elevenlabs };
