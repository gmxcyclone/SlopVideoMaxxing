import type { Scene, SceneTiming, ShotList, TimedShotList, VisemeTiming, VoiceTraits, WordTiming } from "./schema/shotlist";
import type { StyleProfile } from "./schema/style-profile";
import type { CostTracker } from "./cost";

/* ---------- Shared ---------- */

export type ProgressFn = (fraction: number, message?: string) => void;

export interface ProviderStatus {
  /** Stable id used in settings and records, e.g. "elevenlabs". */
  id: string;
  label: string;
  configured: boolean;
  /** Human-readable reason when not configured, shown verbatim in the UI. */
  reason?: string;
}

/* ---------- Voice ---------- */

export interface VoiceInfo {
  id: string;
  name: string;
  traits: Partial<VoiceTraits>;
  previewUrl?: string;
  /** Provider-specific grouping, e.g. ElevenLabs "premade" | "shared" (library) | "generated". */
  category?: string;
}

export interface SynthesizeRequest {
  text: string;
  voiceId?: string;
  traits?: VoiceTraits;
  /** Provider model to use instead of the provider's default (e.g. ElevenLabs "eleven_multilingual_v2"). */
  model?: string;
  /** Absolute path for the WAV/MP3 output. */
  outPath: string;
}

export interface SynthesizeResult {
  audioPath: string;
  durationS: number;
  /** Word timings relative to audio start. Never empty for non-empty text. */
  words: WordTiming[];
  /** Optional, used for mouth sync when available. */
  visemes: VisemeTiming[];
  voiceId: string;
  characters: number;
  costUsd: number;
}

export interface VoiceProvider {
  readonly id: "elevenlabs" | "kokoro" | (string & {});
  status(): Promise<ProviderStatus>;
  listVoices(): Promise<VoiceInfo[]>;
  /** Choose a voice id for traits when none was stored. */
  pickVoice(traits: VoiceTraits): Promise<string>;
  synthesize(req: SynthesizeRequest, cost: CostTracker): Promise<SynthesizeResult>;
}

/* ---------- Renderers ---------- */

export interface SceneClip {
  sceneIndex: number;
  /** Video-only clip, 1080x1920, 30 fps, exact scene duration. */
  path: string;
  durationS: number;
  costUsd: number;
  /** Which renderer and settings produced it, for the record. */
  producedBy: { renderer: string; details?: Record<string, unknown> };
}

export interface RenderSceneInput {
  shotList: ShotList;
  scene: Scene;
  timing: SceneTiming;
  profile: StyleProfile;
  /** Scratch directory the renderer may write into. */
  workDir: string;
  onProgress?: ProgressFn;
}

export interface Renderer {
  readonly id: "lowpoly3d" | "generative" | (string & {});
  status(): Promise<ProviderStatus>;
  /** Rough cost before rendering, used for spend caps. */
  estimateCostUsd(timed: TimedShotList, profile: StyleProfile): number;
  renderScene(input: RenderSceneInput, cost: CostTracker): Promise<SceneClip>;
}

/* ---------- Generative video model (used by the generative renderer) ---------- */

export interface VideoGenRequest {
  prompt: string;
  durationS: number;
  aspectRatio: "9:16";
  resolution: "480p" | "720p" | "1080p";
  /** Reference images for character consistency. */
  referenceImageUrls?: string[];
  /** First-frame image for image-to-video. */
  imageUrl?: string;
  seed?: number;
  model?: string;
}

export interface VideoGenResult {
  videoUrl: string;
  durationS: number;
  model: string;
  costUsd: number;
}

export interface ImageGenRequest {
  prompt: string;
  aspectRatio: "9:16" | "1:1" | "16:9";
  model?: string;
}

export interface VideoModelProvider {
  readonly id: "higgsfield" | (string & {});
  status(): Promise<ProviderStatus>;
  pricePerSecondUsd(model: string, resolution: string): number;
  generateImage(req: ImageGenRequest, cost: CostTracker): Promise<{ imageUrl: string; costUsd: number }>;
  generateVideo(req: VideoGenRequest, cost: CostTracker, onProgress?: ProgressFn): Promise<VideoGenResult>;
}

/* ---------- LLM ---------- */

export interface LLMMessage {
  role: "user" | "assistant";
  content: string | Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; dataBase64: string }>;
}

export interface LLMRequest {
  system: string;
  messages: LLMMessage[];
  maxTokens?: number;
  /**
   * "writer" uses the strongest configured model for the steps that decide
   * quality (ideas, scripts, the script self-check); "default" for the rest.
   */
  tier?: "default" | "writer";
}

export interface LLMProvider {
  readonly id: "anthropic" | (string & {});
  status(): Promise<ProviderStatus>;
  /** Returns parsed JSON matching the given description; throws on invalid JSON. */
  completeJson<T>(opts: LLMRequest, cost: CostTracker): Promise<T>;
  completeText(opts: LLMRequest, cost: CostTracker): Promise<string>;
}

/* ---------- Transcription ---------- */

export interface TranscriptionProvider {
  readonly id: string;
  status(): Promise<ProviderStatus>;
  transcribe(audioPath: string, cost: CostTracker): Promise<{ text: string; words: WordTiming[]; costUsd: number }>;
}

/* ---------- Trend sources ---------- */

export interface TrendItem {
  platform: "youtube" | "tiktok" | "instagram" | "other";
  externalId: string;
  url: string;
  title: string;
  creator: string;
  thumbnailUrl?: string;
  postedAt?: string;
  views?: number;
  likes?: number;
  durationS?: number;
  tags: string[];
}

export interface TrendQuery {
  keyword?: string;
  niche?: string;
  /** Days back. */
  window?: 1 | 7 | 30;
  limit?: number;
}

export interface TrendSource {
  readonly id: "youtube" | "manual" | "ensembledata" | (string & {});
  readonly platform: TrendItem["platform"];
  status(): Promise<ProviderStatus>;
  search(q: TrendQuery, cost: CostTracker): Promise<TrendItem[]>;
  /** Resolve a pasted URL into an item, when the source recognizes it. */
  resolveUrl?(url: string, cost: CostTracker): Promise<TrendItem | null>;
}

/* ---------- Object storage ---------- */

export interface BlobStore {
  readonly id: string;
  put(key: string, localPath: string, contentType: string): Promise<{ key: string; url: string }>;
  get(key: string, localPath: string): Promise<string>;
  url(key: string): Promise<string>;
  delete(key: string): Promise<void>;
}
