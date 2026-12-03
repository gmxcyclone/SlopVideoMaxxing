"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { Capability } from "@svm/engine";
import { Card, Note, StatusPill, btn, btnGhost, input, mono } from "@/components/ui";
import { characterView, deleteCharacterAction, editCharacterChat, pollJobStatus, requestSnapshot, saveCharacterJson, type CharacterCard } from "@/lib/character-actions";

type ChatMsg = { who: "you" | "studio"; text: string };

export function CharacterStudio({ initial, llm }: { initial: CharacterCard; llm: Capability }) {
  const [c, setC] = useState(initial);
  const [json, setJson] = useState(JSON.stringify(initial.character, null, 2));
  const [instruction, setInstruction] = useState("");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const busy = Boolean(jobId) || c.snapshotStatus === "queued" || c.snapshotStatus === "rendering";

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(async () => {
      if (jobId) {
        const r = await pollJobStatus(jobId);
        if (r.ok && r.data.status !== "queued" && r.data.status !== "running") {
          setChat((h) => [...h, { who: "studio", text: r.data.status === "done" ? "Done. Rendering the new snapshot…" : `Could not apply that: ${r.data.error ?? r.data.status}` }]);
          setJobId(null);
        }
      }
      const v = await characterView(c.id);
      if (v.ok) {
        setC(v.data.character);
        setJson(JSON.stringify(v.data.character.character, null, 2));
      }
    }, 2500);
    return () => clearInterval(t);
  }, [busy, jobId, c.id]);

  const send = () =>
    start(async () => {
      const text = instruction.trim();
      if (!text) return;
      setChat((h) => [...h, { who: "you", text }]);
      setInstruction("");
      const r = await editCharacterChat(c.id, text);
      if (!r.ok) return setChat((h) => [...h, { who: "studio", text: r.error }]);
      setJobId(r.data.jobId);
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr_1fr]">
      <Card title={c.name}>
        {c.snapshotUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.snapshotUrl} alt={c.name} className="mx-auto w-full max-w-[320px] rounded-xl border border-foreground/10" />
        ) : (
          <div className="flex aspect-[9/16] w-full max-w-[320px] items-center justify-center rounded-xl bg-foreground/5 text-sm text-foreground/60">
            {c.snapshotStatus === "failed" ? `Snapshot failed: ${c.snapshotError}` : busy ? "Rendering snapshot…" : "No snapshot yet"}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <StatusPill status={c.snapshotStatus} />
          <span className="text-foreground/60">{c.source}</span>
          <button className={btnGhost} disabled={pending || busy} onClick={() => start(async () => { const r = await requestSnapshot(c.id); setMsg(r.ok ? { kind: "ok", text: "Snapshot queued." } : { kind: "error", text: r.error }); if (r.ok) setC({ ...c, snapshotStatus: "queued" }); })}>
            Re-render snapshot
          </button>
        </div>
        {c.description && <p className="mt-3 text-xs text-foreground/60">{c.description}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/create?cast=${c.id}`} className={btn}>
            Create a video with {c.name.split(" ")[0]}
          </Link>
          <form action={deleteCharacterAction.bind(null, c.id)}>
            <button type="submit" className={btnGhost}>
              Delete
            </button>
          </form>
        </div>
        {msg && <div className="mt-3"><Note kind={msg.kind}>{msg.text}</Note></div>}
      </Card>

      <Card title="Adjust by chat">
        <p className="mb-2 text-xs text-foreground/60">Say what to change. Claude edits the character JSON, then the snapshot re-renders (a few cents per change).</p>
        <div className="mb-3 flex max-h-[380px] flex-col gap-2 overflow-y-auto text-sm">
          {chat.length === 0 && <p className="text-foreground/50">e.g. “give her a yellow headwrap and round glasses”, “make him a bit taller with an afro”, “red onesie instead of white vest”</p>}
          {chat.map((m, i) => (
            <div key={i} className={`rounded-xl px-3 py-2 ${m.who === "you" ? "self-end bg-fuchsia-500/15" : "self-start bg-foreground/5"}`}>
              {m.text}
            </div>
          ))}
          {jobId && <div className="self-start rounded-xl bg-foreground/5 px-3 py-2 text-foreground/60">Working…</div>}
        </div>
        {!llm.enabled && <Note kind="warn">{llm.reason}</Note>}
        <div className="flex gap-2">
          <input className={input} value={instruction} onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Change…" disabled={!llm.enabled || Boolean(jobId)} />
          <button className={btn} disabled={pending || !llm.enabled || Boolean(jobId) || !instruction.trim()} onClick={send}>
            Send
          </button>
        </div>
      </Card>

      <Card title="Character JSON">
        <textarea className={`${mono} min-h-[420px]`} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
        <button className={`${btnGhost} mt-3`} disabled={pending || busy} onClick={() => start(async () => { const r = await saveCharacterJson(c.id, json); setMsg(r.ok ? { kind: "ok", text: "Saved. Snapshot queued." } : { kind: "error", text: r.error }); if (r.ok) setC({ ...c, snapshotStatus: "queued" }); })}>
          Save JSON and re-render
        </button>
      </Card>
    </div>
  );
}
