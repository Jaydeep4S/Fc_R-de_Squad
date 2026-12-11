import { readPages, supabase } from "../db.js";

// A ride must be at least this long to count for "fastest ride", so a short
// downhill sprint can't take the record.
export const FASTEST_MIN_KM = 5;

function summarize(rides, riderById) {
  const byRider = new Map();
  for (const ride of rides) {
    const rider = riderById.get(ride.riderId);
    if (!rider) continue;
    let row = byRider.get(rider.id);
    if (!row) {
      row = { riderId: rider.id, name: rider.name, bibNumber: rider.bibNumber, city: rider.city, km: 0, seconds: 0, rides: 0, longestKm: 0 };
      byRider.set(rider.id, row);
    }
    row.km += ride.distanceKm;
    row.seconds += ride.durationSeconds;
    row.rides += 1;
    row.longestKm = Math.max(row.longestKm, ride.distanceKm);
  }

  const ranking = [...byRider.values()]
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
      mostRides: asRecord(mostRides, mostRides?.rides),
    },
    totals: {
      km: ranking.reduce((sum, r) => sum + r.km, 0),
      rides: counted.length,
      riders: ranking.length,
    },
  };
}

// Best performers for a range [from, to) (returned as `day`, which the bar
// uses for "today") and overall: every ride before `to`.
// Only approved riders count. Flagged rides don't, but `day.flagged` lists
// them, so nobody wonders where a ride went.
export async function performanceFor(fromIso, toIso) {
  const [riders, allRides] = await Promise.all([
    readPages((from, to) =>
      supabase.from("riders").select("id, name, bibNumber, city").eq("status", "approved").order("id").range(from, to)
    ),
    readPages((from, to) =>
      supabase.from("rides").select("id, riderId, distanceKm, durationSeconds, avgSpeedKmh, startedAt, flagged")
        .lt("startedAt", toIso).order("id").range(from, to)
    ),
  ]);
  const riderById = new Map(riders.map((rider) => [rider.id, rider]));
  const rides = allRides.filter((ride) => !ride.flagged);
  const flagged = allRides.filter((ride) => ride.flagged && ride.startedAt >= fromIso);
  return {
    day: {
      ...summarize(rides.filter((ride) => ride.startedAt >= fromIso), riderById),
      flagged: summarize(flagged, riderById).ranking,
    },
    overall: summarize(rides, riderById),
    fastestMinKm: FASTEST_MIN_KM,
  };
}
