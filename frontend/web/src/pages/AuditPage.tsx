import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Download, TriangleAlert } from "lucide-react";
import { api, saveBlob } from "../lib/api";
import { describe, titleFor } from "../lib/describe";
import { usePoll } from "../lib/usePoll";
import { Btn, Card, ErrorNote, fmtTime, fmtWhen, inputClass } from "../components/ui";
import { cn } from "../lib/utils";

export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const sessions = usePoll(api.sessions, 15000);
  const id = params.get("session") ?? sessions.data?.[0]?.session_id ?? "";
  const audit = usePoll(async () => (id ? { id, receipt: await api.receipt(id), check: await api.verify(id) } : null), 5000, [id]);
  const data = audit.data?.id === id ? audit.data : null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Audit</h1>
      <select aria-label="Session" value={id} onChange={(e) => setParams({ session: e.target.value })} className={inputClass}>
        {sessions.data?.map((s) => <option key={s.session_id} value={s.session_id}>{titleFor(s.session_id, s.profile)} — {fmtWhen(s.created_at)}</option>)}
      </select>
      {(sessions.error || audit.error) && <ErrorNote>{sessions.error || audit.error}</ErrorNote>}
      {sessions.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing to audit yet.</p>}
      {data && (
        <>
          <Card className={cn("flex items-center gap-3", data.check.valid ? "border-allow/40" : "border-block/60")}>
            {data.check.valid ? <CheckCircle2 className="size-5 shrink-0 text-allow" /> : <TriangleAlert className="size-5 shrink-0 text-block" />}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">{data.check.valid ? "Hash chain verified" : `Chain broken at record ${data.check.broken_at}`}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">{data.receipt.entries.length} records · head {data.receipt.chain_head_hash.slice(0, 16)}</p>
            </div>
            <Btn variant="secondary" onClick={() => saveBlob(new Blob([JSON.stringify(data.receipt, null, 2)], { type: "application/json" }), `${id}-receipt.json`)}><Download className="size-4" /> Receipt</Btn>
          </Card>
          <ol className="space-y-2">
            {[...data.receipt.entries].reverse().map((e) => (
              <li key={e.seq}>
                <Card className="p-3">
                  <p className="line-clamp-2 break-all text-sm">{describe(e.tool, e.args_redacted)}</p>
                  <p className="mt-1.5 flex flex-wrap gap-x-3 font-mono text-[11px] text-muted-foreground">
                    <span className={cn("font-semibold uppercase", e.decision.includes("block") || e.decision.includes("denied") ? "text-block" : e.decision.startsWith("asked") ? "text-ask" : "text-allow")}>{e.decision.replace("_", " ")}</span>
                    <span>#{e.seq}</span><span>{e.tool}</span><span>{fmtTime(e.ts)}</span><span>{e.hash.slice(0, 8)}</span>
                  </p>
                  <p className="mt-1 break-all text-xs text-muted-foreground">{e.reason}</p>
                </Card>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
