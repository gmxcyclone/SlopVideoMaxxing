"use client";

import { useEffect, useState, useTransition } from "react";
import { Card, Note, StatusPill, btn, btnGhost, input, mono } from "@/components/ui";
import { getProjectView, requestRender, requestShotlist, restoreVersion, saveScript, saveShotlist, type ProjectView } from "@/lib/actions";

type Voice = "auto" | "elevenlabs" | "kokoro";

export function Workspace({ initial }: { initial: ProjectView }) {
  const [view, setView] = useState(initial);
  const [scriptText, setScriptText] = useState(initial.version?.script ? JSON.stringify(initial.version.script, null, 2) : "");
  const [shotText, setShotText] = useState(initial.version?.shotlist ? JSON.stringify(initial.version.shotlist, null, 2) : "");
  const [editedVersion, setEditedVersion] = useState(initial.version?.id ?? null);
  const [voice, setVoice] = useState<Voice>("auto");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const activeJob = view.jobs.find((j) => j.status === "running" || j.status === "queued");

  /** Apply a fresh view; when the current version changed, reload both editors from it.
   * Render URLs are signed per request, so keep the first URL seen per render id;
   * otherwise every poll would swap the <video> src and restart playback. */
  const applyView = (data: ProjectView) => {
    setView((prev) => ({
      ...data,
      renders: data.renders.map((r) => {
        const old = prev.renders.find((p) => p.id === r.id);
        return old?.url ? { ...r, url: old.url } : r;
      }),
    }));
    if (data.version && data.version.id !== editedVersion) {
      setScriptText(data.version.script ? JSON.stringify(data.version.script, null, 2) : "");
      setShotText(data.version.shotlist ? JSON.stringify(data.version.shotlist, null, 2) : "");
      setEditedVersion(data.version.id);
    }
  };

  // Poll while something is running; refresh editors when a new version lands.
  useEffect(() => {
    const t = setInterval(async () => {
      const r = await getProjectView(view.project.id);
      if (r.ok) applyView(r.data);
    }, activeJob ? 2500 : 10000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.project.id, activeJob, editedVersion]);

  const act = (fn: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>, okText: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { kind: "ok", text: okText } : { kind: "error", text: r.error });
      const v = await getProjectView(view.project.id);
      if (v.ok) applyView(v.data);
    });

  const caps = view.capabilities;
  const lastRender = view.renders.find((r) => r.status === "done" && r.url);
  const failedRender = view.renders.find((r) => r.status === "failed");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-lg font-semibold">{view.project.title}</span>
        <StatusPill status={view.project.status} />
        <span className="text-foreground/60">style: {view.profile.name}</span>
        <span className="text-foreground/60">cost so far: ${Number(view.project.costUsd).toFixed(3)}</span>
        {view.version && <span className="text-foreground/60">v{view.version.n}</span>}
      </div>

      {view.queue.paused && <Note kind="warn">Queue paused: {view.queue.reason}. Resume it from Settings.</Note>}
      {activeJob && (
        <Note kind="info">
          {activeJob.type.replace("_", " ")} · {Math.round(activeJob.progress * 100)}% · {activeJob.message ?? activeJob.status}
        </Note>
      )}
      {!activeJob && view.jobs[0]?.status === "failed" && <Note kind="error">Last job failed: {view.jobs[0].error}</Note>}
      {!activeJob && view.jobs[0]?.status === "paused_cap" && <Note kind="warn">{view.jobs[0].message}: {view.jobs[0].error}</Note>}
      {msg && <Note kind={msg.kind}>{msg.text}</Note>}

      {view.cast.length > 0 && (
        <Card title="Cast">
          <ul className="flex flex-wrap gap-3">
            {view.cast.map((c) => (
              <li key={c.characterId} className="w-24 text-center text-xs">
                {c.snapshotUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.snapshotUrl} alt={c.name} className="aspect-[9/16] w-full rounded-lg border border-foreground/10 object-cover" />
                ) : (
                  <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg bg-foreground/5 text-[10px] text-foreground/50">{c.snapshotStatus === "none" ? "not in catalogue" : `snapshot ${c.snapshotStatus}…`}</div>
                )}
                <div className="mt-1 truncate">{c.id ? <a href={`/characters/${c.id}`} className="hover:underline">{c.name}</a> : c.name}</div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-foreground/60">Characters render first. Open one to adjust its look by chat before you generate the shot list.</p>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Script">
          {!scriptText && !activeJob && <p className="mb-2 text-sm text-foreground/60">No script yet.</p>}
          <textarea className={`${mono} min-h-[420px]`} value={scriptText} onChange={(e) => setScriptText(e.target.value)} spellCheck={false} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btnGhost} disabled={pending || !scriptText} onClick={() => act(() => saveScript(view.project.id, scriptText), "Script saved as a new version.")}>
              Save script edits
            </button>
            <button className={btn} disabled={pending || !scriptText || Boolean(activeJob) || !caps.llm.enabled} onClick={() => act(() => requestShotlist(view.project.id), "Shot list queued.")}>
              Generate shot list
            </button>
          </div>
          {!caps.llm.enabled && <p className="mt-2 text-xs text-amber-600">{caps.llm.reason}</p>}
        </Card>

        <Card title="Shot list">
          {!shotText && !activeJob && <p className="mb-2 text-sm text-foreground/60">No shot list yet. Generate one from the script, or paste one.</p>}
          <textarea className={`${mono} min-h-[420px]`} value={shotText} onChange={(e) => setShotText(e.target.value)} spellCheck={false} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className={btnGhost} disabled={pending || !shotText} onClick={() => act(() => saveShotlist(view.project.id, shotText), "Shot list saved as a new version.")}>
              Save shot list edits
            </button>
            <select className={`${input} w-auto`} value={voice} onChange={(e) => setVoice(e.target.value as Voice)}>
              <option value="auto">Voice: auto</option>
              <option value="elevenlabs" disabled={!caps.voiceElevenLabs.enabled}>
                Voice: ElevenLabs{caps.voiceElevenLabs.enabled ? "" : " (not configured)"}
              </option>
              <option value="kokoro">Voice: Kokoro (free)</option>
            </select>
            <button className={btn} disabled={pending || !shotText || Boolean(activeJob) || view.queue.paused} onClick={() => act(() => requestRender(view.project.id, voice), "Render queued.")}>
              Render
            </button>
          </div>
          <p className="mt-2 text-xs text-foreground/60">
            Renderer: {view.profile.renderer === "lowpoly3d" ? "low-poly 3D (local)" : "generative"}
            {view.profile.renderer === "generative" && !caps.rendererGenerative.enabled ? ` — unavailable: ${caps.rendererGenerative.reason}` : ""}
            {voice === "auto" && !caps.voiceElevenLabs.enabled ? ` · voice will be Kokoro (${caps.voiceElevenLabs.reason})` : ""}
          </p>
        </Card>
      </div>

      <Card title="Preview">
        {failedRender && !lastRender && <Note kind="error">Render failed: {failedRender.error}</Note>}
        {!lastRender && !failedRender && <p className="text-sm text-foreground/60">No finished render yet.</p>}
        {lastRender && (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <div className="mb-2 text-xs text-foreground/60">
                Your render · {lastRender.durationS?.toFixed(1)} s · voice {lastRender.voiceProvider} · ${Number(lastRender.costUsd).toFixed(3)}
                {(lastRender.report as { voiceNote?: string } | null)?.voiceNote ? ` · ${(lastRender.report as { voiceNote?: string }).voiceNote}` : ""}
              </div>
              <video controls preload="metadata" className="mx-auto max-h-[640px] rounded-xl border border-foreground/10" src={`/api/renders/${lastRender.id}`} />
              <a href={`/api/renders/${lastRender.id}?download=1`} className={`${btn} mt-3 inline-block`}>
                Download MP4
              </a>
            </div>
            <div>
              <div className="mb-2 text-xs text-foreground/60">Reference</div>
              {view.profile.referenceVideoUrl ? (
                <video controls className="mx-auto max-h-[640px] rounded-xl border border-foreground/10" src={view.profile.referenceVideoUrl} />
              ) : (
                <p className="text-sm text-foreground/60">No reference video on this style profile. Add a URL on the profile page to compare side by side.</p>
              )}
            </div>
          </div>
        )}
        {view.renders.length > 1 && (
          <ul className="mt-4 divide-y divide-foreground/10 text-xs">
            {view.renders.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-1.5">
                <span>
                  {new Date(r.createdAt).toLocaleString()} · {r.renderer} · {r.voiceProvider ?? "—"} · ${Number(r.costUsd).toFixed(3)}
                </span>
                <span className="flex items-center gap-2">
                  {r.status === "done" && (
                    <a href={`/api/renders/${r.id}?download=1`} className="underline">
                      download
                    </a>
                  )}
                  <StatusPill status={r.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Versions">
        <ul className="divide-y divide-foreground/10 text-sm">
          {view.versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between py-2">
              <span>
                v{v.n} · {v.note ?? ""} · {new Date(v.createdAt).toLocaleString()} {v.id === view.project.currentVersionId ? "· current" : ""}
              </span>
              {v.id !== view.project.currentVersionId && (
                <button className={btnGhost} disabled={pending} onClick={() => act(() => restoreVersion(view.project.id, v.id), `Restored v${v.n} as a new version.`)}>
                  Restore
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
