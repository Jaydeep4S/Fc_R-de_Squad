export function haversineKm([lat1, lon1], [lat2, lon2]) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// `fromDate`/`toDate` are plain "YYYY-MM-DD" strings from a <input type="date">,
// or empty/undefined for an open-ended side of the range.
export function isWithinDateRange(isoString, fromDate, toDate) {
  const d = new Date(isoString);
  if (fromDate && d < new Date(`${fromDate}T00:00:00`)) return false;
  if (toDate && d > new Date(`${toDate}T23:59:59.999`)) return false;
  return true;
}

export function formatRelativeTime(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const diffSec = Math.round(diffMs / 1000);
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}

// The tracker pauses its timer once the rider hasn't moved for this long.
export const AUTO_PAUSE_SECONDS = 45;
// GPS gaps (screen off, tunnel…): if the rider still covered ground at this
// average speed or more across the gap, they were riding the whole time.
// Same rules as the server (server/src/lib/rideMath.js): keep them in step.
export const GAP_MOVING_KMH = 5;

// A path point is [lat, lng, epochMs]. After the rider pauses and resumes, the
// first point is a "break": [lat, lng, epochMs, pausedAtMs, resumedAtMs]. No
// distance counts from the point before it (the rider may have walked about
// while paused), and only the riding either side of the pause counts as time.
export function isBreakPoint(point) {
  return point.length >= 5;
}

// A point the server filled in along the road where the phone lost GPS
// (screen off): [lat, lng, epochMs, 0].
export function isEstimatedPoint(point) {
  return point.length === 4;
}

// Seconds of riding in a gap of `gapMs` with no GPS fix, during which the rider
// moved `km`. Short gaps count in full. A longer gap counts in full if the rider
// kept moving across it; otherwise only as long as covering `km` takes at
// GAP_MOVING_KMH (and at least AUTO_PAUSE_SECONDS, like the live timer).
export function gapRidingSeconds(gapMs, km = 0) {
  const gap = Math.max(0, gapMs / 1000);
  if (gap <= AUTO_PAUSE_SECONDS) return gap;
  return Math.min(gap, Math.max(AUTO_PAUSE_SECONDS, (km / GAP_MOVING_KMH) * 3600));
}

// Seconds of riding from `prev` (the previous point, or a time in ms) to `point`.
export function segmentSeconds(prev, point) {
  const prevMs = Array.isArray(prev) ? prev[2] : prev;
  if (isBreakPoint(point)) return gapRidingSeconds(point[3] - prevMs) + gapRidingSeconds(point[2] - point[4]);
  return gapRidingSeconds(point[2] - prevMs, Array.isArray(prev) ? haversineKm(prev, point) : 0);
}

// Time spent moving along `path`. Optionally counts from `startMs` (when the
// rider tapped Start) and up to `endMs` (now, or the moment they paused); the
// wait for a next fix counts for at most AUTO_PAUSE_SECONDS, like the timer.
export function movingSeconds(path, startMs = path[0]?.[2], endMs = null) {
  let total = 0;
  let prev = startMs;
  for (const point of path) {
    if (prev != null) total += segmentSeconds(prev, point);
    prev = point;
  }
  const lastMs = Array.isArray(prev) ? prev[2] : prev;
  if (endMs != null && lastMs != null) total += gapRidingSeconds(endMs - lastMs);
  return total;
}

// "YYYY-MM-DD" for a date in the viewer's own time zone.
export function toDateInput(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Start and end (exclusive) of a local calendar day, as ISO timestamps.
export function localDayRange(dateInput) {
  const start = new Date(`${dateInput}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function shiftDateInput(dateInput, days) {
  const d = new Date(`${dateInput}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toDateInput(d);
}
