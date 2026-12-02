import express from "express";
import crypto from "node:crypto";
import { getRow, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";

const router = express.Router();
const RETENTION_MS = 48 * 60 * 60 * 1000;
const MAX_POINTS_PER_REQUEST = 500;

function isFiniteNumber(n) {
  return typeof n === "number" && Number.isFinite(n);
}

function isValidPoint(p) {
  return (
    p &&
    isFiniteNumber(p.lat) &&
    isFiniteNumber(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180 &&
    !Number.isNaN(new Date(p.recordedAt).getTime())
  );
}

router.post("/", asyncHandler(async (req, res) => {
  const { riderId, points } = req.body || {};
  const rider = await getRow("riders", "id", riderId);
  if (!rider) return res.status(404).json({ error: "Rider not found." });

  if (!Array.isArray(points) || points.length === 0) {
    return res.status(400).json({ error: "At least one location point is required." });
  }
  if (points.length > MAX_POINTS_PER_REQUEST) {
    return res.status(400).json({ error: `No more than ${MAX_POINTS_PER_REQUEST} points per request.` });
  }
  if (!points.every(isValidPoint)) {
    return res.status(400).json({ error: "One or more location points are invalid." });
  }

  const now = Date.now();
  const receivedAt = new Date(now).toISOString();
  const rows = points.map((point) => ({
    id: crypto.randomUUID(),
    riderId,
    lat: point.lat,
    lng: point.lng,
    recordedAt: point.recordedAt,
    receivedAt,
  }));
  await run(supabase.rpc("save_location_points", {
    p_points: rows,
    p_cutoff: new Date(now - RETENTION_MS).toISOString(),
  }));

  res.status(201).json({ ok: true, count: points.length });
}));

export default router;
