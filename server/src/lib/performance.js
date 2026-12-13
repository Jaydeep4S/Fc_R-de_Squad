import { readPages, supabase } from "../db.js";
import { haversineKm } from "./geo.js";
import { isBreakPoint } from "./rideMath.js";
import { listSessions, raceForDay, sessionState, sessionWindow, withState } from "./race.js";

// A ride must be at least this long to count for "fastest ride", so a short
// downhill sprint can't take the record.
export const FASTEST_MIN_KM = 5;
// Matches liveSquad.js: a longer gap between location points starts a new ride.
const NEW_RIDE_GAP_MS = 30 * 60 * 1000;
// Location points are kept this long (routes/locations.js).
const LOCATION_WINDOW_MS = 48 * 60 * 60 * 1000;
// A ride's times and its location points come from different clocks.
const CLOCK_SLACK_MS = 30 * 1000;

const ms = (iso) => new Date(iso).getTime();
const overlapMs = (aFrom, aTo, bFrom, bTo) => Math.max(0, Math.min(aTo, bTo) - Math.max(aFrom, bFrom));

// `liveKm` (Map riderId -> { km, seconds }) adds km ridden but not saved yet:
// a ride still going on. It adds to a rider's km, not to their ride count.
function summarize(rides, riderById, liveKm = new Map()) {
  const byRider = new Map();
  const rowFor = (riderId) => {
    const rider = riderById.get(riderId);
    if (!rider) return null;
    let row = byRider.get(rider.id);
    if (!row) {
      row = { riderId: rider.id, name: rider.name, bibNumber: rider.bibNumber, city: rider.city, km: 0, seconds: 0, rides: 0, longestKm: 0, liveKm: 0 };
      byRider.set(rider.id, row);
    }
    return row;
  };
  for (const ride of rides) {
    const row = rowFor(ride.riderId);
    if (!row) continue;
    row.km += ride.distanceKm;
    row.seconds += ride.durationSeconds;
    row.rides += 1;
    row.longestKm = Math.max(row.longestKm, ride.distanceKm);
  }
  for (const [riderId, live] of liveKm) {
    const row = rowFor(riderId);
    if (!row) continue;
    row.km += live.km;
    row.seconds += live.seconds;
    row.liveKm = live.km;
  }

  const ranking = [...byRider.values()]
    .filter((row) => row.km >= 0.05)
    .map((row) => ({ ...row, avgKmh: row.seconds > 0 ? row.km / (row.seconds / 3600) : 0 }))
    .sort((a, b) => b.km - a.km || b.avgKmh - a.avgKmh);

  const recordFrom = (ride, value) => {
    if (!ride) return null;
    const rider = riderById.get(ride.riderId);
    return { riderId: rider.id, name: rider.name, bibNumber: rider.bibNumber, value, startedAt: ride.startedAt };
  };
  const counted = rides.filter((ride) => riderById.has(ride.riderId));
  const longest = counted.reduce((best, r) => (!best || r.distanceKm > best.distanceKm ? r : best), null);
  const fastest = counted
    .filter((r) => r.distanceKm >= FASTEST_MIN_KM)
    .reduce((best, r) => (!best || r.avgSpeedKmh > best.avgSpeedKmh ? r : best), null);
  const top = ranking[0];
  const mostRides = ranking.reduce((best, r) => (!best || r.rides > best.rides ? r : best), null);
  const asRecord = (row, value) => row && { riderId: row.riderId, name: row.name, bibNumber: row.bibNumber, value };

  return {
    ranking,
    records: {
      mostKm: asRecord(top, top?.km),
      longestRide: recordFrom(longest, longest?.distanceKm),
      fastestRide: recordFrom(fastest, fastest?.avgSpeedKmh),
      mostRides: asRecord(mostRides?.rides ? mostRides : null, mostRides?.rides),
    },
    totals: {
      km: ranking.reduce((sum, r) => sum + r.km, 0),
      rides: counted.length,
      riders: ranking.length,
    },
  };
}

// Km of `path` ridden inside `windows` ([{ from, to }] in ms), from the time
// on each point. Null if the path has no times.
function kmInside(path, windows) {
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (isBreakPoint(b)) continue; // no riding across a pause
    const ta = a[2];
    const tb = b[2];
    if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
    const segment = haversineKm(a, b);
    if (tb <= ta) {
      if (windows.some((w) => ta >= w.from && ta < w.to)) km += segment;
      continue;
    }
    const inside = windows.reduce((sum, w) => sum + overlapMs(ta, tb, w.from, w.to), 0);
    km += (segment * inside) / (tb - ta);
  }
  return km;
}

// What of each ride was ridden inside `windows`: rides wholly inside count
// whole, rides partly inside count only that part (so riding before the start
// gun or after the finish doesn't count), rides outside not at all.
async function clipRides(rides, windows) {
  const out = [];
  const partial = [];
  for (const ride of rides) {
    const start = ms(ride.startedAt);
    const end = Math.max(start, ms(ride.endedAt || ride.startedAt));
    if (windows.some((w) => start >= w.from && end <= w.to)) {
      out.push(ride);
      continue;
    }
    const inside = windows.reduce((sum, w) => sum + overlapMs(start, end, w.from, w.to), 0);
    if (inside > 0) partial.push({ ride, fraction: inside / (end - start) });
  }
  const paths = new Map();
  for (let i = 0; i < partial.length; i += 100) {
    const ids = partial.slice(i, i + 100).map((p) => p.ride.id);
    const { data, error } = await supabase.from("rides").select("id, path").in("id", ids);
    if (error) throw error;
    for (const row of data) paths.set(row.id, row.path);
  }
  for (const { ride, fraction } of partial) {
    let km = null;
    try {
      km = kmInside(JSON.parse(paths.get(ride.id)), windows);
    } catch {
      // unreadable path: share the distance out by time instead
    }
    out.push({
      ...ride,
      distanceKm: km ?? ride.distanceKm * fraction,
      durationSeconds: Math.round(ride.durationSeconds * fraction),
    });
  }
  return out;
}

