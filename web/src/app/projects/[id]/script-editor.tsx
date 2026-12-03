"use client";

import { Emotion } from "@svm/engine";
import type { Script } from "@svm/db";
import { Collapsible, Field, RowButtons, Select, move, tiny, txt } from "@/components/form";

const EMOTIONS = Emotion.options;

/** Plain-language script editor: title, hook, and a list of spoken lines. */
export function ScriptEditor({ script, onChange }: { script: Script; onChange: (s: Script) => void }) {
  const chars = script.characters;
  const nameOf = (id: string) => chars.find((c) => c.id === id)?.name ?? id;
  const setLine = (i: number, patch: Partial<Script["lines"][number]>) => onChange({ ...script, lines: script.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title">
          <input className={txt} value={script.title} onChange={(e) => onChange({ ...script, title: e.target.value })} />
        </Field>
        <Field label="Hook (first thing the viewer hears)">
          <input className={txt} value={script.hook} onChange={(e) => onChange({ ...script, hook: e.target.value })} />
        </Field>
      </div>

      <div className="text-xs text-foreground/60">
        Cast: {chars.map((c) => c.name).join(", ")}. Change looks and voices on the Characters tab.
      </div>

      <div className="flex flex-col gap-2">
        {script.lines.map((l, i) => (
          <div key={i} className="flex items-start gap-2 rounded-xl border border-foreground/10 p-2">
            <span className="mt-1.5 w-6 shrink-0 text-right font-mono text-[11px] text-foreground/40">{i + 1}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                <Select value={l.characterId} options={chars.map((c) => c.id)} labels={Object.fromEntries(chars.map((c) => [c.id, c.name]))} onChange={(v) => setLine(i, { characterId: v })} />
                <Select value={(l.emotion as (typeof EMOTIONS)[number]) ?? "neutral"} options={EMOTIONS} onChange={(v) => setLine(i, { emotion: v })} />
              </div>
              <textarea className={`${txt} min-h-[44px]`} value={l.text} onChange={(e) => setLine(i, { text: e.target.value })} placeholder={`What ${nameOf(l.characterId)} says`} />
            </div>
            <RowButtons canUp={i > 0} canDown={i < script.lines.length - 1} onUp={() => onChange({ ...script, lines: move(script.lines, i, i - 1) })} onDown={() => onChange({ ...script, lines: move(script.lines, i, i + 1) })} onDelete={() => onChange({ ...script, lines: script.lines.filter((_, k) => k !== i) })} />
          </div>
        ))}
        <button type="button" className={`${tiny} self-start`} onClick={() => onChange({ ...script, lines: [...script.lines, { characterId: chars[0]?.id ?? "", text: "", emotion: "neutral" }] })}>
          + Add line
        </button>
      </div>

      <Collapsible title="Story beats and notes">
        <div className="flex flex-col gap-2">
          {script.beats.map((b, i) => (
            <div key={i} className="flex gap-2">
              <input className={txt} value={b} onChange={(e) => onChange({ ...script, beats: script.beats.map((x, k) => (k === i ? e.target.value : x)) })} />
              <button type="button" className={tiny} onClick={() => onChange({ ...script, beats: script.beats.filter((_, k) => k !== i) })}>
                ✕
              </button>
            </div>
          ))}
          <button type="button" className={`${tiny} self-start`} onClick={() => onChange({ ...script, beats: [...script.beats, ""] })}>
            + Add beat
          </button>
          <Field label="Notes">
            <input className={txt} value={script.notes ?? ""} onChange={(e) => onChange({ ...script, notes: e.target.value })} />
          </Field>
        </div>
      </Collapsible>
    </div>
  );
}
