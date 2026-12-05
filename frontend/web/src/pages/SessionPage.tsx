import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, ExternalLink, Image, Pause, Play, Power, Send, ShieldAlert, Upload, WifiOff } from "lucide-react";
import { api, sameHost, saveBlob, type Approval, type Plan } from "../lib/api";
import { FINISHED_STATES, useSessionFeed, type Item } from "../lib/feed";
import { describe, profileText, titleFor } from "../lib/describe";
import { toast } from "../lib/toast";
import { usePoll } from "../lib/usePoll";
import { ApprovalSheet } from "../components/ApprovalSheet";
import { Btn, Budget, CallRow, Card, ErrorNote, StateBadge, fmtWhen, inputClass } from "../components/ui";

export function SessionPage() {
  const { id = "" } = useParams<{ id: string }>();
  return <Session key={id} id={id} />;
}

function Session({ id }: { id: string }) {
  const feed = useSessionFeed(id);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState("");
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Item[]>([]);
  const [screen, setScreen] = useState(false);
  const profiles = usePoll(api.profiles, 300000);
  const end = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const state = feed.state;
  const live = state !== null && !FINISHED_STATES.includes(state) && state !== "ENDING";
  const running = state === "ACTIVE" || state === "PAUSED";
  const pending: Approval | undefined = live ? feed.approvals[0] : undefined;
  const items = [...feed.items, ...sent].sort((a, b) => a.ts.localeCompare(b.ts));

  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [items.length]);
  useEffect(() => {
    if (!pending) return;
    navigator.vibrate?.(200);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification("OverWatch needs your approval", { body: describe(pending.tool, pending.args_redacted), tag: pending.approval_id });
    }
  }, [pending?.approval_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await work(); if (done) toast(done); }
    catch (e) { toast("That did not work", { description: (e as Error).message }); }
    finally { setBusy(false); void feed.refresh(); }
  }, [feed.refresh]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    void act(async () => {
      await api.message(id, text);
      setSent((all) => [...all, { kind: "user", key: `u${Date.now()}`, ts: new Date().toISOString(), text }]);
      setDraft("");
    });
  };

  if (!feed.detail) return <div className="space-y-4"><Back />{feed.error ? <ErrorNote>{feed.error}</ErrorNote> : <p className="text-sm text-muted-foreground">Loading…</p>}</div>;
  const d = feed.detail;
  const ttl = profiles.data?.find((p) => p.name === d.profile)?.ttl_minutes;

  return (
    <div className="space-y-4">
      <Back />
      <div>
        <StateBadge s={state ?? d.state} />
        <h1 className="mt-2 break-words text-xl font-bold tracking-tight">{titleFor(id, d.profile)}</h1>
        <p className="font-mono text-xs text-muted-foreground">{profileText(d.profile).title} · {fmtWhen(d.created_at)}</p>
        {live && ttl && <p className="text-xs text-muted-foreground">Ends automatically at {fmtWhen(new Date(Date.parse(d.created_at) + ttl * 60000).toISOString())}. Its files are deleted then.</p>}
      </div>
      {live && !feed.connected && <p className="flex items-center gap-2 text-xs text-ask"><WifiOff className="size-3.5" /> Reconnecting to live updates…</p>}
      {feed.budget && <Card className="py-3"><Budget b={feed.budget} /></Card>}

      {state === "AWAITING_PLAN_APPROVAL" && <PlanCard id={id} busy={busy} act={act} />}

      {pending && (
        <button type="button" onClick={() => setDismissed("")} className="flex w-full items-center gap-3 rounded-xl border border-ask/50 bg-ask/10 p-3 text-left">
          <ShieldAlert className="size-5 shrink-0 text-ask" />
          <span className="min-w-0 flex-1 truncate text-sm"><strong className="text-ask">Approval needed:</strong> {describe(pending.tool, pending.args_redacted)}</span>
          <span className="text-sm font-semibold text-ask">Review</span>
        </button>
      )}

      {feed.problem && state === "PAUSED" && (
        <Card className="space-y-2 border-ask/50">
          <h2 className="font-semibold">{feed.problem.what_failed}</h2>
          <p className="break-words text-sm text-muted-foreground">{feed.problem.why}</p>
          <div className="flex flex-wrap gap-2">
            {feed.problem.fixes.filter((f) => f.action !== "edit_plan" && f.action !== "reconnect").map((f) => (
              <Btn key={f.action} variant={f.action === "end_session" ? "danger" : "secondary"} disabled={busy} onClick={() => act(() => api.problem(id, f.action))}>{f.label}</Btn>
            ))}
          </div>
        </Card>
      )}

      {running && (
        <div className="flex flex-wrap gap-2">
          <Btn variant="secondary" aria-pressed={screen} onClick={() => setScreen(!screen)}><Image className="size-4" /> {screen ? "Hide screen" : "Show screen"}</Btn>
          {d.view_url && <a href={sameHost(d.view_url)} target="_blank" rel="noreferrer"><Btn variant="secondary"><ExternalLink className="size-4" /> Live desktop</Btn></a>}
          {state === "ACTIVE" && (
            <>
              <Btn variant="secondary" disabled={busy} onClick={() => picker.current?.click()}><Upload className="size-4" /> Add file</Btn>
              <input ref={picker} type="file" className="hidden" aria-label="File to add" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void act(async () => { await api.upload(id, file); setDraft((d) => d || `I added the file "${file.name}" to the workspace. `); }, "File added");
              }} />
            </>
          )}
          <Btn variant="secondary" disabled={busy} onClick={() => act(async () => saveBlob(await api.workspace(id), `${id}.tar`))}><Download className="size-4" /> Download files</Btn>
        </div>
      )}
      {running && screen && <Screen id={id} />}

      <section className="space-y-2" aria-live="polite">
        {items.map((item) =>
          item.kind === "call" ? <CallRow key={item.key} c={item} />
          : item.kind === "note" ? <p key={item.key} className="text-center font-mono text-[11px] text-muted-foreground">{item.text}</p>
          : <div key={item.key} className={item.kind === "user" ? "ml-8 rounded-xl bg-accent p-3" : "mr-4 rounded-xl border bg-card p-3"}>
              <p className="whitespace-pre-wrap break-words text-sm">{item.text}</p>
            </div>,
        )}
        {items.length === 0 && live && <p className="text-center text-sm text-muted-foreground">Waiting for the agent's first step…</p>}
        <div ref={end} />
      </section>

      {feed.changes.length > 0 && (
        <Card className="space-y-2">
          <h2 className="font-semibold">Dry run: {feed.changes.length} change(s) not yet applied</h2>
          <ul className="space-y-1 font-mono text-xs text-muted-foreground">{feed.changes.map((c, i) => <li key={i} className="break-all">{c.tool}: {c.summary}</li>)}</ul>
          {running && <Btn disabled={busy} onClick={() => act(async () => { const r = await api.applyDryRun(id); toast(`${r.applied} applied, ${r.flagged} flagged`); })}>Apply changes</Btn>}
        </Card>
      )}

      {state === "ENDING" && <Card className="text-sm">Ending the session and removing its sandbox…</Card>}

      {state !== null && FINISHED_STATES.includes(state) && (
        <Card className="text-sm">
          <p>This session is over and its sandbox has been removed.</p>
          <Link to={`/audit?session=${id}`} className="text-primary underline">View its audit trail</Link>
        </Card>
      )}

      {live && state !== "AWAITING_PLAN_APPROVAL" && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 space-y-2 rounded-xl border bg-popover/95 p-2 backdrop-blur lg:bottom-4">
          {state === "ACTIVE" && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <input aria-label="Message the agent" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message the agent" className={inputClass} />
              <Btn type="submit" aria-label="Send" disabled={busy || !draft.trim()}><Send className="size-4" /></Btn>
            </form>
          )}
          <div className="grid grid-cols-2 gap-2">
            {state === "PAUSED"
              ? <Btn variant="secondary" disabled={busy} onClick={() => act(() => api.resume(id))}><Play className="size-4" /> Resume</Btn>
              : <Btn variant="secondary" disabled={busy || state !== "ACTIVE"} onClick={() => act(() => api.pause(id))}><Pause className="size-4" /> Pause</Btn>}
            <Btn variant="danger" disabled={busy} onClick={() => { if (window.confirm("End this session? Its files are deleted. Download anything you need first.")) void act(() => api.end(id), "Session ended"); }}><Power className="size-4" /> End</Btn>
          </div>
        </div>
      )}

      {pending && dismissed !== pending.approval_id && (
        <ApprovalSheet
          key={pending.approval_id}
          approval={pending}
          busy={busy}
          onClose={() => setDismissed(pending.approval_id)}
          onExpired={() => void api.approvals(id).catch(() => undefined)}
          onDecide={(ok) => act(() => api.resolve(id, pending.approval_id, ok), ok ? "Approved" : "Denied")}
        />
      )}
    </div>
  );
}

