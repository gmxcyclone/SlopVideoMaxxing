"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Card, Note, btn, input, mono } from "@/components/ui";
import { saveProfile } from "@/lib/actions";

export function ProfileEditor({ id, name, profileJson, referenceVideoUrl }: { id: string; name: string; profileJson: string; referenceVideoUrl: string }) {
  const [json, setJson] = useState(profileJson);
  const [ref, setRef] = useState(referenceVideoUrl);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
      <Card title={name}>
        <p className="mb-2 text-xs text-foreground/60">Every field is editable. Structure drives the script, visual and animation drive the shot list, captions drive the render.</p>
        <textarea className={`${mono} min-h-[560px]`} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
      </Card>
      <div className="flex flex-col gap-4">
        <Card title="Reference video">
          <p className="mb-2 text-xs text-foreground/60">Optional URL of a video to show next to renders for comparison. References with analysis come in Milestone 5.</p>
          <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="https://…/reference.mp4" />
        </Card>
        <button
          className={btn}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveProfile(id, json, ref);
              setMsg(r.ok ? { kind: "ok", text: "Saved." } : { kind: "error", text: r.error });
            })
          }
        >
          {pending ? "Saving…" : "Save profile"}
        </button>
        {msg && <Note kind={msg.kind}>{msg.text}</Note>}
        <Link href={`/create?profile=${id}`} className="text-sm underline">
          Create a video with this style →
        </Link>
      </div>
    </div>
  );
}
