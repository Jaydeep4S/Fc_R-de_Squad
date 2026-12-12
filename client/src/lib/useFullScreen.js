import { useCallback, useEffect, useState } from "react";

// Shows part of a page over the whole screen. The phone's back button (and
// Escape) leaves full screen rather than the page, which would stop the ride's
// GPS. Closes by itself once `allowed` is no longer true.
export function useFullScreen(allowed = true) {
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!on) return undefined;
    const close = () => setOn(false);
    const onKey = (e) => e.key === "Escape" && window.history.back();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("popstate", close);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("popstate", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [on]);

  useEffect(() => {
    if (on && !allowed) window.history.back();
  }, [on, allowed]);

  const open = useCallback(() => {
    window.history.pushState(window.history.state, ""); // for "back" to take off
    setOn(true);
  }, []);
  const close = useCallback(() => window.history.back(), []);
  return { on: on && allowed, open, close };
}
