import { Link } from "react-router-dom";
import { ChevronRight, Plus, ShieldCheck } from "lucide-react";
import { api, type SessionSummary } from "../lib/api";
import { FINISHED_STATES } from "../lib/feed";
import { profileText, titleFor } from "../lib/describe";
import { usePoll } from "../lib/usePoll";
import { Btn, Card, ErrorNote, StateBadge, fmtWhen } from "../components/ui";

export function HomePage() {
  const { data, error } = usePoll(async () => {
    const sessions = await api.sessions();
    const waiting = await Promise.all(
      sessions.filter((s) => s.state === "ACTIVE").map(async (s) => [s.session_id, (await api.approvals(s.session_id)).length] as const),
    );
    return { sessions, waiting: new Map(waiting) };
  }, 3000);
  const live = data?.sessions.filter((s) => !FINISHED_STATES.includes(s.state)) ?? [];
  const past = data?.sessions.filter((s) => FINISHED_STATES.includes(s.state)) ?? [];

  const card = (s: SessionSummary) => (
    <Link key={s.session_id} to={`/session/${s.session_id}`} className="block">
      <Card className="flex items-center gap-3 transition hover:border-primary/50">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StateBadge s={s.state} />
            {data?.waiting.get(s.session_id) ? <span className="font-mono text-[11px] font-semibold text-ask">NEEDS YOUR APPROVAL</span> : null}
          </div>
          <h3 className="mt-2 truncate font-semibold">{titleFor(s.session_id, s.profile)}</h3>
          <p className="text-xs text-muted-foreground">{profileText(s.profile).title} · {fmtWhen(s.created_at)}</p>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </Card>
    </Link>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Sessions</h1>
        <Link to="/new"><Btn><Plus className="size-4" /> New task</Btn></Link>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {data && data.sessions.length === 0 && (
        <Card className="py-10 text-center">
          <ShieldCheck className="mx-auto size-10 text-primary" />
          <h2 className="mt-3 font-semibold">No sessions yet</h2>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">Give the agent a task. It runs in its own locked-down container, and risky steps wait for your approval.</p>
        </Card>
      )}
      {live.length > 0 && <section className="space-y-3"><h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Running</h2>{live.map(card)}</section>}
      {past.length > 0 && <section className="space-y-3"><h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Finished</h2>{past.map(card)}</section>}
    </div>
  );
}
