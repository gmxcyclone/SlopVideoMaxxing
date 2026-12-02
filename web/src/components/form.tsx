"use client";

import type { ReactNode } from "react";

/** Small form primitives shared by the script and shot-list editors. */

export const sel = "rounded-lg border border-foreground/15 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-fuchsia-500";
export const txt = "w-full rounded-lg border border-foreground/15 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-fuchsia-500";
export const tiny = "rounded-full border border-foreground/15 px-2 py-0.5 text-[11px] text-foreground/70 hover:bg-foreground/5 disabled:opacity-40";

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-foreground/60 ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Select<T extends string>({ value, options, onChange, labels, className = "" }: { value: T; options: readonly T[]; onChange: (v: T) => void; labels?: Partial<Record<T, string>>; className?: string }) {
  return (
    <select className={`${sel} ${className}`} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

export function RowButtons({ onUp, onDown, onDelete, canUp, canDown }: { onUp: () => void; onDown: () => void; onDelete: () => void; canUp: boolean; canDown: boolean }) {
  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" className={tiny} onClick={onUp} disabled={!canUp} title="Move up">
        ↑
      </button>
      <button type="button" className={tiny} onClick={onDown} disabled={!canDown} title="Move down">
        ↓
      </button>
      <button type="button" className={tiny} onClick={onDelete} title="Remove">
        ✕
      </button>
    </div>
  );
}

export function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) return arr;
  const copy = arr.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="rounded-xl border border-foreground/10">
      <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold uppercase tracking-wider text-foreground/60">{title}</summary>
      <div className="px-3 pb-3">{children}</div>
    </details>
  );
}
