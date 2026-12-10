import { useEffect, useState } from "react";

// Keeps the phone's screen on while `active`. A browser stops getting GPS once
// the screen turns off, so a ride would jump in a straight line across the gap.
// Returns "on", "off" (not active yet) or "unsupported" (the browser can't, or
// refused: the rider has to raise the screen timeout themselves).
export function useWakeLock(active) {
  const [state, setState] = useState("off");

  useEffect(() => {
    if (!active) {
      setState("off");
      return undefined;
    }
    if (!("wakeLock" in navigator)) {
      setState("unsupported");
      return undefined;
    }

    let lock = null;
    let cancelled = false;

    async function acquire() {
      if (cancelled || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        setState("on");
        // The browser drops the lock when the page is hidden; it's taken again
        // when the rider comes back (see onVisible).
        lock.addEventListener("release", () => !cancelled && document.visibilityState !== "visible" && setState("off"));
      } catch {
        if (!cancelled) setState("unsupported");
      }
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") acquire();
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (lock && !lock.released) lock.release().catch(() => {});
    };
  }, [active]);

  return state;
}
