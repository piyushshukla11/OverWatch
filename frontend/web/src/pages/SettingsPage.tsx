import { useState } from "react";
import { setToken } from "../lib/api";
import { Btn, Card } from "../components/ui";

export function SettingsPage() {
  const [permission, setPermission] = useState(() => ("Notification" in window ? Notification.permission : "unsupported"));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">Approval notifications</p>
          <p className="text-xs text-muted-foreground">
            {permission === "granted" ? "On: you are notified while a session page is open in the background."
              : permission === "unsupported" ? "This browser does not support notifications here (HTTPS is required)."
              : permission === "denied" ? "Blocked in your browser settings." : "Be told when the agent is waiting for you."}
          </p>
        </div>
        {permission === "default" && <Btn variant="secondary" onClick={() => void Notification.requestPermission().then(setPermission)}>Turn on</Btn>}
      </Card>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">Disconnect this device</p>
          <p className="text-xs text-muted-foreground">Removes the access token from this browser.</p>
        </div>
        <Btn variant="danger" onClick={() => setToken("")}>Disconnect</Btn>
      </Card>
    </div>
  );
}
