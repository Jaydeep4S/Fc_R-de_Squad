import express from "express";
import crypto from "node:crypto";
import { getRow, insertRow } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { detectSuspiciousSpeed } from "../lib/cheatDetection.js";
import { getSettings } from "../lib/settings.js";
import { measureRide } from "../lib/gapFill.js";
import { logAudit, riderActor } from "../lib/audit.js";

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

router.get("/:rideId", asyncHandler(async (req, res) => {
  const row = await getRow("rides", "id", req.params.rideId);
  if (!row) return res.status(404).json({ error: "Not found." });
  const { flagged: _flagged, flagReason: _flagReason, ...rest } = row;
  res.json({ ...rest, path: JSON.parse(row.path) });
}));

export default router;
