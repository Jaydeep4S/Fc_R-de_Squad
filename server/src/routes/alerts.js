import express from "express";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getRow, insertRow, readTable, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { logAudit, riderActor } from "../lib/audit.js";

const router = express.Router();
const raiseLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 5 });

function adminFrom(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    return jwt.verify(header.slice(7), process.env.JWT_SECRET);
  } catch {
    return null;
  }
}

router.post("/", raiseLimiter, asyncHandler(async (req, res) => {
  const { riderId, lat, lng, message } = req.body || {};
  const rider = await getRow("riders", "id", riderId);
  if (!rider) return res.status(404).json({ error: "Rider not found." });

  const existing = await run(
    supabase.from("alerts").select("id").eq("riderId", riderId).is("resolvedAt", null).maybeSingle()
  );
  if (existing) return res.status(200).json({ id: existing.id, existing: true });

  const hasLocation =
    typeof lat === "number" && typeof lng === "number" &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const id = crypto.randomUUID();
  const row = {
    id,
    riderId,
    lat: hasLocation ? lat : null,
    lng: hasLocation ? lng : null,
    message: typeof message === "string" && message.trim() ? message.trim().slice(0, 200) : null,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    resolvedBy: null,
  };

  try {
    await insertRow("alerts", row);
  } catch (error) {
    if (error.code !== "23505") throw error;
    const active = await run(
      supabase.from("alerts").select("id").eq("riderId", riderId).is("resolvedAt", null).maybeSingle()
    );
    if (!active) throw error;
    return res.status(200).json({ id: active.id, existing: true });
  }

  void logAudit({
    riderId,
    ...riderActor(rider),
    action: "help_requested",
    details: hasLocation ? `SOS raised at ${lat.toFixed(5)}, ${lng.toFixed(5)}` : "SOS raised (no location)",
  });
  res.status(201).json({ id });
}));

router.get("/active", asyncHandler(async (_req, res) => {
  const [riderRows, alerts] = await Promise.all([readTable("riders"), readTable("alerts")]);
  const riders = new Map(riderRows.map((rider) => [rider.id, rider]));
  const rows = alerts
    .filter((alert) => !alert.resolvedAt)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((alert) => {
      const rider = riders.get(alert.riderId);
      return {
        id: alert.id,
        riderId: alert.riderId,
        riderName: rider?.name ?? "Unknown rider",
        bibNumber: rider?.bibNumber ?? null,
        lat: alert.lat,
        lng: alert.lng,
        message: alert.message,
        createdAt: alert.createdAt,
      };
    });
  res.json(rows);
}));

router.post("/:id/resolve", asyncHandler(async (req, res) => {
  const { riderId } = req.body || {};
  const admin = adminFrom(req);

  const alert = await getRow("alerts", "id", req.params.id);
  if (!alert) return res.status(404).json({ error: "Alert not found." });
  if (alert.resolvedAt) return res.json({ ok: true });
  if (!admin && alert.riderId !== riderId) {
    return res.status(403).json({ error: "Only the rider or an admin can resolve this." });
  }

  const { data: updated, error } = await supabase.from("alerts").update({
    resolvedAt: new Date().toISOString(),
    resolvedBy: admin ? "admin" : "rider",
  }).eq("id", alert.id).is("resolvedAt", null).select().maybeSingle();
  if (error) throw error;

  if (updated) {
    const rider = await getRow("riders", "id", alert.riderId);
    const actor = admin
      ? { actorType: "admin", actorId: admin.username, actorName: admin.username }
      : rider
        ? riderActor(rider)
        : { actorType: "rider", actorId: alert.riderId };
    void logAudit({
      riderId: alert.riderId,
      ...actor,
      action: "help_resolved",
      details: admin ? "Marked resolved by admin" : "Rider marked themselves safe",
    });
  }
  res.json({ ok: true });
}));

export default router;
