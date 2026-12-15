import { haversineKm } from "./rideMath.js";

// Where `position` ([lat, lng]) is along `line` ([[lat, lng]]): how far off it
// (`offKm`), how far along (`doneKm`), what's left (`leftKm`), and the line
// still ahead, starting from the nearest point on it.
export function progressAlong(line, position) {
  const cosLat = Math.cos((position[0] * Math.PI) / 180);
  let best = { off: Infinity, index: 0, point: line[0], doneKm: 0 };
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    // Flat-map maths is exact enough over one stretch of road.
    const dx = (b[1] - a[1]) * cosLat;
    const dy = b[0] - a[0];
    const length2 = dx * dx + dy * dy;
    const t = length2 ? Math.min(1, Math.max(0, ((position[1] - a[1]) * cosLat * dx + (position[0] - a[0]) * dy) / length2)) : 0;
    const point = [a[0] + dy * t, a[1] + (b[1] - a[1]) * t];
    const off = haversineKm(position, point);
    const segment = haversineKm(a, b);
    if (off < best.off) best = { off, index: i, point, doneKm: total + segment * t };
    total += segment;
  }
  return {
    offKm: best.off,
    doneKm: best.doneKm,
    leftKm: total - best.doneKm,
    ahead: [best.point, ...line.slice(best.index)],
  };
}

// Where on `line` to write its time: the point furthest from the `others`, so
// each label sits on a stretch only its own route takes.
export function labelSpot(line, others) {
  const step = Math.max(1, Math.floor(line.length / 40));
  const points = line.filter((_, i) => i % step === 0);
  const middle = points[Math.floor(points.length / 2)];
  if (!others.length) return middle;
  let best = { off: -1, p: middle };
  for (const p of points) {
    const off = Math.min(...others.map((o) => progressAlong(o, p).offKm));
    if (off > best.off) best = { off, p };
  }
  return best.p;
}

export function formatMinutes(minutes) {
  const min = Math.max(1, Math.round(minutes));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} hr ${min % 60}`;
}

export function formatDistance(km) {
  return km < 0.995 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`;
}
