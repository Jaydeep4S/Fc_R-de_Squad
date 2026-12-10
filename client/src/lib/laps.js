import { haversineKm, isBreakPoint, segmentSeconds } from "./rideMath.js";

export const LAP_KM = 5;
const MIN_PARTIAL_KM = 0.05; // don't list a final "lap" of a few metres

function lap(number, km, ms, complete) {
  const seconds = Math.max(0, ms / 1000);
  return { number, km, seconds, avgKmh: seconds > 0 ? km / (seconds / 3600) : 0, complete };
}

// Splits a ride into laps of `lapKm` (1 km splits, 5 km laps…). `path` is
// [lat, lng, epochMs][], in order. Lap times use moving time, like the live
// timer: a stop counts for at most AUTO_PAUSE_SECONDS, a GPS gap while riding
// counts in full, and a manual pause not at all. Distance moved while paused doesn't count. The moment each mark is
// crossed is interpolated between the GPS fixes either side of it. Whatever
// is left after the last full lap is returned as a final, incomplete lap.
export function computeLaps(path, lapKm = LAP_KM) {
  if (!Array.isArray(path) || path.length < 2) return [];

  const laps = [];
  let coveredKm = 0;
  let movingMs = 0;
  let nextMarkKm = lapKm;
  let lapStartMs = 0;

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const segmentKm = isBreakPoint(b) ? 0 : haversineKm(a, b);
    const segmentMs = segmentSeconds(a, b) * 1000;
    while (segmentKm > 0 && coveredKm + segmentKm >= nextMarkKm) {
      const fraction = (nextMarkKm - coveredKm) / segmentKm;
      const markMs = movingMs + fraction * segmentMs;
      laps.push(lap(laps.length + 1, lapKm, markMs - lapStartMs, true));
      lapStartMs = markMs;
      nextMarkKm += lapKm;
    }
    coveredKm += segmentKm;
    movingMs += segmentMs;
  }

  const remainingKm = coveredKm - (nextMarkKm - lapKm);
  if (remainingKm >= MIN_PARTIAL_KM) {
    laps.push(lap(laps.length + 1, remainingKm, movingMs - lapStartMs, false));
  }
  return laps;
}
