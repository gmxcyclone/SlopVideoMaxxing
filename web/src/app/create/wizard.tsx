"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Capability } from "@svm/engine";
import { Card, Note, btn, btnGhost, input } from "@/components/ui";
import { createProject, pollJob, requestIdeas } from "@/lib/actions";

type Idea = { title: string; logline: string; hook: string; twist: string; pitch?: string; flaw?: string; escalation?: string };
type Format = "auto" | "skit" | "storytime" | "explainer";

type CastOption = { id: string; name: string; snapshotUrl: string | null; age: string };

export function CreateWizard({ profiles, characters, initialProfileId, initialCast, llm }: { profiles: Array<{ id: string; name: string; renderer: string }>; characters: CastOption[]; initialProfileId?: string; initialCast: string[]; llm: Capability }) {
  const router = useRouter();
  const [profileId, setProfileId] = useState(initialProfileId ?? profiles[0].id);
  const [cast, setCast] = useState<string[]>(initialCast.filter((id) => characters.some((c) => c.id === id)));
  const toggleCast = (id: string) => setCast((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const [topic, setTopic] = useState("");
  const [format, setFormat] = useState<Format>("auto");
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ideaJobId, setIdeaJobId] = useState<string | null>(null);
  const [ideaMsg, setIdeaMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!ideaJobId) return;
    const t = setInterval(async () => {
      const r = await pollJob(ideaJobId);
      if (!r.ok) {
        setError(r.error);
        setIdeaJobId(null);
        return;
      }
      setIdeaMsg(r.data.message);
      if (r.data.status === "done") {
        setIdeas(((r.data.result as { ideas?: Idea[] })?.ideas ?? []) as Idea[]);
        setIdeaJobId(null);
      } else if (r.data.status === "failed" || r.data.status === "paused_cap") {
        setError(r.data.error ?? r.data.message ?? "idea generation stopped");
        setIdeaJobId(null);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [ideaJobId]);

  const go = (idea: Idea | null) =>
    start(async () => {
      setError(null);
      const r = await createProject(profileId, topic, idea, cast, format);
      if (!r.ok) return setError(r.error);
      router.push(`/projects/${r.data.projectId}`);
    });

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_2fr]">
      <div className="flex flex-col gap-4">
        <Card title="1. Style">
          <select className={input} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.renderer})
              </option>
            ))}
          </select>
          <label className="mt-3 block text-xs text-foreground/60">Format</label>
          <select className={input} value={format} onChange={(e) => setFormat(e.target.value as Format)}>
            <option value="auto">From the style (videos up to ~1 min → skit)</option>
            <option value="skit">Skit: 40–60 s, a counter that doubles</option>
            <option value="storytime">Storytime: 2–2.5 min, &quot;you&quot; story with a refrain</option>
            <option value="explainer">Explainer: 50–75 s, informative, true facts told fast and funny</option>
          </select>
        </Card>
        <Card title="2. Cast (optional)">
          {characters.length === 0 ? (
            <p className="text-xs text-foreground/60">No characters in the catalogue yet. The script will invent them, and they'll be added to the catalogue with snapshots.</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-foreground/60">Pick who's in it. The first pick narrates. Leave empty to let the script invent characters.</p>
              <ul className="grid grid-cols-3 gap-2">
                {characters.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => toggleCast(c.id)} className={`w-full overflow-hidden rounded-xl border text-left ${cast.includes(c.id) ? "border-fuchsia-500" : "border-foreground/10"}`}>
                      {c.snapshotUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.snapshotUrl} alt={c.name} className="aspect-[9/16] w-full object-cover" />
                      ) : (
                        <div className="flex aspect-[9/16] items-center justify-center bg-foreground/5 text-[10px] text-foreground/50">no snapshot</div>
                      )}
                      <div className="truncate px-2 py-1 text-[11px]">
                        {cast.indexOf(c.id) === 0 ? "🎙 " : ""}
                        {c.name}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card title="3. Topic">
          <textarea className={`${input} min-h-[96px]`} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Grandma catches me sneaking the last festival from the fridge" />
          {!llm.enabled && <Note kind="warn">{llm.reason}</Note>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} disabled={pending || !llm.enabled || !topic.trim()} onClick={() => go(null)}>
              Write the script
            </button>
            <button
              className={btnGhost}
              disabled={pending || !llm.enabled || !topic.trim() || Boolean(ideaJobId)}
              onClick={() =>
                start(async () => {
                  setError(null);
                  setIdeas(null);
                  const r = await requestIdeas(profileId, topic, format);
                  if (!r.ok) return setError(r.error);
                  setIdeaJobId(r.data.jobId);
                  setIdeaMsg("queued");
                })
              }
            >
              {ideaJobId ? `Thinking… ${ideaMsg ?? ""}` : "Give me 5 ideas"}
            </button>
          </div>
        </Card>
        {error && <Note kind="error">{error}</Note>}
      </div>
      <Card title="4. Pick an idea (optional)">
        {!ideas && !ideaJobId && <p className="text-sm text-foreground/60">Ask for ideas, or skip straight to the script with your topic.</p>}
        {ideaJobId && <p className="text-sm text-foreground/60">Waiting for the worker… make sure `npm run worker` is running.</p>}
        {ideas && (
          <ul className="grid gap-3">
            {ideas.map((i, k) => (
              <li key={k} className="rounded-xl border border-foreground/10 p-4">
                <div className="font-medium">{i.title}</div>
                {i.pitch && <p className="mt-1 text-sm font-medium text-fuchsia-500">“{i.pitch}”</p>}
                <p className="mt-1 text-sm text-foreground/75">{i.logline}</p>
                {(i.flaw || i.escalation) && (
                  <p className="mt-1 text-xs text-foreground/60">
                    {i.flaw ? `${format === "explainer" ? "Question" : "Flaw"}: ${i.flaw}` : ""}
                    {i.flaw && i.escalation ? " · " : ""}
                    {i.escalation ? `${format === "explainer" ? "Facts" : "Escalation"}: ${i.escalation}` : ""}
                  </p>
                )}
                <p className="mt-1 text-xs text-foreground/60">
                  Hook: “{i.hook}” · Twist: {i.twist}
                </p>
                <button className={`${btn} mt-3`} disabled={pending} onClick={() => go(i)}>
                  Use this idea
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
