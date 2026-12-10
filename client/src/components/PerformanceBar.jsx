import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api.js";
import PerformancePanel from "./PerformancePanel.jsx";
import { localDayRange, toDateInput } from "../lib/rideMath.js";

const POLL_MS = 60000;

function shortName(name) {
  return name.split(" ")[0];
}

// Pinned to the bottom of every page: today's best performer and the overall
// leader. Tap to open the full panel with any date, records and rankings.
export default function PerformanceBar() {
  const [summary, setSummary] = useState(null);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const closeRef = useRef(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const { from, to } = localDayRange(toDateInput());
      api
        .getPerformance(from, to)
        .then((d) => alive && setSummary({ day: d.day.ranking[0] || null, overall: d.overall.ranking[0] || null }))
        .catch(() => {});
    };
    load();
    const interval = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);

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
        aria-label="Open best performers"
        className="safe-bottom-bar fixed inset-x-3 z-30 mx-auto flex max-w-xl items-center gap-2 rounded-2xl bg-night px-3 py-2.5 text-left text-white shadow-soft transition active:scale-[0.99]"
      >
        <span className="text-xl">🏆</span>
        <span className="grid min-w-0 flex-1 grid-cols-2 gap-2">
          <span className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-white/60">Today's best</span>
            <span className="block truncate font-display text-sm font-bold">
              {summary?.day ? `${shortName(summary.day.name)} · ${summary.day.km.toFixed(1)} km` : "No rides yet"}
            </span>
          </span>
          <span className="min-w-0 border-l border-white/15 pl-2">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-white/60">Overall</span>
            <span className="block truncate font-display text-sm font-bold">
              {summary?.overall ? `${shortName(summary.overall.name)} · ${summary.overall.km.toFixed(1)} km` : "—"}
            </span>
          </span>
        </span>
        <span className="flex-shrink-0 text-white/60">▲</span>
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
                🏆 Best performers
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
