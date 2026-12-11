import { formatRelativeTime } from "./rideMath.js";

export const LIVE_MS = 5 * 60 * 1000;
// Matches ON_ROAD_MS in the server's lib/liveSquad.js.
const ON_ROAD_MS = 3 * 60 * 60 * 1000;

// What a rider's position on a map means. A phone without internet can't
// report where it is, so an old position is never passed off as current.
//   live  - position from the last few minutes
//   lost  - on a ride, but their phone has stopped reporting (no internet)
//   idle  - not riding; the last place they were seen
// `none` - never seen.
export function squadState(r) {
  if (!r.recordedAt) return "none";
  const age = Date.now() - new Date(r.recordedAt).getTime();
  if (!r.onRoad || r.fromLastRide || age > ON_ROAD_MS) return "idle";
  return age < LIVE_MS ? "live" : "lost";
}

export const isRiding = (r) => ["live", "lost"].includes(squadState(r));

export function riderStatus(r) {
  switch (squadState(r)) {
    case "live":
      return { color: "#10b981", dot: "bg-emerald-500", label: `Riding now · ${formatRelativeTime(r.recordedAt)}` };
    case "lost":
      return { color: "#f59e0b", dot: "bg-amber-500", label: `No internet · was here ${formatRelativeTime(r.recordedAt)}` };
    case "idle":
      return { color: "#94a3b8", dot: "bg-slate-400", label: `Not riding · last seen ${formatRelativeTime(r.recordedAt)}` };
    default:
      return { color: "#94a3b8", dot: "bg-slate-200", label: "No location yet" };
  }
}
