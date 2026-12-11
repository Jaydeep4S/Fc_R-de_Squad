import express from "express";
import crypto from "node:crypto";
import { getRow, insertRow, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { detectSuspiciousSpeed } from "../lib/cheatDetection.js";
import { getSettings } from "../lib/settings.js";
import { measureRide } from "../lib/gapFill.js";
import { logAudit, riderActor } from "../lib/audit.js";
import { isMissingTable } from "../lib/adminRoles.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { REACTION_KINDS, REACTIONS_TABLE_MISSING, namedReactionsFor } from "../lib/reactions.js";

const router = express.Router();

function isFiniteNumber(n) {
  return typeof n === "number" && Number.isFinite(n);
}

function isValidPath(path) {
  return (
    Array.isArray(path) &&
    path.length >= 2 &&
    path.length <= 20000 &&
    path.every(
      (p) =>
        Array.isArray(p) &&
        // [lat, lng, ms], or a point after a pause: [lat, lng, ms, pausedAtMs, resumedAtMs]
        (p.length === 3 || (p.length === 5 && isFiniteNumber(p[3]) && isFiniteNumber(p[4]))) &&
        isFiniteNumber(p[0]) &&
        isFiniteNumber(p[1]) &&
        isFiniteNumber(p[2]) &&
        p[0] >= -90 &&
        p[0] <= 90 &&
        p[1] >= -180 &&
        p[1] <= 180
    )
  );
}

router.post("/", asyncHandler(async (req, res) => {
  const { riderId, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt, path } = req.body || {};
  const rider = await getRow("riders", "id", riderId);
  if (!rider) return res.status(404).json({ error: "Rider not found." });

  const errors = [];
  // Every ride is kept, however short (even a few metres, or 0 km).
  if (!isFiniteNumber(distanceKm) || distanceKm < 0 || distanceKm > 1000) {
    errors.push("Distance must be a sane number of kilometres.");
  }
  if (!Number.isInteger(durationSeconds) || durationSeconds <= 0 || durationSeconds > 86400) {
    errors.push("Duration must be a sane number of seconds.");
  }
  if (!isFiniteNumber(avgSpeedKmh) || avgSpeedKmh < 0 || avgSpeedKmh > 220) {
    errors.push("Average speed is not valid.");
  }
  if (Number.isNaN(new Date(startedAt).getTime()) || Number.isNaN(new Date(endedAt).getTime())) {
    errors.push("Start/end time is not valid.");
  }
  if (!isValidPath(path)) {
    errors.push("Route path must have at least 2 valid, timestamped GPS points.");
  }
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });

  // On a weak signal the phone may not hear back about a ride that did get
  // saved, and send it again: that's the same ride, not another one.
  const [saved] = await run(
    supabase.from("rides").select("*").eq("riderId", riderId).eq("startedAt", startedAt).eq("endedAt", endedAt).limit(1)
  );
  if (saved) {
    return res.json({
      id: saved.id,
      distanceKm: saved.distanceKm,
      durationSeconds: saved.durationSeconds,
      avgSpeedKmh: saved.avgSpeedKmh,
      path: JSON.parse(saved.path),
    });
  }

  // Distance and time come from the path itself, with any GPS gaps (screen
  // off) filled in along the road, rather than the phone's straight-line sums.
  const measured = await measureRide(path, startedAt, endedAt);
  const { flagSpeedKmh } = await getSettings();
  const { flagged, reason } = detectSuspiciousSpeed(measured.path, flagSpeedKmh, measured.avgSpeedKmh);
  const id = crypto.randomUUID();
  await insertRow("rides", {
    id,
    riderId,
    distanceKm: measured.distanceKm,
    durationSeconds: measured.durationSeconds,
    avgSpeedKmh: measured.avgSpeedKmh,
    startedAt,
    endedAt,
    path: JSON.stringify(measured.path),
    createdAt: new Date().toISOString(),
    flagged,
    flagReason: reason,
  });

  void logAudit({
    riderId,
    ...riderActor(rider),
    action: flagged ? "ride_flagged" : "ride_saved",
    details:
      `${measured.distanceKm.toFixed(2)} km at ${measured.avgSpeedKmh.toFixed(1)} km/h` +
      (measured.filledGaps ? ` (${measured.filledGaps} GPS gap${measured.filledGaps > 1 ? "s" : ""} filled along the road)` : "") +
      (flagged ? ` — ${reason}` : ""),
  });
  res.status(201).json({
    id,
    distanceKm: measured.distanceKm,
    durationSeconds: measured.durationSeconds,
    avgSpeedKmh: measured.avgSpeedKmh,
    path: measured.path,
    filledGaps: measured.filledGaps,
  });
}));

// The squad's latest rides, for kudos and likes. Leaves out the route, which
// would show where a rider starts from.
const FEED_LENGTH = 40;
router.get("/feed", asyncHandler(async (_req, res) => {
  const [riders, rides] = await Promise.all([
    run(supabase.from("riders").select("id, name, bibNumber").eq("status", "approved").limit(1000)),
    run(
      supabase.from("rides").select("id, riderId, distanceKm, durationSeconds, avgSpeedKmh, startedAt, flagged")
        .order("startedAt", { ascending: false }).limit(FEED_LENGTH * 2)
    ),
  ]);
  const riderById = new Map(riders.map((r) => [r.id, r]));
  const shown = rides.filter((r) => riderById.has(r.riderId)).slice(0, FEED_LENGTH);
  const reactions = await namedReactionsFor(shown.map((r) => r.id));
  res.json(shown.map((r) => ({
    ...r,
    flagged: !!r.flagged,
    name: riderById.get(r.riderId).name,
    bibNumber: riderById.get(r.riderId).bibNumber,
    reactions: reactions.get(r.id) || [],
  })));
}));

// Give (on: true) or take back (on: false) a kudos or like.
const reactLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 200 });
router.post("/:rideId/react", reactLimiter, asyncHandler(async (req, res) => {
  const { riderId, kind, on } = req.body || {};
  if (!REACTION_KINDS.includes(kind)) return res.status(400).json({ error: "Unknown reaction." });
  const [rider, ride] = await Promise.all([
    getRow("riders", "id", riderId),
    run(supabase.from("rides").select("id, riderId").eq("id", req.params.rideId).maybeSingle()),
  ]);
  if (!rider || rider.status !== "approved") {
    return res.status(403).json({ error: "Only approved riders can give kudos and likes." });
  }
  if (!ride) return res.status(404).json({ error: "Ride not found." });
  if (ride.riderId === rider.id) return res.status(400).json({ error: "You can't give kudos to your own ride." });

  const key = { rideId: ride.id, riderId: rider.id, kind };
  const { error } = on
    ? await supabase.from("ride_reactions").upsert(
        { ...key, createdAt: new Date().toISOString() },
        { onConflict: "rideId,riderId,kind" }
      )
    : await supabase.from("ride_reactions").delete().match(key);
  if (error) {
    if (isMissingTable(error)) return res.status(503).json({ error: REACTIONS_TABLE_MISSING });
    throw error;
  }
  const reactions = await namedReactionsFor([ride.id]);
  res.json({ reactions: reactions.get(ride.id) || [] });
}));

router.get("/:rideId", asyncHandler(async (req, res) => {
  const row = await getRow("rides", "id", req.params.rideId);
  if (!row) return res.status(404).json({ error: "Not found." });
  const { flagged: _flagged, flagReason: _flagReason, ...rest } = row;
  res.json({ ...rest, path: JSON.parse(row.path) });
}));

export default router;
