// Typed client for the control plane REST API. Same-origin: the server serves this app.
const TOKEN_KEY = "overwatch.token";

export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export function setToken(token: string) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event("overwatch:token"));
}

export type SessionState =
  | "CREATED" | "PLANNING" | "AWAITING_PLAN_APPROVAL" | "STARTING"
  | "ACTIVE" | "PAUSED" | "ENDING" | "ENDED" | "FAILED";

export interface SessionSummary { session_id: string; state: SessionState; profile: string; created_at: string }
export interface SessionDetail extends SessionSummary { stream_url?: string; view_url?: string }
export interface ProfileInfo { name: string; role: string; tools: string[]; ttl_minutes: number }
export interface Plan {
  plan_id: string; session_id: string; summary: string; profile: string; plan_hash: string;
  steps: { tool: string; tier: string; note?: string | null }[];
  scopes: string[]; est_budget_usd?: number | null;
}
export interface Approval {
  approval_id: string; session_id: string; call_id: string; tool: string; tier: string;
  args_redacted: Record<string, unknown>; reason: string; irreversible: boolean;
  warnings?: string[] | null; expires_at: string;
}
export interface FeedEvent { seq: number; session_id: string; ts: string; type: string; data: Record<string, any> }
export interface AuditEntry {
  seq: number; ts: string; tool: string; args_redacted: Record<string, unknown>;
  decision: string; reason: string; tier: string; hash: string; prev_hash: string; duration_ms?: number | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call(path: string, body?: unknown, method?: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        Authorization: `Bearer ${getToken()}`,
        ...(body === undefined ? {} : { "Content-Type": body instanceof Blob ? "application/octet-stream" : "application/json" }),
      },
      ...(body === undefined ? {} : { body: body instanceof Blob ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, "Cannot reach the OverWatch server.");
  }
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new ApiError(res.status, payload?.error?.message ?? `Request failed (${res.status}).`);
  }
  return res;
}

const json = <T,>(path: string, body?: unknown, method?: string) => call(path, body, method).then((r) => r.json() as Promise<T>);
const s = (id: string) => `/sessions/${encodeURIComponent(id)}`;

export const api = {
  profiles: () => json<{ profiles: ProfileInfo[] }>("/profiles").then((r) => r.profiles),
  sessions: () => json<{ sessions: SessionSummary[] }>("/sessions").then((r) => r.sessions),
  session: (id: string) => json<SessionDetail>(s(id)),
  create: (body: { request_text: string; profile: string; dry_run: boolean; plan_preview: boolean }) =>
    json<{ session_id: string; state: SessionState; plan?: Plan }>("/sessions", body),
  events: (id: string) => json<{ events: FeedEvent[] }>(`${s(id)}/events`).then((r) => r.events),
  approvals: (id: string) => json<{ approvals: Approval[] }>(`${s(id)}/approvals?pending=true`).then((r) => r.approvals),
  resolve: (id: string, approvalId: string, approve: boolean) =>
    json(`${s(id)}/approvals/${encodeURIComponent(approvalId)}`, { approval_id: approvalId, approve }),
  pause: (id: string) => json(`${s(id)}/pause`, undefined, "POST"),
  resume: (id: string) => json(`${s(id)}/resume`, undefined, "POST"),
  end: (id: string) => json(`${s(id)}/end`, undefined, "POST"),
  message: (id: string, text: string) => json(`${s(id)}/message`, { text }),
  problem: (id: string, action: string) => json(`${s(id)}/problem/${encodeURIComponent(action)}`, undefined, "POST"),
  approvePlan: (id: string, planId: string) => json(`${s(id)}/plan/approve`, { plan_id: planId }),
  editPlan: (id: string, planId: string, remove: number[]) =>
    json<{ plan: Plan }>(`${s(id)}/plan/edit`, { plan_id: planId, remove_steps: remove }).then((r) => r.plan),
  applyDryRun: (id: string) => json<{ applied: number; flagged: number }>(`${s(id)}/dry_run/apply`, undefined, "POST"),
  undoAll: (id: string) => json<{ undone: number }>(`${s(id)}/undo_all`, undefined, "POST"),
  receipt: (id: string) => json<{ entries: AuditEntry[]; chain_head_hash: string }>(`${s(id)}/receipt`),
  verify: (id: string) => json<{ valid: boolean; broken_at?: number }>(`/audit/verify/${encodeURIComponent(id)}`),
  screenshot: (id: string) => call(`${s(id)}/screenshot`).then((r) => r.blob()),
  upload: (id: string, file: File) => call(`${s(id)}/files?name=${encodeURIComponent(file.name)}`, file, "POST"),
  workspace: (id: string) => call(`${s(id)}/workspace.tar`).then((r) => r.blob()),
};

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// The server builds URLs from PUBLIC_BASE_URL; follow the address this page was opened on.
export function sameHost(url: string, scheme?: string) {
  const u = new URL(url);
  const protocol = scheme === "ws" ? (location.protocol === "https:" ? "wss:" : "ws:") : location.protocol;
  return `${protocol}//${location.host}${u.pathname}${u.search}`;
}
