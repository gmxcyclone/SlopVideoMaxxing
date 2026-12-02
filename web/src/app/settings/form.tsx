"use client";

import { useState, useTransition } from "react";
import { Note, btn, btnGhost, input } from "@/components/ui";
import { resumeQueueAction, saveSpendSettings } from "@/lib/actions";

export function SettingsForm({ spend, queue, spentTodayUsd }: { spend: { perVideoUsd: number; perDayUsd: number }; queue: { paused: boolean; reason?: string }; spentTodayUsd: number }) {
  const [perVideo, setPerVideo] = useState(String(spend.perVideoUsd));
  const [perDay, setPerDay] = useState(String(spend.perDayUsd));
  const [paused, setPaused] = useState(queue);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex items-center justify-between gap-3">
        <span>Per video (USD)</span>
        <input className={`${input} w-32`} value={perVideo} onChange={(e) => setPerVideo(e.target.value)} />
      </label>
      <label className="flex items-center justify-between gap-3">
        <span>Per day (USD)</span>
        <input className={`${input} w-32`} value={perDay} onChange={(e) => setPerDay(e.target.value)} />
      </label>
      <p className="text-xs text-foreground/60">Spent today (UTC): ${spentTodayUsd.toFixed(3)}. Every paid call is checked before it runs; crossing a cap stops the job and pauses the queue.</p>
      <div className="flex gap-2">
        <button
          className={btn}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveSpendSettings(Number(perVideo), Number(perDay));
              setMsg(r.ok ? { kind: "ok", text: "Saved." } : { kind: "error", text: r.error });
            })
          }
        >
          Save caps
        </button>
        {paused.paused && (
          <button
            className={btnGhost}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await resumeQueueAction();
                if (r.ok) setPaused({ paused: false });
                setMsg(r.ok ? { kind: "ok", text: "Queue resumed. Re-run the stopped job from its project page." } : { kind: "error", text: r.error });
              })
            }
          >
            Resume queue
          </button>
        )}
      </div>
      {paused.paused && <Note kind="warn">Queue is paused: {paused.reason}</Note>}
      {msg && <Note kind={msg.kind}>{msg.text}</Note>}
    </div>
  );
}
