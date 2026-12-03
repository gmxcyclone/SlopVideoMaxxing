/**
 * Capability map: computed from environment variables, shown in the UI,
 * and consulted before any paid or provider-specific action. A missing key
 * disables the feature and the reason is displayed verbatim.
 */

export interface Capability {
  id: string;
  label: string;
  enabled: boolean;
  reason?: string;
}

export interface Capabilities {
  voiceElevenLabs: Capability;
  voiceKokoro: Capability;
  rendererLowPoly: Capability;
  rendererGenerative: Capability;
  llm: Capability;
  trendYouTube: Capability;
  trendTikTok: Capability;
  urlDownload: Capability;
}

/** HF_CREDENTIALS="id:secret" (official SDK form), or the split HIGGSFIELD_KEY_ID / HIGGSFIELD_KEY_SECRET pair. */
export function hasHiggsfieldCredentials(env: Record<string, string | undefined>): boolean {
  return higgsfieldCredentials(env) !== null;
}

/** Returns the SDK-form credential string without ever logging it. */
export function higgsfieldCredentials(env: Record<string, string | undefined>): string | null {
  const wellFormed = (s: string | undefined) => {
    const v = s?.trim();
    if (!v) return null;
    const i = v.indexOf(":");
    return i > 0 && i < v.length - 1 ? v : null;
  };
  // HF_CREDENTIALS="id:secret", or the whole pair pasted into HIGGSFIELD_KEY_ID.
  const combined = wellFormed(env.HF_CREDENTIALS) ?? wellFormed(env.HIGGSFIELD_KEY_ID);
  if (combined) return combined;
  const id = env.HIGGSFIELD_KEY_ID?.trim();
  const secret = env.HIGGSFIELD_KEY_SECRET?.trim();
  return id && secret ? `${id}:${secret}` : null;
}

export function computeCapabilities(env: Record<string, string | undefined>): Capabilities {
  const has = (k: string) => Boolean(env[k] && env[k]!.trim());
  return {
    voiceElevenLabs: has("ELEVENLABS_API_KEY")
      ? { id: "voice.elevenlabs", label: "ElevenLabs voice", enabled: true }
      : { id: "voice.elevenlabs", label: "ElevenLabs voice", enabled: false, reason: "ELEVENLABS_API_KEY is not set. The free local Kokoro voice is used instead." },
    voiceKokoro: { id: "voice.kokoro", label: "Kokoro voice (free, local, English only)", enabled: true },
    rendererLowPoly: { id: "renderer.lowpoly3d", label: "Low-poly 3D renderer", enabled: true },
    rendererGenerative: hasHiggsfieldCredentials(env)
      ? { id: "renderer.generative", label: "Generative video renderer (Higgsfield)", enabled: true }
      : { id: "renderer.generative", label: "Generative video renderer (Higgsfield)", enabled: false, reason: "HF_CREDENTIALS (key-id:key-secret) is not set in .env.local." },
    llm: has("ANTHROPIC_API_KEY")
      ? { id: "llm.anthropic", label: "Script and shot-list generation (Claude)", enabled: true }
      : { id: "llm.anthropic", label: "Script and shot-list generation (Claude)", enabled: false, reason: "ANTHROPIC_API_KEY is not set. Scripts, shot lists, edits and reference analysis are unavailable." },
    trendYouTube: has("YOUTUBE_API_KEY")
      ? { id: "trend.youtube", label: "YouTube trend source", enabled: true }
      : { id: "trend.youtube", label: "YouTube trend source", enabled: false, reason: "YOUTUBE_API_KEY is not set." },
    trendTikTok: has("ENSEMBLEDATA_TOKEN")
      ? { id: "trend.tiktok", label: "TikTok trend source (EnsembleData)", enabled: true }
      : { id: "trend.tiktok", label: "TikTok trend source (EnsembleData)", enabled: false, reason: "ENSEMBLEDATA_TOKEN is not set." },
    urlDownload:
      (env.ALLOW_URL_DOWNLOAD ?? "false").toLowerCase() === "true"
        ? { id: "reference.urlDownload", label: "Download references from pasted URLs", enabled: true }
        : { id: "reference.urlDownload", label: "Download references from pasted URLs", enabled: false, reason: "ALLOW_URL_DOWNLOAD is not true. Upload the file instead." },
  };
}
