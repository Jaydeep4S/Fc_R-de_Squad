import { formatDuration } from "../lib/rideMath.js";

// One row per split: time and average speed, with the fastest full one marked.
export default function LapTable({ laps, lapKm, live = false }) {
  if (laps.length === 0) {
    return (
      <p className="rounded-2xl bg-surface p-3 text-center text-xs text-muted">
        {live ? `Your first split shows here once you reach ${lapKm} km.` : "No split data for this ride."}
      </p>
    );
  }

  const full = laps.filter((l) => l.complete);
  const fastest = full.length > 1 ? full.reduce((best, l) => (l.seconds < best.seconds ? l : best)) : null;

  return (
    <div className="overflow-hidden rounded-2xl border border-surface">
      <div className="grid grid-cols-[3.5rem_1fr_1fr_1fr] gap-2 bg-surface px-3 py-2 text-xs font-bold uppercase tracking-wide text-muted">
        <span>{lapKm === 1 ? "Km" : "Lap"}</span>
        <span className="text-right">Distance</span>
        <span className="text-right">Time</span>
        <span className="text-right">Speed</span>
      </div>
      <div className="max-h-72 overflow-y-auto">
        {laps.map((l) => (
          <div
            key={l.number}
            className={`grid grid-cols-[3.5rem_1fr_1fr_1fr] gap-2 px-3 py-2 text-sm ${
              fastest === l ? "bg-emerald-50 font-bold text-emerald-700" : "text-ink"
            }`}
          >
            <span className="font-display font-bold">
              {fastest === l ? "🏆" : ""} {l.number}
            </span>
            <span className="text-right">
              {l.km.toFixed(2)} km
              {!l.complete && (
                <span className="block text-[10px] font-bold uppercase text-muted">{live ? "in progress" : "partial"}</span>
              )}
            </span>
            <span className="text-right">{formatDuration(l.seconds)}</span>
            <span className="text-right">{l.avgKmh.toFixed(1)} km/h</span>
          </div>
        ))}
      </div>
    </div>
  );
}
