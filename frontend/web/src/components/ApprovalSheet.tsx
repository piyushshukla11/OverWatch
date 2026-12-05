import { useEffect, useState } from "react";
import { AlertTriangle, ShieldAlert, X } from "lucide-react";
import type { Approval } from "../lib/api";
import { describe, whyAsked } from "../lib/describe";
import { Btn } from "./ui";

export function ApprovalSheet({ approval, busy, onDecide, onExpired, onClose }: {
  approval: Approval; busy: boolean; onDecide: (approve: boolean) => void; onExpired: () => void; onClose: () => void;
}) {
  const remaining = () => Math.max(0, Math.ceil((Date.parse(approval.expires_at) - Date.now()) / 1000));
  const [left, setLeft] = useState(remaining);
  useEffect(() => {
    const timer = window.setInterval(() => { const next = remaining(); setLeft(next); if (next === 0) onExpired(); }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approval.approval_id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-labelledby="ap-title">
      <div className="animate-ow-sheet max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border bg-popover p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-ask/15 text-ask"><ShieldAlert className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">The agent wants to</p>
            <h2 id="ap-title" className="line-clamp-4 break-all text-base font-semibold">{describe(approval.tool, approval.args_redacted)}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="size-5" /></button>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Why you are asked: {whyAsked(approval.reason)}</p>
        <div className="mt-3 max-h-60 overflow-auto rounded-lg border bg-surface p-3">
          <p className="mb-2 font-mono text-[11px] text-muted-foreground">{approval.tool} · exact arguments (secrets hidden)</p>
          <pre className="whitespace-pre-wrap break-all font-mono text-[12px]">{JSON.stringify(approval.args_redacted, null, 2)}</pre>
        </div>
        {approval.warnings?.map((w) => <p key={w} className="mt-3 text-sm text-ask">{w}</p>)}
        {approval.irreversible && (
          <div className="mt-3 flex gap-2 rounded-lg border border-block/40 bg-block/10 p-3 text-sm">
            <AlertTriangle className="size-4 shrink-0 text-block" />
            <p><strong className="text-block">This cannot be undone.</strong></p>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Denied automatically in <span className="font-mono font-semibold">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Btn variant="danger" className="min-h-12" disabled={busy} onClick={() => onDecide(false)} autoFocus>Deny</Btn>
          <Btn variant="approve" className="min-h-12" disabled={busy || left === 0} onClick={() => onDecide(true)}>Approve</Btn>
        </div>
      </div>
    </div>
  );
}
