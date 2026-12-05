import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { api } from "../lib/api";
import { profileText, rememberTitle } from "../lib/describe";
import { usePoll } from "../lib/usePoll";
import { Btn, Card, ErrorNote, inputClass } from "../components/ui";
import { cn } from "../lib/utils";

function Toggle({ label, hint, on, set }: { label: string; hint: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <Card className="flex items-center justify-between gap-3">
      <div className="min-w-0"><p className="font-medium">{label}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={cn("relative h-7 w-12 shrink-0 rounded-full transition", on ? "bg-primary" : "bg-muted")}>
        <span className={cn("absolute top-1 size-5 rounded-full bg-foreground transition-all", on ? "left-6" : "left-1")} />
      </button>
    </Card>
  );
}

export function NewTaskPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [prompt, setPrompt] = useState(params.get("task") ?? "");
  const [profile, setProfile] = useState(params.get("profile") ?? "coding");
  const [dry, setDry] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { data: profiles, error } = usePoll(api.profiles, 60000);

  const start = async () => {
    setBusy(true); setFailure("");
    try {
      const created = await api.create({ request_text: prompt.trim(), profile, dry_run: dry, plan_preview: preview });
      rememberTitle(created.session_id, prompt.trim());
      if (created.plan) sessionStorage.setItem(`plan.${created.session_id}`, JSON.stringify(created.plan));
      nav(`/session/${created.session_id}`);
    } catch (e) { setFailure((e as Error).message); setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">New task</h1>
      <label className="block">
        <span className="text-sm font-medium">What should the agent do?</span>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} className={cn(inputClass, "mt-2")} placeholder="Describe the result you want" />
      </label>
      {profileText(profile).examples.length > 0 && !prompt && (
        <div className="flex flex-col gap-2">
          {profileText(profile).examples.map((x) => <button type="button" key={x} onClick={() => setPrompt(x)} className="rounded-lg border bg-surface p-2.5 text-left text-xs text-muted-foreground hover:text-foreground">{x}</button>)}
        </div>
      )}
      <fieldset>
        <legend className="text-sm font-medium">Profile</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {profiles?.map((p) => (
            <button key={p.name} type="button" aria-pressed={profile === p.name} onClick={() => setProfile(p.name)} className={cn("rounded-xl border bg-card p-4 text-left", profile === p.name && "border-primary ring-1 ring-primary")}>
              <p className="font-semibold">{profileText(p.name).title}</p>
              <p className="text-xs text-muted-foreground">{profileText(p.name).blurb}</p>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">{p.tools.length} tools · {p.ttl_minutes} min limit</p>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">The profile limits which tools exist in the session. Anything else is blocked.</p>
      </fieldset>
      <Toggle label="Show me the plan first" hint="Nothing runs until you approve the steps." on={preview} set={setPreview} />
      <Toggle label="Dry run" hint="Changes are listed for review instead of applied." on={dry} set={setDry} />
      {(failure || error) && <ErrorNote>{failure || error}</ErrorNote>}
      <Btn className="min-h-12 w-full" disabled={!prompt.trim() || busy} onClick={start}>
        {busy ? "Starting the sandbox…" : <>Start task <ArrowRight className="size-4" /></>}
      </Btn>
    </div>
  );
}
