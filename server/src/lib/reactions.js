import { run, supabase } from "../db.js";
import { isMissingTable } from "./adminRoles.js";

// Kudos and likes riders give each other's rides.
export const REACTION_KINDS = ["kudos", "like"];
export const REACTIONS_TABLE_MISSING =
  "Kudos aren't set up yet: an admin needs to run server/supabase/schema.sql in the Supabase SQL Editor.";

// Every reaction to the given rides: a Map of rideId -> [{ kind, riderId }].
// Before the table exists nobody has any.
export async function reactionsFor(rideIds) {
  const byRide = new Map();
  for (let i = 0; i < rideIds.length; i += 100) {
    let rows;
    try {
      rows = await run(
        supabase.from("ride_reactions").select("rideId, riderId, kind").in("rideId", rideIds.slice(i, i + 100))
      );
    } catch (error) {
      if (isMissingTable(error)) return byRide;
      throw error;
    }
    for (const { rideId, riderId, kind } of rows) {
      if (!byRide.has(rideId)) byRide.set(rideId, []);
      byRide.get(rideId).push({ kind, riderId });
    }
  }
  return byRide;
}

// Adds each reaction's rider name.
export async function namedReactionsFor(rideIds) {
  const byRide = await reactionsFor(rideIds);
  const ids = [...new Set([...byRide.values()].flat().map((r) => r.riderId))];
  if (ids.length === 0) return byRide;
  const riders = await run(supabase.from("riders").select("id, name").in("id", ids));
  const names = new Map(riders.map((r) => [r.id, r.name]));
  for (const [rideId, list] of byRide) {
    byRide.set(rideId, list.map((r) => ({ ...r, name: names.get(r.riderId) ?? "A rider" })));
  }
  return byRide;
}
