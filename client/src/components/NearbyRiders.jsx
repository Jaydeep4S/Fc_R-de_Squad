import { memo } from "react";
import { haversineKm, formatRelativeTime } from "../lib/rideMath.js";
import { riderStatus, squadState } from "../lib/squadStatus.js";

function distanceLabel(km) {
  return km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

const GROUPS = [
  { state: "live", label: "Active", dot: "bg-emerald-500" },
  { state: "lost", label: "No internet", dot: "bg-amber-500" },
  { state: "idle", label: "Inactive", dot: "bg-slate-400" },
];

// Under the ride map: what the pin colours mean, as buttons that show or hide
// those riders, then the riders themselves: active first, nearest first. Tap
// one to see them on the map. `hidden` is the list of states switched off.
function NearbyRiders({ riders, me, offline, updatedAt, hidden, onToggle, onPick }) {
  const order = (r) => GROUPS.findIndex((g) => g.state === squadState(r));
  const rows = riders
    .filter((r) => !hidden.includes(squadState(r)))
    .map((r) => ({ r, km: me ? haversineKm([me.lat, me.lng], [r.lat, r.lng]) : null }))
    .sort((a, b) => order(a.r) - order(b.r) || (a.km ?? 0) - (b.km ?? 0));

  return (
    <div className="mt-3">
      {offline && (
        <p className="mb-2 rounded-2xl bg-amber-100 p-2.5 text-center text-xs font-bold text-amber-700">
          📵 You have no internet. Your own pin is still live
          {updatedAt ? `; other riders are where they were ${formatRelativeTime(updatedAt)}.` : "."}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Riders shown on the map">
        {GROUPS.map(({ state, label, dot }) => {
          const on = !hidden.includes(state);
          return (
            <button
              key={state}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(state)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                on ? "bg-surface text-ink" : "bg-white text-muted line-through opacity-60 ring-1 ring-slate-200"
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
              {label} ({riders.filter((r) => squadState(r) === state).length})
            </button>
          );
        })}
      </div>
      {rows.length > 0 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {rows.map(({ r, km }) => (
            <button
              key={r.riderId}
              type="button"
              onClick={() => onPick(r)}
              className="flex-shrink-0 rounded-2xl bg-surface px-3 py-2 text-left"
            >
              <span className="flex items-center gap-1.5 font-display text-sm font-bold text-ink">
                <span className={`h-2 w-2 rounded-full ${riderStatus(r).dot}`} />
                {r.name}
              </span>
              <span className="block text-xs text-muted">
                {km != null && `${distanceLabel(km)} away · `}
                {squadState(r) === "live" ? "" : "seen "}
                {formatRelativeTime(r.recordedAt)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default memo(NearbyRiders);
