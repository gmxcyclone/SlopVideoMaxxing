import { AnimId, CameraSpec, Emotion, HairStyle, HatStyle, SetId, SfxId, TopStyle, type StyleProfile } from "@svm/engine";

/** Shared prompt fragments for the story steps. Kept in one place so the
 * schema vocabulary (sets, animations, emotions) stays in sync with Zod. */

export function profileBrief(p: StyleProfile): string {
  return [
    `Style profile "${p.name}" (renderer: ${p.renderer}).`,
    `Structure: hook = ${p.structure.hook}; beats = ${p.structure.beats.join(" → ")}; target length ${p.structure.lengthS.min}–${p.structure.lengthS.max} s; ${p.structure.secondsPerScene.min}–${p.structure.secondsPerScene.max} s per scene; POV ${p.structure.pov}; language ${p.structure.language}; tone ${p.structure.tone}; ending ${p.structure.endingDevice}.`,
    `Visual: ${p.visual.renderType}; ${p.visual.characterBuild}; sets ${p.visual.setDesign}; framing ${p.visual.framing}; camera ${p.visual.cameraMovement}; lighting ${p.visual.lighting}.`,
    `Animation: ${p.animation.movement}; gestures ${p.animation.gestures.join(", ")}; cut timing ${p.animation.cutTiming}.`,
    `Audio: narrator voice ${JSON.stringify(p.audio.narratorTraits)}; music ${p.audio.music}; sfx ${p.audio.sfx.join(", ")}.`,
  ].join("\n");
}

export const ORIGINALITY_RULES = `Originality rules (non-negotiable):
- Invent new characters with new names. Never reuse a real creator's characters, catchphrases or scripts.
- Do not reference real people, brands or trademarks.
- Keep it family-safe: no slurs, sexual content, or violence beyond cartoon slapstick.`;

export const VOCAB = {
  sets: SetId.options,
  anims: AnimId.options,
  emotions: Emotion.options,
  sfx: SfxId.options,
  hair: HairStyle.options,
  tops: TopStyle.options,
  hats: HatStyle.options,
  cameraTypes: CameraSpec.shape.type.unwrap().options,
};

export const CHARACTER_SCHEMA = `Character JSON:
{ "id": "short_snake_case", "name": "Display Name",
  "look": { "age": "baby|child|adult|elder", "skin": "#rrggbb", "hair": { "style": one of ${JSON.stringify(VOCAB.hair)}, "color": "#rrggbb", "volume": 0.5–3 (1 normal, 2 big, 3 huge/exaggerated) },
            "outfit": { "top": one of ${JSON.stringify(VOCAB.tops)}, "topColor": "#rrggbb", "accentColor"?: "#rrggbb", "bottomColor"?: "#rrggbb", "hat": one of ${JSON.stringify(VOCAB.hats)}, "hatColors": ["#rrggbb", ...up to 3], "glasses": boolean, "shoesColor"?: "#rrggbb" },
            "build": { "scale": 0.3–2 (baby ≈ 0.6, adult 1, elder 0.95), "headScale": 0.5–2.5 (baby ≈ 1.6), "bodyWidth": 0.5–2, "legLength": 0.3–1.5 (baby ≈ 0.55) } },
  "voice": { "provider": "auto", "voiceId": {}, "traits": { "gender": "male|female|neutral", "pitch": "low|medium|high", "pace": "slow|medium|fast", "energy": "calm|medium|high", "accent": "string" } } }`;

export const SHOTLIST_SCHEMA = `ShotList JSON:
{ "id": "slug", "title": "...", "characters": [Character...],
  "captionStyle": { "sizePx": 60–120, "position": "upper|center|lower", "color": "#rrggbb", "highlightColor": "#rrggbb", "strokeColor": "#000000", "strokePx": 6–12, "wordsPerScreen": 2–4, "uppercase": boolean, "highlightMode": "current_word" },
  "music": { "trackId": "loop_calypso_01", "gainDb": -20 },
  "scenes": [ {
    "index": 0-based sequential integer,
    "set": one of ${JSON.stringify(VOCAB.sets)},
    "overlayText"?: hook text ≤ 60 chars, only on scene 0,
    "camera": { "type": one of ${JSON.stringify(VOCAB.cameraTypes)}, "target": a placed characterId or "set", "distance": 1.5–4 (2–2.6 for close-ups), "height": 0.6–1.5, "angleDeg": -30–30, "distanceEnd"?: for push_in/pull_out },
    "placements": [ { "characterId": "...", "position": [x, 0, z] with x in -2..2 and z in -1.5..1, "facingDeg": -45..45 } ],
    "actions": [ { "characterId": "...", "anim": one of ${JSON.stringify(VOCAB.anims)}, "atS": seconds from scene start, "durationS"?: seconds } ],
    "lines": [ { "characterId": "...", "text": "spoken line ≤ 140 chars, audio tags like [shouts] kept as written", "emotion": one of ${JSON.stringify(VOCAB.emotions)}, "pauseAfterS": 0–0.1 (speech is continuous; never leave silence between lines) } ],
    "sfx": [ { "id": one of ${JSON.stringify(VOCAB.sfx)}, "atS": seconds, "gainDb": -8..0 } ],
    "padS": 0–0.15 (silence after the scene's last line; keep it near 0 so speech is continuous)
  } ] }
Rules: every line speaker, action character and camera target must be in that scene's placements. A scene lasts as long as its spoken lines, so keep scenes short: one or two lines per scene, and a new scene whenever the location, the speaker or the shown object changes. Use at least 3 different sets. The speaking character should face the camera (facingDeg near 0). Non-speaking characters stand slightly behind and to the side.`;
