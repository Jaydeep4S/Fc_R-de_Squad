import { haversineKm } from "./geo.js";
import { AUTO_PAUSE_SECONDS, GAP_MOVING_KMH, isBreakPoint, isEstimatedPoint, movingSeconds, pathKm } from "./rideMath.js";

// When a phone's screen goes off, the browser stops getting GPS fixes, and the
// ride jumps in a straight line from where the screen went off to where it came
// back on. A straight line is shorter than the road, so riders lose distance.
// Each such gap is filled in with the road route between the two ends, so the
// ride's distance follows the road. The filled-in points are marked as
// estimated ([lat, lng, epochMs, 0]).
//
// Only the two ends of a gap are sent to the routing service, with nothing
// that identifies the rider. ROUTING_URL picks the service (any OSRM server);
// ROUTING_URL=off turns filling off (straight lines are kept, as before).
export const ROUTING_URL = (process.env.ROUTING_URL || "https://router.project-osrm.org").replace(/\/+$/, "");
export const ROUTING_PROFILE = process.env.ROUTING_PROFILE || "driving";
export const ROUTING_TIMEOUT_MS = 8000;
const MIN_GAP_KM = 0.2; // shorter jumps are close enough to the road already
// A road route much longer than the straight line, or one the rider could only
// have covered at motorbike speed, is the wrong road (the routing service
// follows one-way streets and U-turns that a bicycle doesn't have to).
const MAX_DETOUR = 2;
const MAX_FILL_KMH = 30;
const STEP_KM = 0.1; // filled-in points at most this far apart

export const routingEnabled = () => ROUTING_URL.toLowerCase() !== "off";

async function roadRoute(from, to) {
  const coords = `${from[1]},${from[0]};${to[1]},${to[0]}`;
  const url = `${ROUTING_URL}/route/v1/${ROUTING_PROFILE}/${coords}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS) });
    if (!res.ok) return null;
    const data = await res.json();
    const line = data?.routes?.[0]?.geometry?.coordinates;
    if (data?.code !== "Ok" || !Array.isArray(line) || line.length < 2) return null;
    return line.map(([lng, lat]) => [lat, lng]);
  } catch {
    return null;
  }
}

// Points every STEP_KM or less along `line`, each with its distance from the start.
function resample(line) {
  const out = [{ p: line[0], km: 0 }];
  let km = 0;
  for (let i = 1; i < line.length; i++) {
    const segKm = haversineKm(line[i - 1], line[i]);
    const steps = Math.max(1, Math.ceil(segKm / STEP_KM));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      out.push({
        p: [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f],
        km: km + segKm * f,
      });
    }
    km += segKm;
  }
  return { points: out, km };
}

// The road between fixes `a` and `b`, as estimated points strictly between
// them, timed so the ride's moving time stays right: spread over the whole gap
// if the rider kept moving, otherwise ridden at GAP_MOVING_KMH up to `b`.
function fillPoints(a, b, line) {
  const { points, km } = resample(line);
  const gapMs = b[2] - a[2];
  const rideMs = Math.min(gapMs, Math.max(AUTO_PAUSE_SECONDS * 1000, (km / GAP_MOVING_KMH) * 3600000));
  const startMs = b[2] - rideMs;
  // Drop the route's own end points: the real fixes a and b stand for them.
  return points.slice(1, -1).map(({ p, km: at }) => [p[0], p[1], Math.round(startMs + (rideMs * at) / km), 0]);
}

function isUnlikely(roadKm, a, b) {
  const straightKm = haversineKm(a, b);
  const hours = (b[2] - a[2]) / 3600000;
  if (roadKm > straightKm * MAX_DETOUR + 0.2) return true;
  return roadKm / hours > MAX_FILL_KMH && straightKm / hours <= MAX_FILL_KMH;
}

// `path` without the filled-in stretches that `isUnlikely` would reject now
// (rides saved before that rule may have them).
export function dropUnlikelyFills(path) {
  const out = [];
  let fill = [];
  for (const p of path) {
    if (isEstimatedPoint(p)) {
      fill.push(p);
      continue;
    }
    const a = out[out.length - 1];
    if (fill.length && a && !isUnlikely(pathKm([a, ...fill, p]), a, p)) out.push(...fill);
    fill = [];
    out.push(p);
  }
  return out;
}

function gapsIn(path) {
  const gaps = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (isBreakPoint(b)) continue;
    if (b[2] - a[2] <= AUTO_PAUSE_SECONDS * 1000) continue;
    if (haversineKm(a, b) < MIN_GAP_KM) continue;
    gaps.push(i);
  }
  return gaps;
}

// Whether the phone lost GPS for longer than the auto-pause while riding.
export function hasGpsGaps(path) {
  for (let i = 1; i < path.length; i++) {
    if (!isBreakPoint(path[i]) && path[i][2] - path[i - 1][2] > AUTO_PAUSE_SECONDS * 1000) return true;
  }
  return false;
}

// Returns { path, filledGaps, failedGaps }: the path with every GPS gap filled
// along the road where the routing service could find one.
export async function fillGpsGaps(path) {
  if (!routingEnabled() || !Array.isArray(path)) return { path, filledGaps: 0, failedGaps: 0 };
  const gaps = gapsIn(path);
  if (!gaps.length) return { path, filledGaps: 0, failedGaps: 0 };

  const fills = new Map();
  let failedGaps = 0;
  for (const i of gaps) {
    const a = path[i - 1];
    const b = path[i];
    const line = await roadRoute(a, b);
    if (!line) {
      failedGaps += 1;
      continue;
    }
    const { km } = resample(line);
    if (isUnlikely(km, a, b)) continue; // keep the straight line
    fills.set(i, fillPoints(a, b, line));
  }

  const out = [];
  path.forEach((p, i) => {
    if (fills.has(i)) out.push(...fills.get(i));
    out.push(p);
  });
  return { path: out, filledGaps: fills.size, failedGaps };
}

// A ride's distance, moving time and average, worked out from its path (with
// any GPS gaps filled in first).
export async function measureRide(path, startedAt, endedAt) {
  const filled = await fillGpsGaps(path);
  const startMs = new Date(startedAt).getTime();
  const endMs = new Date(endedAt).getTime();
  const distanceKm = pathKm(filled.path);
  const durationSeconds = Math.max(
    1,
    Math.round(
      movingSeconds(filled.path, Number.isFinite(startMs) ? startMs : null, Number.isFinite(endMs) ? endMs : null)
    )
  );
  return {
    path: filled.path,
    distanceKm,
    durationSeconds,
    avgSpeedKmh: distanceKm / (durationSeconds / 3600),
    filledGaps: filled.filledGaps,
    failedGaps: filled.failedGaps,
  };
}
