/**
 * Quality-gate results for one render (worker/src/qa writes them into
 * renders.report.qa). Shows pass / needs work, every reason, the measured
 * metrics against their targets, and the contact sheet.
 */

/** The parts of the worker's QaReport this panel reads. */
export interface QaView {
  durationS: number;
  gate: { status: "pass" | "needs_work"; reasons: string[]; warnings: string[] };
  cuts: { shots: number; medianShotS: number; longestShotS: number; firstCutS: number };
  sound: { soundCoveragePct: number; pausesOver04: number };
  speech: { wordsPerSecond: number; sentencesPerMinute: number };
  counts: { sfx: number; locations: number; escalationSteps: number };
  loudness: { integratedLufs: number | null; truePeakDbtp: number | null };
  contactSheetKey?: string;
}

export function qaOf(report: unknown): QaView | { error: string } | null {
  const qa = (report as { qa?: unknown } | null)?.qa;
  if (!qa || typeof qa !== "object") return null;
  if ("error" in qa) return { error: String((qa as { error: unknown }).error) };
  return "gate" in qa ? (qa as QaView) : null;
}

export function QaPill({ report }: { report: unknown }) {
  const qa = qaOf(report);
  if (!qa) return null;
  const pass = "gate" in qa && qa.gate.status === "pass";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${pass ? "bg-green-500/15 text-green-500" : "bg-amber-500/15 text-amber-500"}`}>
      {"error" in qa ? "qa error" : pass ? "qa pass" : "needs work"}
    </span>
  );
}

const row = (label: string, value: string, target: string, ok: boolean) => ({ label, value, target, ok });

export function QualityPanel({ renderId, report }: { renderId: string; report: unknown }) {
  const qa = qaOf(report);
  if (!qa) return <p className="text-sm text-foreground/60">No quality check on this render (it was made before the quality gate existed). Run <code>npm run qa -w worker -- --render {renderId.slice(0, 8)} --save</code> to add one.</p>;
  if ("error" in qa) return <p className="text-sm text-red-500">The quality check crashed on this render: {qa.error}</p>;

  const len = qa.durationS;
  const rows = [
    row("Length", `${len.toFixed(1)}s`, "skit 40–60s · storytime 120–165s · explainer 50–75s", (len >= 40 && len <= 60) || (len >= 120 && len <= 165) || (len >= 50 && len <= 75)),
    row("Shots", String(qa.cuts.shots), "—", true),
    row("Median shot", `${qa.cuts.medianShotS}s`, "≤ 1.5s", qa.cuts.medianShotS <= 1.5),
    row("Longest shot", `${qa.cuts.longestShotS}s`, "≤ 3.0s", qa.cuts.longestShotS <= 3),
    row("First cut", `${qa.cuts.firstCutS}s`, "≤ 2.5s", qa.cuts.firstCutS <= 2.5),
    row("Time with voice or sound", `${qa.sound.soundCoveragePct}%`, "≥ 93%", qa.sound.soundCoveragePct >= 93),
    row("Pauses > 0.4s", String(qa.sound.pausesOver04), "≤ 3", qa.sound.pausesOver04 <= 3),
    row("Words per second", String(qa.speech.wordsPerSecond), "2.0–2.6", qa.speech.wordsPerSecond >= 2 && qa.speech.wordsPerSecond <= 2.6),
    row("Sentences per minute", String(qa.speech.sentencesPerMinute), "≥ 26", qa.speech.sentencesPerMinute >= 26),
    row("SFX · locations · escalation steps", `${qa.counts.sfx} · ${qa.counts.locations} · ${qa.counts.escalationSteps}`, "—", true),
    row("Loudness", `${qa.loudness.integratedLufs ?? "?"} LUFS · ${qa.loudness.truePeakDbtp ?? "?"} dBTP`, "−14 LUFS · −1 dBTP", true),
  ];
  const pass = qa.gate.status === "pass";

  return (
    <div className="grid gap-4">
      <div className={`rounded-lg border p-3 text-sm ${pass ? "border-green-500/40 bg-green-500/5" : "border-amber-500/40 bg-amber-500/5"}`}>
        <div className="font-semibold">{pass ? "Passes the quality gate" : `Needs work: ${qa.gate.reasons.length} issue(s)`}</div>
        {qa.gate.reasons.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {qa.gate.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {qa.gate.warnings.map((w) => (
          <p key={w} className="mt-2 text-amber-500">
            ⚠ {w}
          </p>
        ))}
      </div>
      <table className="w-full text-left text-xs">
        <thead className="text-foreground/60">
          <tr>
            <th className="py-1 font-normal">Metric</th>
            <th className="py-1 font-normal">This render</th>
            <th className="py-1 font-normal">Target</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/10">
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="py-1">{r.label}</td>
              <td className={`py-1 font-mono ${r.ok ? "" : "text-amber-500"}`}>{r.value}</td>
              <td className="py-1 text-foreground/60">{r.target}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {qa.contactSheetKey && (
        <div>
          <div className="mb-2 text-xs text-foreground/60">Contact sheet: one frame per shot</div>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, same-origin image from storage */}
          <img src={`/api/renders/${renderId}/contact`} alt="One frame from every shot of this render" className="w-full rounded-lg border border-foreground/10" />
        </div>
      )}
    </div>
  );
}
