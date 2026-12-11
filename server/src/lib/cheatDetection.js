import { haversineKm } from "./geo.js";
import { isEstimatedPoint } from "./rideMath.js";

// Organisers' rule: riding at or above the flag speed (25 km/h unless an admin
// changes it) gets a ride flagged for review.
// A single GPS segment can't be trusted on its own (two fixes a few seconds
// apart jitter by tens of metres, which reads as 30+ km/h), so a ride is
// flagged when its overall average is above the limit, or when it stays above
// the limit for a full minute.
export const DEFAULT_SPEED_LIMIT_KMH = 25;
// How the flag reason of a ride an admin has cleared starts.
export const CLEARED_BY = "Cleared by ";
const MIN_SUSTAINED_SECONDS = 60;
const MIN_SEGMENT_SECONDS = 5; // ignore noisy back-to-back GPS fixes
const MIN_AVERAGE_KM = 0.2; // a few metres of GPS wobble can't be judged by its average

// `path` is an array of [lat, lng, epochMs] points, in order. A point with two
// more numbers ([…, pausedAtMs, resumedAtMs]) is the first one after a manual
// pause: the gap before it isn't riding, so it's neither distance nor speed.
// `reportedAvgKmh` is the average the app saved for the ride (distance over
// moving time, the number riders and rankings see). It counts too, because the
// path's own clock includes stops and GPS gaps that make a fast ride look slow.
// Road filled in where GPS was lost is our own guess, so a ride is never
// flagged for it: across such a gap only the straight line between the two
// real positions counts.
export function detectSuspiciousSpeed(fullPath, limitKmh = DEFAULT_SPEED_LIMIT_KMH, reportedAvgKmh = 0) {
  const empty = { flagged: false, reason: null, maxSustainedKmh: 0, maxSustainedSeconds: 0 };
  const path = Array.isArray(fullPath) ? fullPath.filter((p) => !isEstimatedPoint(p)) : [];
  if (path.length < 2) return empty;

  // Speed is measured over windows of at least MIN_SEGMENT_SECONDS (GPS gives a
  // fix every second or so, and one-second hops are too noisy on their own).
  let anchorIdx = 0; // start of the current window
  let windowKm = 0;
  let runStartMs = null; // when the current over-the-limit run began
  let runKm = 0; // and how far it has gone
  let best = { kmh: 0, seconds: 0 };
  let totalKm = 0;

  for (let i = 1; i < path.length; i++) {
    const [lat1, lng1] = path[i - 1];
    const [lat2, lng2, t2] = path[i];
    if (path[i].length >= 5) {
      anchorIdx = i;
      windowKm = 0;
      runStartMs = null;
      continue;
    }
    const distKm = haversineKm([lat1, lng1], [lat2, lng2]);
    totalKm += distKm;
    windowKm += distKm;
    const t1 = path[anchorIdx][2];
    if (typeof t1 !== "number" || typeof t2 !== "number") continue;

    const dtSeconds = (t2 - t1) / 1000;
    if (dtSeconds < MIN_SEGMENT_SECONDS) continue; // keep growing the window

    const speedKmh = windowKm / (dtSeconds / 3600);
    if (speedKmh >= limitKmh) {
      if (runStartMs === null) {
        runStartMs = t1;
        runKm = 0;
      }
      runKm += windowKm;
      const runSeconds = (t2 - runStartMs) / 1000;
      if (runSeconds > best.seconds) best = { kmh: runKm / (runSeconds / 3600), seconds: runSeconds };
    } else {
      runStartMs = null;
    }
    anchorIdx = i;
    windowKm = 0;
  }

  const totalSeconds = (path[path.length - 1][2] - path[0][2]) / 1000;
  const pathAvgKmh = totalSeconds > 0 ? totalKm / (totalSeconds / 3600) : 0;
  const savedAvgKmh = Number.isFinite(reportedAvgKmh) ? reportedAvgKmh : 0;
  const avgKmh = Math.max(pathAvgKmh, savedAvgKmh);
  const fastAverage = totalKm >= MIN_AVERAGE_KM && avgKmh >= limitKmh;
  const sustained = best.seconds >= MIN_SUSTAINED_SECONDS;

  let reason = null;
  if (fastAverage) {
    reason = `Average speed ${avgKmh.toFixed(1)} km/h is at or above the ${limitKmh} km/h limit.`;
  } else if (sustained) {
    const minutes = best.seconds >= 120 ? `${Math.round(best.seconds / 60)} min` : `${Math.round(best.seconds)} s`;
    reason = `Rode at ~${Math.round(best.kmh)} km/h for ${minutes}, at or above the ${limitKmh} km/h limit.`;
  }

  return {
    flagged: fastAverage || sustained,
    reason,
    maxSustainedKmh: Math.round(best.kmh),
    maxSustainedSeconds: Math.round(best.seconds),
  };
}
