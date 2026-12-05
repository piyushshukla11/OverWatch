import { useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { getToken } from "./lib/api";
import { ToastHost } from "./lib/toast";
import { AuditPage } from "./pages/AuditPage";
import { ConnectPage } from "./pages/ConnectPage";
import { HomePage } from "./pages/HomePage";
import { NewTaskPage } from "./pages/NewTaskPage";
import { SessionPage } from "./pages/SessionPage";
import { SettingsPage } from "./pages/SettingsPage";

export default function App() {
  const [token, setCurrent] = useState(getToken);
  useEffect(() => {
    const changed = () => setCurrent(getToken());
    window.addEventListener("overwatch:token", changed);
    return () => window.removeEventListener("overwatch:token", changed);
  }, []);
  return (
    <HashRouter>
      {token ? (
        <Shell>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/new" element={<NewTaskPage />} />
            <Route path="/session/:id" element={<SessionPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      ) : <ConnectPage />}
      <ToastHost />
    </HashRouter>
  );
}
