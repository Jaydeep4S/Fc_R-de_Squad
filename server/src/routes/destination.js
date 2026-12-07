import express from "express";
import crypto from "node:crypto";
import { insertRow, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { logAudit, adminActor } from "../lib/audit.js";

// The ride's destination: one active pin the admin sets and every rider sees.
// Each change is a new row, so earlier destinations stay on record.
const router = express.Router();

const MISSING_TABLE = "The destinations table doesn't exist yet. Run server/supabase/schema.sql in the Supabase SQL Editor.";

function isMissingTable(error) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

async function currentDestination() {
  return run(
    supabase.from("destinations").select("id, name, note, lat, lng, setBy, createdAt")
      .is("clearedAt", null).order("createdAt", { ascending: false }).limit(1).maybeSingle()
  );
}

async function clearActive(by) {
  await run(
    supabase.from("destinations").update({ clearedAt: new Date().toISOString(), clearedBy: by }).is("clearedAt", null)
  );
}

router.get("/", asyncHandler(async (_req, res) => {
  try {
    res.json({ destination: await currentDestination() });
  } catch (error) {
    // Before the table exists, riders simply see no destination.
    if (isMissingTable(error)) return res.json({ destination: null });
    throw error;
  }
}));

router.put("/", requireAdmin, asyncHandler(async (req, res) => {
  const { name, note, lat, lng } = req.body || {};
  const title = typeof name === "string" ? name.trim() : "";
  const extra = typeof note === "string" ? note.trim() : "";
  if (!title) return res.status(400).json({ error: "Give the destination a name." });
  if (title.length > 80) return res.status(400).json({ error: "Keep the name under 80 characters." });
  if (extra.length > 300) return res.status(400).json({ error: "Keep the note under 300 characters." });
  if (
    typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) ||
    Math.abs(lat) > 90 || Math.abs(lng) > 180
  ) {
    return res.status(400).json({ error: "Drop a pin on the map first." });
  }

  const actor = adminActor(req);
  const row = {
    id: crypto.randomUUID(),
    name: title,
    note: extra || null,
    lat,
    lng,
    setBy: actor.actorName,
    createdAt: new Date().toISOString(),
    clearedAt: null,
    clearedBy: null,
  };
  try {
    await clearActive(actor.actorName);
    await insertRow("destinations", row);
  } catch (error) {
    if (isMissingTable(error)) return res.status(503).json({ error: MISSING_TABLE });
    throw error;
  }

  void logAudit({
    ...actor,
    action: "destination_set",
    details: `Destination set to ${title} (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
  });
  const { clearedAt: _c, clearedBy: _b, ...destination } = row;
  res.json({ destination });
}));

router.delete("/", requireAdmin, asyncHandler(async (req, res) => {
  const actor = adminActor(req);
  try {
    await clearActive(actor.actorName);
  } catch (error) {
    if (isMissingTable(error)) return res.status(503).json({ error: MISSING_TABLE });
    throw error;
  }
  void logAudit({ ...actor, action: "destination_cleared", details: "Destination removed" });
  res.json({ ok: true });
}));

export default router;
