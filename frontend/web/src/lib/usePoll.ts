import { useCallback, useEffect, useRef, useState } from "react";

/** Load now, then every `ms` while the page is visible. */
export function usePoll<T>(load: () => Promise<T>, ms: number, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const loader = useRef(load);
  loader.current = load;
  const refresh = useCallback(async () => {
    try { setData(await loader.current()); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, ms);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, ms, ...deps]);
  return { data, error, refresh };
}
