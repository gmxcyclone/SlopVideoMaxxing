import type { ReactNode } from "react";

export function Page({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {aside}
      </div>
      {children}
    </main>
  );
}

export function Card({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-foreground/10 p-5 ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-foreground/60">{title}</h2>}
      {children}
    </section>
  );
}

export const btn = "rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40";
export const btnGhost = "rounded-full border border-foreground/20 px-4 py-2 text-sm font-medium transition-colors hover:bg-foreground/5 disabled:cursor-not-allowed disabled:opacity-40";
export const input = "w-full rounded-xl border border-foreground/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-fuchsia-500";
export const mono = "w-full rounded-xl border border-foreground/15 bg-transparent p-3 font-mono text-xs leading-relaxed outline-none focus:border-fuchsia-500";

export function Note({ kind = "info", children }: { kind?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const cls = { info: "border-foreground/15 text-foreground/80", warn: "border-amber-500/40 text-amber-700 dark:text-amber-300", error: "border-red-500/40 text-red-600 dark:text-red-400", ok: "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" }[kind];
  return <div className={`whitespace-pre-wrap rounded-xl border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}

export function StatusPill({ status }: { status: string }) {
  const cls =
    status === "done" || status === "rendered" || status === "ready" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : status === "failed" ? "bg-red-500/15 text-red-600 dark:text-red-400" : status === "paused_cap" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : status === "running" || status === "rendering" || status === "scripting" || status === "shotlisting" ? "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300" : "bg-foreground/10 text-foreground/70";
  return <span className={`rounded-full px-2 py-0.5 font-mono text-[11px] uppercase ${cls}`}>{status}</span>;
}
