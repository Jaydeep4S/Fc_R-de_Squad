import { squadState } from "../lib/squadStatus.js";
import { formatRelativeTime } from "../lib/rideMath.js";
import { formatDistance, formatMinutes } from "../lib/routeProgress.js";

const firstName = (target) => target.name.split(" ")[0];
const lastSeen = (target) =>
  squadState(target) !== "live" && target.recordedAt ? `Last seen here ${formatRelativeTime(target.recordedAt)}` : "";

// While choosing a route: from where to whom, over the top of the ride map.
export function RouteEnds({ target, located }) {
  return (
    <div className="absolute inset-x-3 top-3 z-10 rounded-2xl bg-white px-4 py-3 shadow-soft">
      <p className="flex items-center gap-3 text-sm text-blue-600">
        <span className="h-3 w-3 flex-shrink-0 rounded-full bg-blue-600 ring-4 ring-blue-100" />
        {located ? "Your location" : "Finding your location…"}
      </p>
      <div className="my-2 ml-6 border-t border-slate-200" />
      <p className="flex items-center gap-3 text-sm text-ink">
        <span className="w-3 flex-shrink-0 text-center leading-none" aria-hidden>📍</span>
        <span className="min-w-0 truncate">
          <b>{target.name}</b>
          {lastSeen(target) && <span className="text-xs text-amber-700"> · {lastSeen(target)}</span>}
        </span>
      </p>
    </div>
  );
}

// Under the map while choosing a route: each one's time and length, and Start.
export function RouteSheet({ target, directions, denied, onPick, onStart, onClose }) {
  const { routes = [], picked = 0, straight, loading, arrived, findingMore } = directions || {};
  const route = routes[picked];
  const fastest = routes.length ? Math.min(...routes.map((r) => r.minutes)) : 0;
  const slower = route ? Math.round(route.minutes - fastest) : 0;
  const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`;

  let title = denied ? "Turn on GPS to get directions" : "Finding your location…";
  let detail = "";
  if (arrived) title = `You're already with ${firstName(target)}`;
  else if (loading) title = "Finding routes…";
  else if (straight) [title, detail] = [`${formatDistance(directions.km)} in a straight line`, "No road route right now. Check your internet."];
  else if (route) {
    detail = findingMore ? "Looking for other ways…" : slower >= 1 ? `${slower} min slower than the fastest` : routes.length > 1 ? "Fastest route" : "Best route";
  }

  return (
    <div className="rounded-t-3xl bg-white px-4 pb-3 pt-4 shadow-[0_-8px_24px_-8px_rgba(15,23,42,0.25)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold text-ink">🚴 Cycle to {firstName(target)}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close directions"
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-surface text-ink"
        >
          ✕
        </button>
      </div>

      {routes.length > 1 && (
        <div className="mt-2 flex gap-2 border-b border-slate-200" role="group" aria-label="Routes">
          {routes.map((r, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === picked}
              onClick={() => onPick(i)}
              className={`-mb-px border-b-4 px-3 py-2 text-sm font-bold ${i === picked ? "border-primary text-primary" : "border-transparent text-muted"}`}
            >
              {formatMinutes(r.minutes)}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3" role="status">
        {route && !arrived ? (
          <p className="font-display text-xl text-ink">
            <b className="text-emerald-700">{formatMinutes(route.minutes)}</b> ({formatDistance(route.km)})
          </p>
        ) : (
          <p className="font-display text-lg font-bold text-ink">{title}</p>
        )}
        <p className="min-h-[1.25rem] text-sm text-muted">{detail}</p>
      </div>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onStart}
          disabled={!directions || loading || arrived}
          className="flex-1 rounded-full bg-primaryDark py-3 font-display font-bold text-white disabled:opacity-50"
        >
          ➤ Start
        </button>
        <a
          href={googleUrl}
          target="_blank"
          rel="noreferrer"
          className="flex-1 rounded-full bg-cyan-100 py-3 text-center font-display font-bold text-primaryDark"
        >
          Google Maps
        </a>
      </div>
    </div>
  );
}

// Over the top of the ride map on the way there: the next turn, how far there
// is to go, and a button to stop.
export default function DirectionsCard({ target, directions, denied, onStop }) {
  const name = firstName(target);
  let icon = "📡";
  let headline = denied ? "Turn on GPS to get directions" : "Finding your location…";
  if (directions) {
    const { arrived, loading, straight, next } = directions;
    if (arrived) [icon, headline] = ["🎉", `You've reached ${name}`];
    else if (loading) [icon, headline] = ["🧭", "Finding the way…"];
    else if (straight) [icon, headline] = ["🧭", "No road route, straight line shown"];
    else if (next) [icon, headline] = [next.icon, `${next.text} in ${formatDistance(next.inKm)}`];
    else [icon, headline] = ["⬆️", "Follow the blue line"];
  }

  return (
    <div className="absolute left-14 right-2 top-2 z-10 flex items-center gap-2 rounded-2xl bg-primaryDark p-2.5 text-white shadow-soft">
      <span className="flex-shrink-0 text-2xl" aria-hidden>{icon}</span>
      <div className="min-w-0 flex-1">
        <p role="status" className="font-display text-sm font-bold leading-tight">{headline}</p>
        <p className="mt-0.5 truncate text-xs text-white/80">
          To {name}
          {directions && !directions.arrived && ` · ${formatDistance(directions.km)}${directions.minutes == null ? "" : ` · ${formatMinutes(directions.minutes)}`}`}
        </p>
        {lastSeen(target) && <p className="truncate text-[11px] font-bold text-amber-200">{lastSeen(target)}</p>}
      </div>
      <button
        type="button"
        onClick={onStop}
        aria-label="Stop directions"
        className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-white/20 text-base font-bold"
      >
        ✕
      </button>
    </div>
  );
}
