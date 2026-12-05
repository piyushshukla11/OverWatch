// Live session state: replayed history plus the WebSocket stream, reduced into a timeline.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, sameHost, type Approval, type FeedEvent, type SessionDetail } from "./api";

export const LIVE_STATES = ["CREATED", "PLANNING", "AWAITING_PLAN_APPROVAL", "STARTING", "ACTIVE", "PAUSED"];
export const FINISHED_STATES = ["ENDED", "FAILED"];

export type CallStatus = "running" | "waiting" | "done" | "failed" | "blocked" | "denied" | "simulated";
export type Item =
  | { kind: "call"; key: string; ts: string; tool: string; args: Record<string, unknown>; status: CallStatus; detail?: string; ms?: number }
  | { kind: "agent" | "user" | "note"; key: string; ts: string; text: string };

export interface Problem { what_failed: string; why: string; tried: string[]; fixes: { label: string; action: string }[] }
export interface Budget { calls_used: number; calls_max: number | null; usd_used: number | null; usd_max: number | null }

export function reduce(events: FeedEvent[]) {
  const items: Item[] = [];
  const calls = new Map<string, Extract<Item, { kind: "call" }>>();
  const approvals = new Map<string, Approval>();
  let budget: Budget | null = null;
  let problem: Problem | null = null;
  let changes: { tool: string; summary: string }[] = [];
  let state: string | null = null;

  for (const e of events) {
    const d = e.data;
    if (e.type === "tool_call") {
      const item = { kind: "call" as const, key: `c${e.seq}`, ts: e.ts, tool: d.tool, args: d.args_redacted ?? {}, status: (d.decision === "ask" ? "waiting" : d.decision === "block" ? "blocked" : "running") as CallStatus };
      calls.set(d.call_id, item);
      items.push(item);
    } else if (e.type === "tool_result") {
      const item = calls.get(d.call_id);
      if (item && item.status !== "denied" && item.status !== "blocked") {
        item.status = d.ok ? "done" : "failed";
        item.ms = d.duration_ms;
        if (!d.ok) item.detail = d.error?.message;
      }
    } else if (e.type === "blocked") {
      const item = calls.get(d.call_id);
      if (item) { if (item.status !== "denied") item.status = "blocked"; item.detail = d.reason; }
      else items.push({ kind: "call", key: `b${e.seq}`, ts: e.ts, tool: d.tool, args: {}, status: "blocked", detail: d.reason });
    } else if (e.type === "approval_request") {
      approvals.set(d.approval_id, d as Approval);
    } else if (e.type === "approval_resolved") {
      const request = approvals.get(d.approval_id);
      approvals.delete(d.approval_id);
      const item = request && calls.get(request.call_id);
      if (item) { item.status = d.approved ? "running" : "denied"; if (!d.approved) item.detail = d.by === "timeout" ? "Approval timed out" : "You denied this"; }
    } else if (e.type === "agent_message") {
      items.push({ kind: "agent", key: `a${e.seq}`, ts: e.ts, text: d.text });
    } else if (e.type === "session_state") {
      state = d.state;
      if (d.state === "ACTIVE") problem = null;
      if (d.reason) items.push({ kind: "note", key: `s${e.seq}`, ts: e.ts, text: `${d.state}: ${d.reason}` });
    } else if (e.type === "problem_report") {
      problem = d as Problem;
    } else if (e.type === "budget") {
      budget = d as Budget;
    } else if (e.type === "dry_run_diff") {
      changes = d.changes ?? [];
    }
  }
  const finished = state !== null && FINISHED_STATES.includes(state);
  return { items, approvals: finished ? [] : [...approvals.values()], budget, problem: finished ? null : problem, changes, state };
}

export function useSessionFeed(id: string) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const lastSeq = useRef(0);

  const add = useCallback((incoming: FeedEvent[]) => {
    const fresh = incoming.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1]!.seq;
    setEvents((all) => [...all, ...fresh]);
  }, []);

  const refresh = useCallback(async () => {
    try { setDetail(await api.session(id)); setError(""); }
    catch (e) { setError((e as ApiError).message); }
  }, [id]);

  useEffect(() => {
    let closed = false;
    let socket: WebSocket | null = null;
    let timer = 0;
    lastSeq.current = 0;
    setEvents([]); setDetail(null);

    const connect = async () => {
      try {
        const next = await api.session(id);
        if (closed) return;
        setDetail(next); setError("");
        add(await api.events(id));
        if (closed || !next.stream_url) return;
        socket = new WebSocket(sameHost(next.stream_url, "ws"));
        socket.onopen = () => { socket?.send(JSON.stringify({ type: "hello", last_seq: lastSeq.current })); setConnected(true); };
        socket.onmessage = (m) => add([JSON.parse(m.data) as FeedEvent]);
        socket.onclose = () => { setConnected(false); if (!closed) timer = window.setTimeout(connect, 2000); };
      } catch (e) {
        if (closed) return;
        setError((e as ApiError).message);
        if ((e as ApiError).status !== 404) timer = window.setTimeout(connect, 4000);
      }
    };
    void connect();
    return () => { closed = true; window.clearTimeout(timer); socket?.close(); };
  }, [id, add]);

  const view = useMemo(() => reduce(events), [events]);
  // Session detail carries the URLs and the authoritative state; reload it on every change.
  useEffect(() => { if (view.state) void refresh(); }, [view.state, refresh]);

  return { ...view, state: view.state ?? detail?.state ?? null, detail, error, connected, refresh };
}
