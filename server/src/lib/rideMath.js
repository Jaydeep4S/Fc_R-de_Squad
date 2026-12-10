import { haversineKm } from "./geo.js";

// Same rules as the tracker's live timer (client/src/lib/rideMath.js): keep
// the two in step.

// The live timer auto-pauses once the rider hasn't moved for this long.
export const AUTO_PAUSE_SECONDS = 45;
// GPS gaps (screen off, tunnel…): if the rider still covered ground at this
// average speed or more across the gap, they were riding the whole time.
export const GAP_MOVING_KMH = 5;

// A path point is [lat, lng, epochMs]. Two more numbers mark the first point
// after a manual pause: [lat, lng, epochMs, pausedAtMs, resumedAtMs]. One more
// number (0) marks a point filled in along the road across a GPS gap:
// [lat, lng, epochMs, 0].
export const isBreakPoint = (p) => p.length >= 5;
export const isEstimatedPoint = (p) => p.length === 4;

const clampSeconds = (ms) => Math.max(0, ms / 1000);

// Seconds of riding in a gap of `gapMs` with no GPS fix, during which the rider
// moved `km`. Short gaps count in full. A longer gap counts in full if the rider
// kept moving across it; otherwise only as long as covering `km` takes at
// GAP_MOVING_KMH (and at least AUTO_PAUSE_SECONDS, like the live timer).
export function gapRidingSeconds(gapMs, km = 0) {
  const gap = clampSeconds(gapMs);
  if (gap <= AUTO_PAUSE_SECONDS) return gap;
  return Math.min(gap, Math.max(AUTO_PAUSE_SECONDS, (km / GAP_MOVING_KMH) * 3600));
}

// Seconds of riding between point `a` and the next point `b`.
export function segmentSeconds(a, b) {
  if (isBreakPoint(b)) return gapRidingSeconds(b[3] - a[2]) + gapRidingSeconds(b[2] - b[4]);
  return gapRidingSeconds(b[2] - a[2], haversineKm(a, b));
}

// Time spent riding along `path`, from `startMs` (when Start was tapped) up to
// `endMs` (when the ride was stopped), if given.
export function movingSeconds(path, startMs = null, endMs = null) {
  if (!path.length) return 0;
  let total = startMs != null ? gapRidingSeconds(path[0][2] - startMs) : 0;
  for (let i = 1; i < path.length; i++) total += segmentSeconds(path[i - 1], path[i]);
  if (endMs != null) total += gapRidingSeconds(endMs - path[path.length - 1][2]);
  return total;
}

// Kilometres ridden along `path` (nothing across a manual pause).
export function pathKm(path) {
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    if (!isBreakPoint(path[i])) km += haversineKm(path[i - 1], path[i]);
  }
  return km;
}
