"use client";

import { AnimId, CameraSpec, Emotion, SetId, SfxId, type ShotList } from "@svm/engine";
import { Collapsible, Field, RowButtons, Select, move, sel, tiny, txt } from "@/components/form";

const SETS = SetId.options;
const ANIMS = AnimId.options;
const EMOTIONS = Emotion.options;
const SFX = SfxId.options;
const CAMERAS = CameraSpec.shape.type.unwrap().options;
const CAMERA_LABELS: Record<(typeof CAMERAS)[number], string> = { static: "still", push_in: "push in (zoom closer)", pull_out: "pull out (zoom away)", pan_left: "pan left", pan_right: "pan right", orbit: "orbit around" };
const SET_LABELS: Record<(typeof SETS)[number], string> = { kitchen: "kitchen", bedroom: "bedroom", living_room: "living room", church: "church", barbershop: "barbershop", yard: "yard", classroom: "classroom" };

type Scene = ShotList["scenes"][number];

/** Plain-language shot-list editor: captions, music, and one card per scene. */
export function ShotlistEditor({ shotList, onChange }: { shotList: ShotList; onChange: (s: ShotList) => void }) {
  const chars = shotList.characters;
  const labels = Object.fromEntries(chars.map((c) => [c.id, c.name]));
  const setScene = (i: number, patch: Partial<Scene>) => onChange({ ...shotList, scenes: shotList.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const reindex = (scenes: Scene[]) => scenes.map((s, i) => ({ ...s, index: i }));
  const cs = shotList.captionStyle;

  const newScene = (): Scene => ({
    index: shotList.scenes.length,
    set: "living_room",
    camera: { type: "push_in", target: chars[0]?.id ?? "set", distance: 2.4, height: 1, angleDeg: 0 },
    placements: chars.slice(0, 2).map((c, k) => ({ characterId: c.id, position: [k === 0 ? 0 : -1.3, 0, k === 0 ? 0 : -0.7] as [number, number, number], facingDeg: k === 0 ? 0 : 20 })),
    actions: [],
    lines: chars[0] ? [{ characterId: chars[0].id, text: "", emotion: "neutral", pauseAfterS: 0.3 }] : [],
    sfx: [],
    padS: 0.4,
  });

  return (
    <div className="flex flex-col gap-3">
      <Collapsible title="Captions and music">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Caption position">
            <Select value={cs.position} options={["upper", "center", "lower"] as const} onChange={(v) => onChange({ ...shotList, captionStyle: { ...cs, position: v } })} />
          </Field>
          <Field label="Caption size (px)">
            <input type="number" className={txt} min={20} max={200} value={cs.sizePx} onChange={(e) => onChange({ ...shotList, captionStyle: { ...cs, sizePx: Number(e.target.value) } })} />
          </Field>
          <Field label="Words on screen at once">
            <input type="number" className={txt} min={1} max={8} value={cs.wordsPerScreen} onChange={(e) => onChange({ ...shotList, captionStyle: { ...cs, wordsPerScreen: Number(e.target.value) } })} />
          </Field>
          <Field label="Text color">
            <input type="color" className="h-9 w-full" value={cs.color} onChange={(e) => onChange({ ...shotList, captionStyle: { ...cs, color: e.target.value } })} />
          </Field>
          <Field label="Highlight color (current word)">
            <input type="color" className="h-9 w-full" value={cs.highlightColor} onChange={(e) => onChange({ ...shotList, captionStyle: { ...cs, highlightColor: e.target.value } })} />
          </Field>
          <Field label="Hook banner at the start">
            <select className={sel} value={cs.showHookOverlay ? "on" : "off"} onChange={(e) => onChange({ ...shotList, captionStyle: { ...cs, showHookOverlay: e.target.value === "on" } })}>
              <option value="off">off</option>
              <option value="on">on</option>
            </select>
          </Field>
          <Field label="Music">
            <select className={sel} value={shotList.music?.trackId ?? ""} onChange={(e) => onChange({ ...shotList, music: e.target.value ? { trackId: e.target.value, gainDb: shotList.music?.gainDb ?? -20 } : undefined })}>
              <option value="">none</option>
              <option value="loop_calypso_01">calypso loop (placeholder)</option>
            </select>
          </Field>
          <Field label="Music volume (dB, -40 quiet … 0 loud)">
            <input type="number" className={txt} min={-40} max={0} value={shotList.music?.gainDb ?? -20} disabled={!shotList.music} onChange={(e) => shotList.music && onChange({ ...shotList, music: { ...shotList.music, gainDb: Number(e.target.value) } })} />
          </Field>
        </div>
      </Collapsible>

      {shotList.scenes.map((s, i) => {
        const placed = s.placements.map((p) => p.characterId);
        return (
          <div key={i} className="rounded-xl border border-foreground/10 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-semibold">Scene {i + 1}</div>
              <RowButtons canUp={i > 0} canDown={i < shotList.scenes.length - 1} onUp={() => onChange({ ...shotList, scenes: reindex(move(shotList.scenes, i, i - 1)) })} onDown={() => onChange({ ...shotList, scenes: reindex(move(shotList.scenes, i, i + 1)) })} onDelete={() => onChange({ ...shotList, scenes: reindex(shotList.scenes.filter((_, k) => k !== i)) })} />
            </div>

            <div className="grid gap-2 md:grid-cols-4">
              <Field label="Where">
                <Select value={s.set} options={SETS} labels={SET_LABELS} onChange={(v) => setScene(i, { set: v })} />
              </Field>
              <Field label="Camera">
                <Select value={s.camera.type} options={CAMERAS} labels={CAMERA_LABELS} onChange={(v) => setScene(i, { camera: { ...s.camera, type: v } })} />
              </Field>
              <Field label="Camera on">
                <Select value={s.camera.target} options={["set", ...placed]} labels={{ set: "whole room", ...labels }} onChange={(v) => setScene(i, { camera: { ...s.camera, target: v } })} />
              </Field>
              <Field label={`Distance ${s.camera.distance.toFixed(1)} m (close ↔ wide)`}>
                <input type="range" min={1.2} max={6} step={0.1} value={s.camera.distance} onChange={(e) => setScene(i, { camera: { ...s.camera, distance: Number(e.target.value) } })} />
              </Field>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-foreground/60">In the scene:</span>
              {chars.map((c) => {
                const on = placed.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`rounded-full border px-2 py-0.5 ${on ? "border-fuchsia-500 bg-fuchsia-500/10" : "border-foreground/15 text-foreground/60"}`}
                    onClick={() => {
                      if (on) {
                        if (placed.length === 1) return;
                        setScene(i, {
                          placements: s.placements.filter((p) => p.characterId !== c.id),
                          lines: s.lines.filter((l) => l.characterId !== c.id),
                          actions: s.actions.filter((a) => a.characterId !== c.id),
                          camera: s.camera.target === c.id ? { ...s.camera, target: "set" } : s.camera,
                        });
                      } else {
                        const k = s.placements.length;
                        setScene(i, { placements: [...s.placements, { characterId: c.id, position: [k === 0 ? 0 : k % 2 ? -1.3 : 1.3, 0, k === 0 ? 0 : -0.7], facingDeg: k === 0 ? 0 : k % 2 ? 20 : -20 }] });
                      }
                    }}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-col gap-2">
              <div className="text-xs font-semibold text-foreground/60">Lines</div>
              {s.lines.map((l, li) => (
                <div key={li} className="flex items-start gap-2">
                  <Select value={l.characterId} options={placed} labels={labels} onChange={(v) => setScene(i, { lines: s.lines.map((x, k) => (k === li ? { ...x, characterId: v } : x)) })} />
                  <textarea className={`${txt} min-h-[40px] flex-1`} value={l.text} onChange={(e) => setScene(i, { lines: s.lines.map((x, k) => (k === li ? { ...x, text: e.target.value } : x)) })} />
                  <Select value={l.emotion} options={EMOTIONS} onChange={(v) => setScene(i, { lines: s.lines.map((x, k) => (k === li ? { ...x, emotion: v } : x)) })} />
                  <button type="button" className={tiny} onClick={() => setScene(i, { lines: s.lines.filter((_, k) => k !== li) })}>
                    ✕
                  </button>
                </div>
              ))}
              <button type="button" className={`${tiny} self-start`} onClick={() => setScene(i, { lines: [...s.lines, { characterId: placed[0], text: "", emotion: "neutral", pauseAfterS: 0.3 }] })}>
                + Add line
              </button>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <div className="text-xs font-semibold text-foreground/60">Actions (who does what, when)</div>
                {s.actions.map((a, ai) => (
                  <div key={ai} className="flex items-center gap-2">
                    <Select value={a.characterId} options={placed} labels={labels} onChange={(v) => setScene(i, { actions: s.actions.map((x, k) => (k === ai ? { ...x, characterId: v } : x)) })} />
                    <Select value={a.anim} options={ANIMS} onChange={(v) => setScene(i, { actions: s.actions.map((x, k) => (k === ai ? { ...x, anim: v } : x)) })} />
                    <span className="text-xs text-foreground/60">at</span>
                    <input type="number" className={`${txt} w-20`} min={0} step={0.1} value={a.atS} onChange={(e) => setScene(i, { actions: s.actions.map((x, k) => (k === ai ? { ...x, atS: Number(e.target.value) } : x)) })} />
                    <span className="text-xs text-foreground/60">s</span>
                    <button type="button" className={tiny} onClick={() => setScene(i, { actions: s.actions.filter((_, k) => k !== ai) })}>
                      ✕
                    </button>
                  </div>
                ))}
                <button type="button" className={`${tiny} self-start`} onClick={() => setScene(i, { actions: [...s.actions, { characterId: placed[0], anim: "point", atS: 0.5 }] })}>
                  + Add action
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <div className="text-xs font-semibold text-foreground/60">Sound effects</div>
                {s.sfx.map((f, fi) => (
                  <div key={fi} className="flex items-center gap-2">
                    <Select value={f.id} options={SFX} onChange={(v) => setScene(i, { sfx: s.sfx.map((x, k) => (k === fi ? { ...x, id: v } : x)) })} />
                    <span className="text-xs text-foreground/60">at</span>
                    <input type="number" className={`${txt} w-20`} min={0} step={0.1} value={f.atS} onChange={(e) => setScene(i, { sfx: s.sfx.map((x, k) => (k === fi ? { ...x, atS: Number(e.target.value) } : x)) })} />
                    <span className="text-xs text-foreground/60">s</span>
                    <button type="button" className={tiny} onClick={() => setScene(i, { sfx: s.sfx.filter((_, k) => k !== fi) })}>
                      ✕
                    </button>
                  </div>
                ))}
                <button type="button" className={`${tiny} self-start`} onClick={() => setScene(i, { sfx: [...s.sfx, { id: "pop", atS: 0.2, gainDb: 0 }] })}>
                  + Add sound
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <button type="button" className={`${tiny} self-start`} onClick={() => onChange({ ...shotList, scenes: [...shotList.scenes, newScene()] })}>
        + Add scene
      </button>
    </div>
  );
}
