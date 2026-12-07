import { haversineKm } from "./geo.js";

// Organisers' rule: riding faster than the flag speed (25 km/h unless an admin
// changes it) gets a ride flagged for review.
// A single GPS segment can't be trusted on its own (two fixes a few seconds
// apart jitter by tens of metres, which reads as 30+ km/h), so a ride is
// flagged when its overall average is above the limit, or when it stays above
// the limit for a full minute.
export const DEFAULT_SPEED_LIMIT_KMH = 25;
const MIN_SUSTAINED_SECONDS = 60;
const MIN_SEGMENT_SECONDS = 5; // ignore noisy back-to-back GPS fixes

// `path` is an array of [lat, lng, epochMs] points, in order. A point with two
// more numbers ([…, pausedAtMs, resumedAtMs]) is the first one after a manual
// pause: the gap before it isn't riding, so it's neither distance nor speed.
export function detectSuspiciousSpeed(path, limitKmh = DEFAULT_SPEED_LIMIT_KMH) {
  const empty = { flagged: false, reason: null, maxSustainedKmh: 0, maxSustainedSeconds: 0 };
  if (!Array.isArray(path) || path.length < 2) return empty;

  let runStartIdx = null;
  let best = { kmh: 0, seconds: 0 };
  let totalKm = 0;

  for (let i = 1; i < path.length; i++) {
    const [lat1, lng1, t1] = path[i - 1];
    const [lat2, lng2, t2] = path[i];
    if (path[i].length >= 5) {
      runStartIdx = null;
      continue;
    }
    const distKm = haversineKm([lat1, lng1], [lat2, lng2]);
    totalKm += distKm;
    if (typeof t1 !== "number" || typeof t2 !== "number") continue;

    const dtSeconds = (t2 - t1) / 1000;
    if (dtSeconds < MIN_SEGMENT_SECONDS) continue; // too noisy to trust, skip without breaking the run

    const speedKmh = distKm / (dtSeconds / 3600);
    if (speedKmh > limitKmh) {
      if (runStartIdx === null) runStartIdx = i - 1;
      const runSeconds = (t2 - path[runStartIdx][2]) / 1000;
      if (runSeconds > best.seconds) best = { kmh: speedKmh, seconds: runSeconds };
    } else {
      runStartIdx = null;
    }
  }

  const totalSeconds = (path[path.length - 1][2] - path[0][2]) / 1000;
  const avgKmh = totalSeconds > 0 ? totalKm / (totalSeconds / 3600) : 0;
  const fastAverage = avgKmh > limitKmh;
  const sustained = best.seconds >= MIN_SUSTAINED_SECONDS;

  let reason = null;
  if (fastAverage) {
    reason = `Average speed ${avgKmh.toFixed(1)} km/h is above the ${limitKmh} km/h limit.`;
  } else if (sustained) {
    const minutes = best.seconds >= 120 ? `${Math.round(best.seconds / 60)} min` : `${Math.round(best.seconds)} s`;
    reason = `Rode at ~${Math.round(best.kmh)} km/h for ${minutes}, above the ${limitKmh} km/h limit.`;
  }

  return {
    flagged: fastAverage || sustained,
    reason,
    maxSustainedKmh: Math.round(best.kmh),
    maxSustainedSeconds: Math.round(best.seconds),
  };
}
