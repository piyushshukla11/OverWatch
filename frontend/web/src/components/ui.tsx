import type { ReactNode } from "react";
import { Ban, Check, CircleDashed, CircleStop, Clock, FlaskConical, Pause, Play, ShieldAlert, TriangleAlert, X } from "lucide-react";
import type { SessionState } from "../lib/api";
import type { Budget as BudgetData, CallStatus, Item } from "../lib/feed";
import { describe } from "../lib/describe";
import { cn } from "../lib/utils";

export function StateBadge({ s }: { s: SessionState | string }) {
  const [label, icon, cls] =
    s === "ACTIVE" ? ["ACTIVE", Play, "text-allow border-allow/40 bg-allow/10"] as const
    : s === "PAUSED" ? ["PAUSED", Pause, "text-ask border-ask/40 bg-ask/10"] as const
    : s === "AWAITING_PLAN_APPROVAL" ? ["PLAN NEEDS APPROVAL", Clock, "text-ask border-ask/40 bg-ask/10"] as const
    : s === "FAILED" ? ["FAILED", TriangleAlert, "text-block border-block/40 bg-block/10"] as const
    : s === "ENDED" || s === "ENDING" ? [s, CircleStop, "text-muted-foreground bg-surface"] as const
    : [s, CircleDashed, "text-muted-foreground bg-surface"] as const;
  const Icon = icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider", cls)}>
      <Icon className="size-3" aria-hidden /> {label}
    </span>
  );
}

const CALL: Record<CallStatus, [string, typeof Check, string]> = {
  running: ["running", CircleDashed, "text-muted-foreground"],
  waiting: ["waiting for you", ShieldAlert, "text-ask"],
  done: ["done", Check, "text-allow"],
  failed: ["failed", X, "text-block"],
  blocked: ["blocked by policy", Ban, "text-block"],
  denied: ["denied", Ban, "text-block"],
  simulated: ["simulated", FlaskConical, "text-ask"],
};

export function CallRow({ c }: { c: Extract<Item, { kind: "call" }> }) {
  const [label, Icon, cls] = CALL[c.status];
  return (
    <div className="animate-ow-in rounded-lg border bg-surface p-3">
      <p className="line-clamp-3 break-all text-sm">{describe(c.tool, c.args)}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
        <span className={cn("flex items-center gap-1 font-semibold", cls)}><Icon className="size-3.5" aria-hidden />{label}</span>
        <span>{c.tool}</span>
        {c.ms ? <span>{Math.round(c.ms)}ms</span> : null}
        <span>{fmtTime(c.ts)}</span>
      </div>
      {c.detail && <p className="mt-1.5 break-all text-xs text-muted-foreground">{c.detail}</p>}
    </div>
  );
}

export function Budget({ b }: { b: BudgetData }) {
  const usd = b.usd_used !== null && b.usd_max;
  const used = usd ? b.usd_used! : b.calls_used;
  const max = usd ? b.usd_max! : (b.calls_max ?? 0);
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between font-mono text-[11px] text-muted-foreground">
        <span>{b.calls_used} of {b.calls_max ?? "–"} tool calls</span>
        <span>{usd ? `$${used.toFixed(2)} / $${max.toFixed(2)}` : "cost not priced"}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Budget used" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn("h-full rounded-full", pct > 85 ? "bg-block" : pct > 60 ? "bg-ask" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border bg-card p-4", className)}>{children}</div>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-lg border border-block/40 bg-block/10 p-3 text-sm">{children}</p>;
}

export function Btn({ variant = "primary", className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "approve" | "ghost" }) {
  const v = {
    primary: "bg-primary text-primary-foreground hover:bg-primary/90",
    secondary: "bg-secondary text-secondary-foreground border hover:bg-accent",
    danger: "bg-block/15 text-block border border-block/40 hover:bg-block/25",
    approve: "bg-allow text-background hover:bg-allow/90",
    ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
  }[variant];
  return <button type="button" {...p} className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50", v, className)} />;
}

export const inputClass = "w-full rounded-lg border bg-surface px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-ring";
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const fmtWhen = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
