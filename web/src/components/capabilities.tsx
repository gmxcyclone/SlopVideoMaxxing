import type { Capabilities } from "@svm/engine";

export function CapabilityList({ caps }: { caps: Capabilities }) {
  return (
    <ul className="divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
      {Object.values(caps).map((c) => (
        <li key={c.id} className="flex items-start gap-3 px-4 py-3 text-sm">
          <span className={`mt-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full ${c.enabled ? "bg-emerald-500" : "bg-foreground/25"}`} />
          <div>
            <div className={c.enabled ? "" : "text-foreground/60"}>{c.label}</div>
            {c.reason && <div className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">{c.reason}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
