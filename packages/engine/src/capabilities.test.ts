import { describe, expect, it } from "vitest";
import { computeCapabilities } from "./capabilities.js";

describe("capabilities", () => {
  it("disables features with a reason when keys are missing", () => {
    const c = computeCapabilities({});
    expect(c.voiceElevenLabs.enabled).toBe(false);
    expect(c.voiceElevenLabs.reason).toMatch(/ELEVENLABS_API_KEY/);
    expect(c.rendererGenerative.enabled).toBe(false);
    expect(c.voiceKokoro.enabled).toBe(true);
    expect(c.rendererLowPoly.enabled).toBe(true);
    expect(c.urlDownload.enabled).toBe(false);
  });

  it("enables features when keys are present", () => {
    const c = computeCapabilities({ ELEVENLABS_API_KEY: "x", HIGGSFIELD_KEY_ID: "a", HIGGSFIELD_KEY_SECRET: "b", ALLOW_URL_DOWNLOAD: "true" });
    expect(c.voiceElevenLabs.enabled).toBe(true);
    expect(c.rendererGenerative.enabled).toBe(true);
    expect(c.urlDownload.enabled).toBe(true);
  });

  it("accepts HF_CREDENTIALS in id:secret form and rejects malformed values", () => {
    expect(computeCapabilities({ HF_CREDENTIALS: "id:secret" }).rendererGenerative.enabled).toBe(true);
    expect(computeCapabilities({ HF_CREDENTIALS: "idsecret" }).rendererGenerative.enabled).toBe(false);
    expect(computeCapabilities({ HF_CREDENTIALS: "id:" }).rendererGenerative.enabled).toBe(false);
    expect(computeCapabilities({ HIGGSFIELD_KEY_ID: "id:secret" }).rendererGenerative.enabled).toBe(true);
  });

  it("treats whitespace-only keys as missing", () => {
    expect(computeCapabilities({ ELEVENLABS_API_KEY: "   " }).voiceElevenLabs.enabled).toBe(false);
  });
});
