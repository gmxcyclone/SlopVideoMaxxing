"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Capability } from "@svm/engine";
import { Card, Note, StatusPill, btn, btnGhost, input } from "@/components/ui";
import { catalogue, designCharacterAction, importFromProject, pollJobStatus, type CharacterCard } from "@/lib/character-actions";

export function Catalogue({ initial, profiles, projects, llm }: { initial: CharacterCard[]; profiles: Array<{ id: string; name: string }>; projects: Array<{ id: string; title: string }>; llm: Capability }) {
  const router = useRouter();
  const [cards, setCards] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [jobId, setJobId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const busy = cards.some((c) => c.snapshotStatus === "queued" || c.snapshotStatus === "rendering") || Boolean(jobId);

  // Refresh while snapshots or a design job are in flight.
  useEffect(() => {
    const t = setInterval(async () => {
      if (jobId) {
        const r = await pollJobStatus(jobId);
        if (r.ok && (r.data.status === "done" || r.data.status === "failed" || r.data.status === "paused_cap")) {
          setMsg(r.data.status === "done" ? { kind: "ok", text: "Character designed. Snapshot rendering…" } : { kind: "error", text: r.data.error ?? "design failed" });
          setJobId(null);
        }
      }
      if (busy) setCards(await catalogue());
    }, 2500);
    return () => clearInterval(t);
  }, [busy, jobId]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
      <div className="flex flex-col gap-4">
        <Card title="New character">
          <p className="mb-2 text-xs text-foreground/60">Describe the look and voice in plain words. One Claude call designs the JSON, then a snapshot renders locally.</p>
          <input className={input} placeholder="Name, e.g. Auntie Merle" value={name} onChange={(e) => setName(e.target.value)} />
          <textarea className={`${input} mt-2 min-h-[90px]`} placeholder="e.g. Big-hearted Jamaican aunt, 60s, grey bun, purple church dress with gold belt, round glasses, slow warm voice" value={desc} onChange={(e) => setDesc(e.target.value)} />
          <select className={`${input} mt-2`} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                style: {p.name}
              </option>
            ))}
          </select>
          {!llm.enabled && <Note kind="warn">{llm.reason}</Note>}
          <button
            className={`${btn} mt-3`}
            disabled={pending || !llm.enabled || Boolean(jobId) || !name.trim() || !desc.trim()}
            onClick={() =>
              start(async () => {
                setMsg(null);
                const r = await designCharacterAction(name, desc, profileId || null);
                if (!r.ok) return setMsg({ kind: "error", text: r.error });
                setJobId(r.data.jobId);
                setMsg({ kind: "info", text: "Designing…" });
                setName("");
                setDesc("");
              })
            }
          >
            {jobId ? "Designing…" : "Design character"}
          </button>
        </Card>
        <Card title="Add from a project">
          <p className="mb-2 text-xs text-foreground/60">Pull the characters a script already invented into the catalogue (free).</p>
          <select className={input} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button
            className={`${btnGhost} mt-3`}
            disabled={pending || !projectId}
            onClick={() =>
              start(async () => {
                const r = await importFromProject(projectId);
                setMsg(r.ok ? { kind: "ok", text: `Added ${r.data.added} character${r.data.added === 1 ? "" : "s"}.` } : { kind: "error", text: r.error });
                setCards(await catalogue());
              })
            }
          >
            Import characters
          </button>
        </Card>
        {msg && <Note kind={msg.kind}>{msg.text}</Note>}
        <Link href="/characters/new" className="text-sm underline">
          Or paste Character JSON by hand →
        </Link>
      </div>

      <Card title={`Catalogue (${cards.length})`}>
        {selected.length > 0 && (
          <div className="mb-3 flex items-center gap-3 text-sm">
            <span>{selected.length} selected</span>
            <button className={btn} onClick={() => router.push(`/create?cast=${selected.join(",")}`)}>
              Create a video with them
            </button>
            <button className={btnGhost} onClick={() => setSelected([])}>
              Clear
            </button>
          </div>
        )}
        {cards.length === 0 ? (
          <p className="text-sm text-foreground/60">No characters yet. Design one, or import from a project.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {cards.map((c) => (
              <li key={c.id} className={`overflow-hidden rounded-2xl border ${selected.includes(c.id) ? "border-fuchsia-500" : "border-foreground/10"}`}>
                <button className="block w-full" onClick={() => toggle(c.id)} title="Select for a video">
                  {c.snapshotUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.snapshotUrl} alt={c.name} className="aspect-[9/16] w-full object-cover" />
                  ) : (
                    <div className="flex aspect-[9/16] w-full items-center justify-center bg-foreground/5 text-xs text-foreground/60">
                      {c.snapshotStatus === "failed" ? `snapshot failed: ${c.snapshotError ?? ""}` : c.snapshotStatus === "none" ? "no snapshot" : `snapshot ${c.snapshotStatus}…`}
                    </div>
                  )}
                </button>
                <div className="flex items-center justify-between gap-2 p-2 text-xs">
                  <Link href={`/characters/${c.id}`} className="truncate font-medium hover:underline">
                    {c.name}
                  </Link>
                  <StatusPill status={c.snapshotStatus} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-foreground/60">Click a card to select it for a video; click the name to open and edit it.</p>
      </Card>
    </div>
  );
}
