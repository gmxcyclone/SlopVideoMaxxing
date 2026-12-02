"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { listVoiceOptions, setCharacterVoice, type VoiceOption } from "@/lib/voice-actions";
import { sel, tiny } from "@/components/form";

/**
 * Voice dropdown for one character with a preview button. Saves straight to
 * the catalogue, so the choice applies to every future render.
 */
export function VoicePicker({ characterId, current, compact = false, onSaved }: { characterId: string; current: { provider: string; voiceId: Record<string, string> }; compact?: boolean; onSaved?: (value: string) => void }) {
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [value, setValue] = useState(current.voiceId.elevenlabs ? `elevenlabs:${current.voiceId.elevenlabs}` : current.voiceId.kokoro ? `kokoro:${current.voiceId.kokoro}` : "auto");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    listVoiceOptions().then((r) => {
      setVoices(r.voices);
      if (r.note) setNote(r.note);
    });
  }, []);

  const selected = voices?.find((v) => `${v.provider}:${v.id}` === value);
  const groups: Array<[string, VoiceOption[]]> = voices
    ? [
        ["My voice library (ElevenLabs)", voices.filter((v) => v.group === "library")],
        ["Built-in (ElevenLabs)", voices.filter((v) => v.group === "premade")],
        ["Kokoro (free, local)", voices.filter((v) => v.group === "kokoro")],
      ]
    : [];

  const save = (next: string) => {
    setValue(next);
    start(async () => {
      const [provider, id] = next === "auto" ? ["auto", null] : (next.split(":") as ["elevenlabs" | "kokoro", string]);
      const r = await setCharacterVoice(characterId, provider as "elevenlabs" | "kokoro" | "auto", id);
      setMsg(r.ok ? "saved" : r.error);
      if (r.ok) onSaved?.(next);
      setTimeout(() => setMsg(null), 1500);
    });
  };

  const preview = () => {
    if (!selected?.previewUrl) return;
    audio.current?.pause();
    audio.current = new Audio(selected.previewUrl);
    void audio.current.play();
  };

  return (
    <div className={`flex ${compact ? "flex-col gap-1" : "items-center gap-2"}`}>
      <select className={`${sel} ${compact ? "w-full text-xs" : ""}`} value={value} onChange={(e) => save(e.target.value)} disabled={pending || !voices}>
        <option value="auto">Auto (match by accent/gender)</option>
        {groups.map(([label, list]) =>
          list.length ? (
            <optgroup key={label} label={label}>
              {list.map((v) => (
                <option key={`${v.provider}:${v.id}`} value={`${v.provider}:${v.id}`}>
                  {v.name}
                  {v.gender || v.accent ? ` · ${[v.gender, v.accent, v.age].filter(Boolean).join(", ")}` : ""}
                </option>
              ))}
            </optgroup>
          ) : null,
        )}
      </select>
      <div className="flex items-center gap-2">
        <button type="button" className={tiny} onClick={preview} disabled={!selected?.previewUrl} title={selected?.previewUrl ? "Play preview" : "No preview for this voice"}>
          ▶ preview
        </button>
        {msg && <span className="text-[11px] text-foreground/60">{msg}</span>}
      </div>
      {note && <span className="text-[11px] text-amber-600">{note}</span>}
    </div>
  );
}
