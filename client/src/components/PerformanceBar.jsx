import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import PerformancePanel from "./PerformancePanel.jsx";
import { useTodayRace } from "../lib/useTodayRanks.js";

// A small button in the bottom corner of every page: tap it for the rankings,
// names listed by performance. While a race is on it says so.
export default function PerformanceBar() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const closeRef = useRef(null);
  const race = useTodayRace();

  // Close the panel when the page changes; Esc closes it too.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        data-tour="performance-bar"
        onClick={() => setOpen(true)}
        aria-label={race?.live ? `Race live: ${race.name}. Open rankings` : "Open rankings"}
        className="safe-bottom-bar fixed right-3 z-30 flex items-center gap-1.5 rounded-full bg-night/90 px-3 py-2 text-sm font-bold text-white shadow-soft backdrop-blur transition active:scale-95"
      >
        {race?.live ? (
          <>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
            <span className="max-w-[9rem] truncate">LIVE · {race.name}</span>
          </>
        ) : (
          <>
            <span>🏆</span>
            <span>Ranking</span>
          </>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-night/50" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="performance-title"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-t-[28px] bg-white px-5 pt-5 safe-bottom-sheet shadow-soft"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="performance-title" className="font-display text-xl font-extrabold text-ink">
                🏆 Ranking
              </h2>
              <button
                ref={closeRef}
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-2xl bg-surface text-ink"
              >
                ✕
              </button>
            </div>
            <PerformancePanel />
          </div>
        </div>
      )}
    </>
  );
}
