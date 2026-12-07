import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { TOURS, autoTourForPath } from "../lib/tours.js";
import { getCachedSettings } from "../lib/useSettings.js";

// Fills {lap} and {flag} in tour text with the admin's current ride rules.
function fillRules(text) {
  const { lapKm, flagSpeedKmh } = getCachedSettings();
  return text.replaceAll("{lap}", String(lapKm)).replaceAll("{flag}", String(flagSpeedKmh));
}

const DONE_PREFIX = "fc_tour_done_";
const FIND_TIMEOUT_MS = 2500; // how long to wait for a step's element to render
const OPTIONAL_TIMEOUT_MS = 1200; // shorter wait before skipping an optional step
const AUTO_START_DELAY_MS = 800;
const PAD = 8; // spotlight padding around the target
const EDGE = 12; // minimum gap between the card and the screen edge

const TourContext = createContext({ startTour: () => {} });

export function useTour() {
  return useContext(TourContext);
}

function isDone(name) {
  try {
    return localStorage.getItem(DONE_PREFIX + name) === "1";
  } catch {
    return true; // no storage, so don't pester on every visit
  }
}

function markDone(name) {
  try {
    localStorage.setItem(DONE_PREFIX + name, "1");
  } catch {
    // storage unavailable — the tour may show again next visit
  }
}

