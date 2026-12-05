import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api, setToken } from "../lib/api";
import { Btn, Card, ErrorNote, inputClass } from "../components/ui";

export function ConnectPage() {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true); setError("");
    localStorage.setItem("overwatch.token", value.trim());
    try { await api.sessions(); setToken(value.trim()); }
    catch (e) { localStorage.removeItem("overwatch.token"); setError((e as Error).message); setBusy(false); }
  };
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-5">
      <Card className="space-y-4">
        <ShieldCheck className="size-10 text-primary" />
        <div>
          <h1 className="text-xl font-bold">Connect to OverWatch</h1>
          <p className="mt-1 text-sm text-muted-foreground">Open the link printed by the server, or paste the <code className="font-mono">APP_TOKEN</code> from its <code className="font-mono">.env</code> file.</p>
        </div>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <input type="password" aria-label="Access token" value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} placeholder="Access token" autoComplete="off" />
          {error && <ErrorNote>{error}</ErrorNote>}
          <Btn type="submit" className="w-full" disabled={busy || !value.trim()}>Connect</Btn>
        </form>
      </Card>
    </div>
  );
}
