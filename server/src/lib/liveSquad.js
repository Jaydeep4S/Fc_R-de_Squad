import { readPages, readTable, supabase } from "../db.js";
import { haversineKm } from "./geo.js";

// Location points are only recorded while a rider's tracker is running, so a
// long gap between two consecutive points means the later one began a new ride.
const NEW_RIDE_GAP_MS = 30 * 60 * 1000;
// A rider whose last point is this recent, and who hasn't saved a ride since,
// is treated as out on the road: an older last point usually means they're
// riding without internet. Matches the client's lib/squadStatus.js.
const ON_ROAD_MS = 3 * 60 * 60 * 1000;
// A ride's end and its last point come from different clocks.
const CLOCK_SLACK_MS = 30 * 1000;
// Matches the location retention window in routes/locations.js.
const WINDOW_MS = 48 * 60 * 60 * 1000;
// Every rider's tracker polls this, so build it at most once per interval.
const CACHE_MS = 10 * 1000;

const time = (point) => new Date(point.recordedAt).getTime();

// `points` are one rider's locations, oldest first. Returns where they are now
// and how far they've gone since their current (or most recent) ride began.
export function currentRide(points) {
  if (points.length === 0) return null;
  let startIdx = points.length - 1;
  while (startIdx > 0 && time(points[startIdx]) - time(points[startIdx - 1]) <= NEW_RIDE_GAP_MS) {
    startIdx -= 1;
  }

  let km = 0;
  for (let i = startIdx + 1; i < points.length; i++) {
    km += haversineKm([points[i - 1].lat, points[i - 1].lng], [points[i].lat, points[i].lng]);
  }
  const last = points[points.length - 1];
  const seconds = Math.max(0, (time(last) - time(points[startIdx])) / 1000);
  return {
    lat: last.lat,
    lng: last.lng,
    recordedAt: last.recordedAt,
    rideStartedAt: points[startIdx].recordedAt,
    rideKm: km,
    rideSeconds: Math.round(seconds),
    rideAvgKmh: seconds > 0 ? km / (seconds / 3600) : 0,
  };
}

async function buildSnapshot() {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  const [riders, locations, rides] = await Promise.all([
    readTable("riders"),
    readPages((from, to) =>
      supabase.from("locations").select("id, riderId, lat, lng, recordedAt")
        .gte("recordedAt", cutoff).order("id").range(from, to)
    ),
    readPages((from, to) =>
      supabase.from("rides").select("id, riderId, endedAt")
        .gte("endedAt", cutoff).order("id").range(from, to)
    ),
  ]);

  const lastRideEnd = new Map(); // riderId -> when their latest saved ride ended
  for (const { riderId, endedAt } of rides) {
    const end = new Date(endedAt).getTime();
    if (end > (lastRideEnd.get(riderId) ?? 0)) lastRideEnd.set(riderId, end);
  }

  const byRider = new Map();
  for (const location of locations) {
    if (!byRider.has(location.riderId)) byRider.set(location.riderId, []);
    byRider.get(location.riderId).push(location);
  }

  const now = Date.now();
  return riders
    .filter((rider) => rider.status === "approved")
    .map((rider) => {
      const points = (byRider.get(rider.id) || []).sort((a, b) => time(a) - time(b));
      const ride = currentRide(points);
      return {
        rider,
        ...(ride || { lat: null, lng: null, recordedAt: null, rideStartedAt: null, rideKm: 0, rideSeconds: 0, rideAvgKmh: 0 }),
        onRoad:
          !!ride &&
          now - time(ride) <= ON_ROAD_MS &&
          time(ride) > (lastRideEnd.get(rider.id) ?? 0) + CLOCK_SLACK_MS,
      };
    })
    .sort(compareRows);
}

// Riders out on the road first, furthest ride first; then everyone else by
// when they were last seen; riders with no location at all go last.
function compareRows(a, b) {
  if (a.onRoad !== b.onRoad) return a.onRoad ? -1 : 1;
  if (a.onRoad) return b.rideKm - a.rideKm;
  if (!a.recordedAt !== !b.recordedAt) return a.recordedAt ? -1 : 1;
  if (a.recordedAt) return new Date(b.recordedAt) - new Date(a.recordedAt);
  return (a.rider.bibNumber ?? 0) - (b.rider.bibNumber ?? 0);
}

// Riders without location pings in the last 48 hours still have a last known
// spot: where their latest saved ride ended. Looked up per rider and kept for
// a few minutes, since it only changes when they save a new ride.
const LAST_RIDE_CACHE_MS = 5 * 60 * 1000;
const lastRideSpots = new Map(); // riderId -> { at, spot }

async function lastRideSpot(riderId) {
  const hit = lastRideSpots.get(riderId);
  if (hit && Date.now() - hit.at < LAST_RIDE_CACHE_MS) return hit.spot;
  let spot = null;
  const { data, error } = await supabase.from("rides").select("path, endedAt")
    .eq("riderId", riderId).order("endedAt", { ascending: false }).limit(1);
  if (!error && data?.[0]) {
    try {
      const path = JSON.parse(data[0].path);
      const last = path[path.length - 1];
      if (Array.isArray(last) && Number.isFinite(last[0]) && Number.isFinite(last[1])) {
        spot = { lat: last[0], lng: last[1], recordedAt: data[0].endedAt };
      }
    } catch {
      // unreadable path: no last spot
    }
  }
  lastRideSpots.set(riderId, { at: Date.now(), spot });
  return spot;
}

async function addLastRideSpots(rows) {
  const missing = rows.filter((row) => row.lat == null);
  for (let i = 0; i < missing.length; i += 10) {
    const batch = missing.slice(i, i + 10);
    const spots = await Promise.all(batch.map((row) => lastRideSpot(row.rider.id)));
    batch.forEach((row, j) => {
      if (spots[j]) Object.assign(row, spots[j], { fromLastRide: true });
    });
  }
  return rows.sort(compareRows);
}

let cache = { at: 0, promise: null };

export function liveSnapshot() {
  if (!cache.promise || Date.now() - cache.at > CACHE_MS) {
    const promise = buildSnapshot().then(addLastRideSpots);
    cache = { at: Date.now(), promise };
    promise.catch(() => {
      if (cache.promise === promise) cache = { at: 0, promise: null };
    });
  }
  return cache.promise;
}

// The fields every viewer may see. Callers add contact details for admins.
export function publicLiveRow(row) {
  return {
    riderId: row.rider.id,
    name: row.rider.name,
    bibNumber: row.rider.bibNumber,
    city: row.rider.city,
    lat: row.lat,
    lng: row.lng,
    recordedAt: row.recordedAt,
    onRoad: row.onRoad,
    fromLastRide: !!row.fromLastRide,
    rideStartedAt: row.rideStartedAt,
    rideKm: row.rideKm,
    rideSeconds: row.rideSeconds,
    rideAvgKmh: row.rideAvgKmh,
  };
}