// The admin dashboard renders separate mobile and desktop copies of some
// controls, so pick whichever one is actually visible.
function findVisible(selector) {
  for (const el of document.querySelectorAll(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export function TourProvider({ children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [active, setActive] = useState(null); // { name, index, dir, origin }
  const [target, setTarget] = useState(null);
  const [rect, setRect] = useState(null);
  const [ready, setReady] = useState(false);

  const activeRef = useRef(null);
  activeRef.current = active;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const startTour = useCallback((name) => {
    if (!TOURS[name]) return;
    setTarget(null);
    setReady(false);
    setActive({ name, index: 0, dir: 1, origin: pathnameRef.current });
  }, []);

  const end = useCallback(() => {
    const cur = activeRef.current;
    if (!cur) return;
    markDone(cur.name);
    setActive(null);
    setTarget(null);
    setReady(false);
    // Tours that hop between pages drop the user back where they started.
    if (cur.origin && cur.origin !== pathnameRef.current) navigate(cur.origin);
  }, [navigate]);

  const go = useCallback(
    (index, dir) => {
      const cur = activeRef.current;
      if (!cur) return;
      const total = TOURS[cur.name].steps.length;
      if (index >= total) return end();
      setTarget(null);
      setReady(false);
      setActive({ ...cur, index: Math.max(0, index), dir: index < 0 ? 1 : dir });
    },
    [end]
  );

  // Resolve the current step: move to its page, then wait for its element.
  useEffect(() => {
    if (!active) return;
    const step = TOURS[active.name].steps[active.index];
    if (step.route && pathname !== step.route) {
      navigate(step.route);
      return;
    }
    if (!step.target) {
      setTarget(null);
      setReady(true);
      return;
    }

    const selector = `[data-tour="${step.target}"]`;
    const timeout = step.optional ? OPTIONAL_TIMEOUT_MS : FIND_TIMEOUT_MS;
    const startedAt = Date.now();
    let timer;
    const look = () => {
      const el = findVisible(selector);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        setTarget(el);
        setReady(true);
      } else if (Date.now() - startedAt > timeout) {
        if (step.optional) {
          go(active.index + active.dir, active.dir);
        } else {
          setTarget(null); // fall back to a centred card
          setReady(true);
        }
      } else {
        timer = setTimeout(look, 100);
      }
    };
    look();
    return () => clearTimeout(timer);
  }, [active, pathname, navigate, go]);

  // Follow the target as the page scrolls, resizes or re-lays out.
  useEffect(() => {
    if (!target) {
      setRect(null);
      return;
    }
    let raf;
    let last = "";
    const tick = () => {
      const r = target.getBoundingClientRect();
      const key = `${r.top}|${r.left}|${r.width}|${r.height}`;
      if (key !== last) {
        last = key;
        setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [target]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e) => {
      if (e.key === "Escape") end();
      else if (e.key === "ArrowRight") go(active.index + 1, 1);
      else if (e.key === "ArrowLeft" && active.index > 0) go(active.index - 1, -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, end, go]);

  // First visit to a page with a tour: show it once, automatically.
  useEffect(() => {
    if (activeRef.current) return;
    const name = autoTourForPath(pathname);
    if (!name || isDone(name)) return;
    const timer = setTimeout(() => {
      if (!activeRef.current && autoTourForPath(pathnameRef.current) === name) startTour(name);
    }, AUTO_START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pathname, startTour]);

  const steps = active ? TOURS[active.name].steps : [];

  return (
    <TourContext.Provider value={{ startTour }}>
      {children}
      {active && (
        <TourOverlay
          step={steps[active.index]}
          index={active.index}
          total={steps.length}
          rect={rect}
          ready={ready}
          onNext={() => go(active.index + 1, 1)}
          onBack={() => go(active.index - 1, -1)}
          onSkip={end}
        />
      )}
    </TourContext.Provider>
  );
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

// Below the target if the card fits there, else above, else wherever keeps it
// on screen (overlapping the target is better than an unreachable Next button).
function cardPosition(rect, cardW, cardH) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxTop = Math.max(EDGE, vh - cardH - EDGE);
  if (!rect) return { left: (vw - cardW) / 2, top: maxTop / 2 + EDGE / 2 };

  const left = clamp(rect.left + rect.width / 2 - cardW / 2, EDGE, vw - cardW - EDGE);
  const gap = PAD + EDGE;
  const belowTop = rect.top + rect.height + gap;
  const aboveTop = rect.top - gap - cardH;
  if (belowTop + cardH <= vh - EDGE) return { left, top: belowTop };
  if (aboveTop >= EDGE) return { left, top: aboveTop };
  return { left, top: maxTop };
}

function TourOverlay({ step, index, total, rect, ready, onNext, onBack, onSkip }) {
  const nextRef = useRef(null);
  const cardRef = useRef(null);
  const [cardH, setCardH] = useState(0);
  const isLast = index === total - 1;

  // Measure before paint so the card is placed using its real height.
  useLayoutEffect(() => {
    if (ready && cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [ready, step, rect]);

  useEffect(() => {
    if (ready) nextRef.current?.focus({ preventScroll: true });
  }, [ready, index]);

  const cardW = Math.min(360, window.innerWidth - EDGE * 2);

  return (
    <div className="fixed inset-0 z-[60]">
      {/* Swallows clicks so the page can't change under the tour. */}
      <div className="absolute inset-0" />

      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-[22px] ring-4 ring-primary/70 transition-all duration-200"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(15,23,42,0.62)",
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 bg-night/60" />
      )}

      {ready && (
        <div
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          className="card fixed overflow-y-auto p-5"
          style={{
            width: cardW,
            maxHeight: window.innerHeight - EDGE * 2,
            visibility: cardH ? "visible" : "hidden",
            ...cardPosition(rect, cardW, cardH),
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="pill bg-primary/10 text-primary">
              Step {index + 1} of {total}
            </span>
            <button onClick={onSkip} className="text-xs font-bold text-muted hover:text-ink">
              Skip tour
            </button>
          </div>

          <h2 id="tour-title" className="mt-3 font-display text-lg font-extrabold text-ink">
            {step.title}
          </h2>
          <p className="mt-1 text-sm text-muted">{fillRules(step.body)}</p>

          {step.bullets && (
            <ul className="mt-2 space-y-1.5 text-sm text-ink">
              {step.bullets.map((b) => (
                <li key={b.text} className="flex gap-2">
                  <span>{b.icon}</span>
                  <span>{fillRules(b.text)}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary to-primaryDark transition-all duration-300"
              style={{ width: `${((index + 1) / total) * 100}%` }}
            />
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              onClick={onBack}
              disabled={index === 0}
              className="btn-ghost px-4 py-2 text-sm disabled:invisible"
            >
              ← Back
            </button>
            <button ref={nextRef} onClick={onNext} className="btn-primary px-5 py-2 text-sm">
              {isLast ? "Finish 🎉" : "Next →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
