import express from "express";
import crypto from "node:crypto";
import { getRow, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { isMissingTable } from "../lib/adminRoles.js";
import { adminActor, logAudit } from "../lib/audit.js";
import { liveSnapshot } from "../lib/liveSquad.js";

// Viewers: people (family, friends, helpers) who may only watch where riders
// are. Each has a secret link an admin made; removing the viewer ends it.
const TABLE_MISSING =
  "Viewers aren't set up yet: run server/supabase/schema.sql in the Supabase SQL Editor, then try again.";

async function orMissing(res, work) {
  try {
    return await work();
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    res.status(503).json({ error: TABLE_MISSING });
    return undefined;
  }
}

// Mounted at /api/admin/viewers.
export const adminViewersRouter = express.Router();

adminViewersRouter.get("/", requireAdmin, asyncHandler(async (_req, res) => {
  const viewers = await orMissing(res, () =>
    run(supabase.from("viewers").select("*").order("createdAt", { ascending: false }))
  );
  if (!viewers) return;
  const ids = [...new Set(viewers.map((v) => v.riderId).filter(Boolean))];
  const riders = ids.length ? await run(supabase.from("riders").select("id, name").in("id", ids)) : [];
  const names = new Map(riders.map((r) => [r.id, r.name]));
  res.json(viewers.map((v) => ({ ...v, riderName: v.riderId ? names.get(v.riderId) ?? null : null })));
}));

adminViewersRouter.post("/", requireAdmin, asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 60) return res.status(400).json({ error: "Give the viewer a name (up to 60 letters)." });
  const riderId = req.body?.riderId || null;
  let rider = null;
  if (riderId) {
    rider = await getRow("riders", "id", riderId);
    if (!rider || rider.status !== "approved") return res.status(400).json({ error: "Pick an approved rider." });
  }
  const row = {
    id: crypto.randomUUID(),
    code: crypto.randomBytes(16).toString("base64url"),
    name,
    riderId,
    createdBy: req.admin.name,
    createdAt: new Date().toISOString(),
  };
  const saved = await orMissing(res, () => run(supabase.from("viewers").insert(row).select().single()));
  if (!saved) return;
  void logAudit({
    riderId,
    ...adminActor(req),
    action: "viewer_added",
    details: `${name} can watch ${rider ? rider.name : "all riders"} on the map`,
  });
  res.status(201).json({ ...row, riderName: rider?.name ?? null });
}));

adminViewersRouter.delete("/:id", requireAdmin, asyncHandler(async (req, res) => {
  const removed = await orMissing(res, () =>
    run(supabase.from("viewers").delete().eq("id", req.params.id).select())
  );
  if (!removed) return;
  if (removed[0]) {
    void logAudit({
      riderId: removed[0].riderId,
      ...adminActor(req),
      action: "viewer_removed",
      details: `${removed[0].name} can't watch the map any more`,
    });
  }
  res.json({ ok: true });
}));

// Mounted at /api/watch: what a viewer's link shows. Only riders who are out
// on a ride are placed on the map, so the link never gives away where someone
// parked their bike at home.
export const watchRouter = express.Router();
const watchLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 300 });

watchRouter.get("/:code", watchLimiter, asyncHandler(async (req, res) => {
  const viewer = await orMissing(res, () => getRow("viewers", "code", req.params.code).then((v) => v ?? false));
  if (viewer === undefined) return;
  if (!viewer) return res.status(404).json({ error: "This link doesn't work any more. Ask the organisers for a new one." });

  const rows = (await liveSnapshot()).filter((row) => !viewer.riderId || row.rider.id === viewer.riderId);
  res.set("Cache-Control", "no-store");
  res.json({
    viewer: viewer.name,
    onlyRider: viewer.riderId ? rows[0]?.rider.name ?? null : null,
    riders: rows
      .filter((row) => row.onRoad && row.lat != null)
      .map((row) => ({
        riderId: row.rider.id,
        name: row.rider.name,
        bibNumber: row.rider.bibNumber,
        lat: row.lat,
        lng: row.lng,
        recordedAt: row.recordedAt,
        onRoad: true,
      })),
  });
}));
