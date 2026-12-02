"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Capability } from "@svm/engine";
import { Card, Note, btn, btnGhost, input } from "@/components/ui";
import { createProject, pollJob, requestIdeas } from "@/lib/actions";

type Idea = { title: string; logline: string; hook: string; twist: string };

export function CreateWizard({ profiles, initialProfileId, llm }: { profiles: Array<{ id: string; name: string; renderer: string }>; initialProfileId?: string; llm: Capability }) {
  const router = useRouter();
  const [profileId, setProfileId] = useState(initialProfileId ?? profiles[0].id);
  const [topic, setTopic] = useState("");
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
      const r = await createProject(profileId, topic, idea);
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
        </Card>
        <Card title="2. Topic">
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
                  const r = await requestIdeas(profileId, topic);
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
      <Card title="3. Pick an idea (optional)">
        {!ideas && !ideaJobId && <p className="text-sm text-foreground/60">Ask for ideas, or skip straight to the script with your topic.</p>}
        {ideaJobId && <p className="text-sm text-foreground/60">Waiting for the worker… make sure `npm run worker` is running.</p>}
        {ideas && (
          <ul className="grid gap-3">
            {ideas.map((i, k) => (
              <li key={k} className="rounded-xl border border-foreground/10 p-4">
                <div className="font-medium">{i.title}</div>
                <p className="mt-1 text-sm text-foreground/75">{i.logline}</p>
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
