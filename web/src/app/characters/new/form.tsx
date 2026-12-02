"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Card, Note, btn, input, mono } from "@/components/ui";
import { createCharacterFromJson } from "@/lib/character-actions";

const TEMPLATE = {
  id: "auntie_merle",
  name: "Auntie Merle",
  look: {
    age: "elder",
    skin: "#5a3a22",
    hair: { style: "bun", color: "#bdbdbd" },
    outfit: { top: "dress", topColor: "#6a3fa0", accentColor: "#f2b705", hat: "headwrap", hatColors: ["#f2b705"], glasses: true, shoesColor: "#3a2a1a" },
    build: { scale: 0.95, headScale: 1.25, bodyWidth: 1.3, legLength: 0.9 },
  },
  voice: { provider: "auto", voiceId: {}, traits: { gender: "female", pitch: "low", pace: "slow", energy: "calm", accent: "jamaican" } },
};

export function ManualForm() {
  const router = useRouter();
  const [json, setJson] = useState(JSON.stringify(TEMPLATE, null, 2));
  const [desc, setDesc] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <input className={input} placeholder="Short description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
      <textarea className={`${mono} mt-3 min-h-[480px]`} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
      {err && <Note kind="error">{err}</Note>}
      <button
        className={`${btn} mt-3`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await createCharacterFromJson(json, desc);
            if (!r.ok) return setErr(r.error);
            router.push(`/characters/${r.data.id}`);
          })
        }
      >
        Create and render snapshot
      </button>
    </Card>
  );
}