// Km ridden inside `windows` that isn't in any saved ride yet: riders still
// out on the road. Worked out from their location points, which are only kept
// for 48 hours. Returns Map riderId -> { km, seconds }.
async function unsavedKm(windows, allRides) {
  const now = Date.now();
  const recent = windows.filter((w) => w.to > now - LOCATION_WINDOW_MS);
  if (!recent.length) return new Map();
  const fromIso = new Date(Math.min(...recent.map((w) => w.from))).toISOString();
  const toIso = new Date(Math.max(...recent.map((w) => w.to))).toISOString();
  const points = await readPages((from, to) =>
    supabase.from("locations").select("id, riderId, lat, lng, recordedAt")
      .gte("recordedAt", fromIso).lte("recordedAt", toIso).order("id").range(from, to)
  );

  // Points during a saved ride are already counted in that ride.
  const saved = new Map(); // riderId -> [[from, to]]
  for (const ride of allRides) {
    if (!saved.has(ride.riderId)) saved.set(ride.riderId, []);
    saved.get(ride.riderId).push([ms(ride.startedAt) - CLOCK_SLACK_MS, ms(ride.endedAt || ride.startedAt) + CLOCK_SLACK_MS]);
  }
  const inWindow = (t) => recent.findIndex((w) => t >= w.from && t <= w.to);

  const byRider = new Map();
  for (const p of points) {
    const t = ms(p.recordedAt);
    const spans = saved.get(p.riderId) || [];
    if (spans.some(([a, b]) => t >= a && t <= b)) continue;
    const w = inWindow(t);
    if (w < 0) continue;
    if (!byRider.has(p.riderId)) byRider.set(p.riderId, []);
    byRider.get(p.riderId).push({ t, w, lat: p.lat, lng: p.lng });
  }

  const result = new Map();
  for (const [riderId, list] of byRider) {
    list.sort((a, b) => a.t - b.t);
    let km = 0;
    let seconds = 0;
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      if (a.w !== b.w || b.t - a.t > NEW_RIDE_GAP_MS) continue;
      km += haversineKm([a.lat, a.lng], [b.lat, b.lng]);
      seconds += (b.t - a.t) / 1000;
    }
    if (km > 0) result.set(riderId, { km, seconds: Math.round(seconds) });
  }
  return result;
}

// Ranking, records and totals for what was ridden inside `windows`. With
// `live`, km not saved yet (rides still going on) count too.
async function windowSummary(windows, rides, allRides, riderById, { live = false } = {}) {
  const clipped = await clipRides(rides, windows);
  const flagged = await clipRides(allRides.filter((ride) => ride.flagged), windows);
  const liveKm = live ? await unsavedKm(windows, allRides) : new Map();
  return {
    ...summarize(clipped, riderById, liveKm),
    flagged: summarize(flagged, riderById).ranking,
  };
}

// Best performers for a range [from, to) (returned as `day`, which the app
// uses for "today") and overall: every ride before `to`.
// `race` is the race to rank by for that day (the live one, or the latest
// that day): only km ridden between its start and end count, rides still
// going on included. `races` lists every race session.
// With `raceId`, `day` is that race; "all" adds up every race day that
// started in [from, to), for the overall race ranking over chosen dates.
// Only approved riders count. Flagged rides don't, but `day.flagged` lists
// them, so nobody wonders where a ride went.
export async function performanceFor(fromIso, toIso, { raceId = null } = {}) {
  const now = Date.now();
  // A race day that started before `to` may run past it: read its rides too.
  const ridesTo = raceId ? new Date(now).toISOString() : toIso;
  const [riders, allRides, sessions] = await Promise.all([
    readPages((from, to) =>
      supabase.from("riders").select("id, name, bibNumber, city").eq("status", "approved").order("id").range(from, to)
    ),
    readPages((from, to) =>
      supabase.from("rides").select("id, riderId, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt, flagged")
        .lt("startedAt", ridesTo).order("id").range(from, to)
    ),
    listSessions(),
  ]);
  const riderById = new Map(riders.map((rider) => [rider.id, rider]));
  const rides = allRides.filter((ride) => !ride.flagged);
  const started = sessions.filter((s) => sessionState(s, now) !== "upcoming");

  let raceSessions = null;
  if (raceId === "all") raceSessions = started.filter((s) => s.startsAt >= fromIso && s.startsAt < toIso);
  else if (raceId) raceSessions = started.filter((s) => s.id === raceId);
  else {
    const today = raceForDay(sessions, fromIso, toIso, now);
    raceSessions = today ? [today] : null;
  }

  let race = null;
  if (raceSessions?.length) {
    const windows = raceSessions.map((s) => sessionWindow(s, now));
    race = {
      sessions: raceSessions.map((s) => withState(s, now)),
      from: fromIso,
      to: toIso,
      live: raceSessions.some((s) => sessionState(s, now) === "live"),
      ...(await windowSummary(windows, rides, allRides, riderById, { live: true })),
    };
  }

  const day = raceId
    ? race || { ...summarize([], riderById), flagged: [] }
    : await windowSummary([{ from: ms(fromIso), to: ms(toIso) }], rides, allRides, riderById);

  return {
    day,
    overall: summarize(rides, riderById),
    race,
    races: sessions.map((s) => withState(s, now)),
    fastestMinKm: FASTEST_MIN_KM,
  };
}