const Back = () => <Link to="/" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" /> Sessions</Link>;

function PlanCard({ id, busy, act }: { id: string; busy: boolean; act: (w: () => Promise<unknown>) => Promise<void> }) {
  const key = `plan.${id}`;
  const [plan, setPlan] = useState<Plan | null>(() => JSON.parse(sessionStorage.getItem(key) ?? "null"));
  const feed = useRef(false);
  useEffect(() => {
    if (plan || feed.current) return;
    feed.current = true;
    void api.events(id).then((events) => setPlan((events.filter((e) => e.type === "plan").pop()?.data as Plan) ?? null));
  }, [id, plan]);
  if (!plan) return <Card className="text-sm">Loading the plan…</Card>;
  const remove = (index: number) => act(async () => {
    const next = await api.editPlan(id, plan.plan_id, [index]);
    sessionStorage.setItem(key, JSON.stringify(next)); setPlan(next);
  });
  return (
    <Card className="space-y-3 border-ask/50">
      <h2 className="font-semibold">Review the plan</h2>
      <p className="break-words text-sm text-muted-foreground">{plan.summary}</p>
      <ol className="space-y-2">
        {plan.steps.map((s, i) => (
          <li key={`${i}${s.tool}`} className="flex items-center gap-3 rounded-lg border bg-surface p-2.5">
            <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
            <span className="min-w-0 flex-1"><span className="block font-mono text-sm">{s.tool}</span>{s.note && <span className="block text-xs text-muted-foreground">{s.note}</span>}</span>
            <span className="font-mono text-[11px] uppercase text-muted-foreground">{s.tier}</span>
            <Btn variant="ghost" className="min-h-9 px-2 text-xs" disabled={busy || plan.steps.length < 2} onClick={() => remove(i)}>Remove</Btn>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">Steps outside the plan will ask for your approval.</p>
      <div className="grid grid-cols-2 gap-2">
        <Btn variant="danger" disabled={busy} onClick={() => act(() => api.end(id))}>Cancel task</Btn>
        <Btn disabled={busy} onClick={() => act(() => api.approvePlan(id, plan.plan_id))}>Approve and run</Btn>
      </div>
    </Card>
  );
}

function Screen({ id }: { id: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let current = "";
    const next = async () => {
      try {
        if (!document.hidden) {
          const blob = await api.screenshot(id);
          if (stopped) return;
          if (current) URL.revokeObjectURL(current);
          current = URL.createObjectURL(blob);
          setUrl(current); setError("");
        }
      } catch (e) { if (!stopped) setError((e as Error).message); }
      if (!stopped) timer = window.setTimeout(next, 3000);
    };
    void next();
    return () => { stopped = true; window.clearTimeout(timer); if (current) URL.revokeObjectURL(current); };
  }, [id]);
  return (
    <div className="overflow-hidden rounded-xl border bg-surface">
      {url ? <img src={url} alt="Current sandbox screen" className="w-full" /> : <p className="p-6 text-center text-sm text-muted-foreground">{error || "Capturing…"}</p>}
    </div>
  );
}
