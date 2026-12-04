"use client";

import { useEffect, useState, useTransition } from "react";
import type { ShotList } from "@svm/engine";
import type { Script } from "@svm/db";
import { Card, Note, StatusPill, btn, btnGhost, input, mono } from "@/components/ui";
import { getProjectView, requestRender, requestShotlist, restoreVersion, saveScript, saveShotlist, type ProjectView } from "@/lib/actions";
import { ScriptEditor } from "./script-editor";
import { ShotlistEditor } from "./shotlist-editor";
import { QaPill, QualityPanel } from "./quality";

type Voice = "auto" | "elevenlabs" | "kokoro";

export function Workspace({ initial }: { initial: ProjectView }) {
  const [view, setView] = useState(initial);
  const [script, setScript] = useState<Script | null>(initial.version?.script ?? null);
  const [shot, setShot] = useState<ShotList | null>(initial.version?.shotlist ?? null);
  const [editedVersion, setEditedVersion] = useState(initial.version?.id ?? null);
  const [dirty, setDirty] = useState<{ script: boolean; shot: boolean }>({ script: false, shot: false });
  const [advanced, setAdvanced] = useState<{ script: boolean; shot: boolean }>({ script: false, shot: false });
  const [jsonText, setJsonText] = useState<{ script: string; shot: string }>({ script: "", shot: "" });
  const [voice, setVoice] = useState<Voice>("auto");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const activeJob = view.jobs.find((j) => j.status === "running" || j.status === "queued");

  /** Apply a fresh view; when the current version changed and nothing is being edited, reload the editors. */
  const applyView = (data: ProjectView) => {
    setView(data);
    if (data.version && data.version.id !== editedVersion) {
      setScript(data.version.script ?? null);
      setShot(data.version.shotlist ?? null);
      setDirty({ script: false, shot: false });
      setEditedVersion(data.version.id);
    }
  };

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

  const openAdvanced = (which: "script" | "shot") => {
    setJsonText((j) => ({ ...j, [which]: JSON.stringify(which === "script" ? script : shot, null, 2) }));
    setAdvanced((a) => ({ ...a, [which]: true }));
  };
  const applyAdvanced = (which: "script" | "shot") => {
    try {
      const parsed = JSON.parse(jsonText[which]);
      if (which === "script") setScript(parsed);
      else setShot(parsed);
      setDirty((d) => ({ ...d, [which]: true }));
      setAdvanced((a) => ({ ...a, [which]: false }));
      setMsg(null);
    } catch (e) {
      setMsg({ kind: "error", text: `That JSON doesn't parse: ${(e as Error).message}` });
    }
  };

  const caps = view.capabilities;
  const lastRender = view.renders.find((r) => r.status === "done");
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

      <Card title="Script">
        {!script && !activeJob && <p className="mb-2 text-sm text-foreground/60">No script yet.</p>}
        {script && !advanced.script && (
          <ScriptEditor
            script={script}
            onChange={(s) => {
              setScript(s);
              setDirty((d) => ({ ...d, script: true }));
            }}
          />
        )}
        {script && advanced.script && (
          <div className="flex flex-col gap-2">
            <textarea className={`${mono} min-h-[360px]`} value={jsonText.script} onChange={(e) => setJsonText((j) => ({ ...j, script: e.target.value }))} spellCheck={false} />
            <div className="flex gap-2">
              <button className={btnGhost} onClick={() => applyAdvanced("script")}>
                Apply JSON
              </button>
              <button className={btnGhost} onClick={() => setAdvanced((a) => ({ ...a, script: false }))}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={btnGhost} disabled={pending || !script || !dirty.script} onClick={() => script && act(() => saveScript(view.project.id, JSON.stringify(script)), "Script saved as a new version.")}>
            {dirty.script ? "Save script changes" : "Script saved"}
          </button>
          <button className={btn} disabled={pending || !script || dirty.script || Boolean(activeJob) || !caps.llm.enabled} title={dirty.script ? "Save your script changes first" : ""} onClick={() => act(() => requestShotlist(view.project.id), "Shot list queued.")}>
            Generate shot list
          </button>
          {script && !advanced.script && (
            <button className="text-xs text-foreground/50 underline" onClick={() => openAdvanced("script")}>
              Advanced (JSON)
            </button>
          )}
        </div>
        {!caps.llm.enabled && <p className="mt-2 text-xs text-amber-600">{caps.llm.reason}</p>}
      </Card>

      <Card title="Shot list">
        {!shot && !activeJob && <p className="mb-2 text-sm text-foreground/60">No shot list yet. Generate one from the script above.</p>}
        {shot && !advanced.shot && (
          <ShotlistEditor
            shotList={shot}
            onChange={(s) => {
              setShot(s);
              setDirty((d) => ({ ...d, shot: true }));
            }}
          />
        )}
        {shot && advanced.shot && (
          <div className="flex flex-col gap-2">
            <textarea className={`${mono} min-h-[360px]`} value={jsonText.shot} onChange={(e) => setJsonText((j) => ({ ...j, shot: e.target.value }))} spellCheck={false} />
            <div className="flex gap-2">
              <button className={btnGhost} onClick={() => applyAdvanced("shot")}>
                Apply JSON
              </button>
              <button className={btnGhost} onClick={() => setAdvanced((a) => ({ ...a, shot: false }))}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={btnGhost} disabled={pending || !shot || !dirty.shot} onClick={() => shot && act(() => saveShotlist(view.project.id, JSON.stringify(shot)), "Shot list saved as a new version.")}>
            {dirty.shot ? "Save shot list changes" : "Shot list saved"}
          </button>
          <select className={`${input} w-auto`} value={voice} onChange={(e) => setVoice(e.target.value as Voice)}>
            <option value="auto">Voice: auto</option>
            <option value="elevenlabs" disabled={!caps.voiceElevenLabs.enabled}>
              Voice: ElevenLabs{caps.voiceElevenLabs.enabled ? "" : " (not configured)"}
            </option>
            <option value="kokoro">Voice: Kokoro (free)</option>
          </select>
          <button className={btn} disabled={pending || !shot || dirty.shot || Boolean(activeJob) || view.queue.paused} title={dirty.shot ? "Save your shot list changes first" : ""} onClick={() => act(() => requestRender(view.project.id, voice), "Render queued.")}>
            Render
          </button>
          {shot && !advanced.shot && (
            <button className="text-xs text-foreground/50 underline" onClick={() => openAdvanced("shot")}>
              Advanced (JSON)
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-foreground/60">
          Renderer: {view.profile.renderer === "lowpoly3d" ? "low-poly 3D (local)" : view.profile.renderer === "cinematic" ? `cinematic fact video (${view.profile.profile.cinematic?.visuals === "maps" ? "maps + drawn icons" : view.profile.profile.cinematic?.images === "placeholder" ? "placeholder images" : view.profile.profile.cinematic?.video === "higgsfield" ? "AI clips" : "AI stills"})` : "generative"}
          {view.profile.renderer === "generative" && !caps.rendererGenerative.enabled ? ` — unavailable: ${caps.rendererGenerative.reason}` : ""}
          {voice === "auto" && !caps.voiceElevenLabs.enabled ? ` · voice will be Kokoro (${caps.voiceElevenLabs.reason})` : ""}
        </p>
      </Card>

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
              <video key={lastRender.id} controls preload="metadata" className="mx-auto max-h-[640px] rounded-xl border border-foreground/10" src={`/api/renders/${lastRender.id}`} />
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
        {lastRender && (
          <div className="mt-6 border-t border-foreground/10 pt-4">
            <div className="mb-3 text-sm font-semibold">Quality gate</div>
            <QualityPanel renderId={lastRender.id} report={lastRender.report} />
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
                  <QaPill report={r.report} />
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
