import { useEffect, useEffectEvent, useRef, useState } from "react";

export function useMobileLibrarySync(key: string | undefined, synchronize: () => Promise<boolean>) {
  const sync = useEffectEvent(synchronize);
  const current = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!key) { setStatus(""); return; }
    let active = true;
    let queued = false;
    const run = () => {
      if (queued || !active || document.hidden) return;
      queued = true;
      current.current = current.current.then(async () => {
        if (!active) return;
        try {
          if (await sync() && active) setStatus("已同步");
        } catch {
          if (active) setStatus("未同步，稍后重试");
        } finally {
          queued = false;
        }
      });
    };
    const timer = window.setInterval(run, 4000);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", run);
    run();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [key, revision]);
  return { status, refresh: () => {
    setStatus("待同步");
    refresh((value) => value + 1);
  } };
}
