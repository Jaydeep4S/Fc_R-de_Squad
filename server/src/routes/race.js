import express from "express";
import crypto from "node:crypto";
import { deleteRow, getRow, insertRow, updateRow } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { logAudit, adminActor } from "../lib/audit.js";
import { MISSING_TABLE, clearRaceCache, isMissingTable, listSessions, sessionState, withState } from "../lib/race.js";

// Race sessions for the cyclothon. Everyone can see them; only admins start,
// end, schedule, change or delete them.
const router = express.Router();

// Turns the table-missing error into a clear message for the admin.
function guarded(handler) {
  return asyncHandler(async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (isMissingTable(error)) return res.status(503).json({ error: MISSING_TABLE });
      throw error;
    }
  });
}

function parseTime(raw, label) {
  if (raw == null || raw === "") return { value: null };
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return { error: `Pick a valid ${label} time.` };
  return { value: date.toISOString() };
}

function parseName(raw) {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length > 40) return { error: "Keep the name under 40 characters." };
  return { value: name };
}


// Two sessions may not overlap, or a ride would count twice in the total.
function overlapping(sessions, startsAt, endsAt, exceptId = null) {
  const from = new Date(startsAt).getTime();
  const to = endsAt ? new Date(endsAt).getTime() : Infinity;
  return sessions.find((s) => {
    if (s.id === exceptId) return false;
    const sFrom = new Date(s.startsAt).getTime();
    const sTo = s.endsAt ? new Date(s.endsAt).getTime() : Infinity;
    return sFrom < to && from < sTo;
  });
}

const describe = (s) =>
  `${s.name}: ${s.startsAt}${s.endsAt ? ` to ${s.endsAt}` : " (no end set)"}`;

router.get("/", asyncHandler(async (_req, res) => {
  const sessions = (await listSessions()).map((s) => withState(s));
  res.json({ sessions, live: sessions.find((s) => s.state === "live") || null });
}));

// Start a race now, or schedule one: { name?, startsAt?, endsAt? }.
router.post("/", requireAdmin, guarded(async (req, res) => {
  const sessions = await listSessions();
  const name = parseName(req.body?.name);
  const startsAt = parseTime(req.body?.startsAt, "start");
  const endsAt = parseTime(req.body?.endsAt, "end");
  const error = name.error || startsAt.error || endsAt.error;
  if (error) return res.status(400).json({ error });
  const row = {
    id: crypto.randomUUID(),
    name: name.value || `Day ${sessions.length + 1}`,
    startsAt: startsAt.value || new Date().toISOString(),
    endsAt: endsAt.value,
    createdBy: adminActor(req).actorName,
    createdAt: new Date().toISOString(),
  };
  if (row.endsAt && row.endsAt <= row.startsAt) return res.status(400).json({ error: "The end must be after the start." });
  const clash = overlapping(sessions, row.startsAt, row.endsAt);
  if (clash) {
    return res.status(409).json({
      error: sessionState(clash) === "live"
        ? `${clash.name} is still running. End it before starting another.`
        : `That overlaps ${clash.name}. Pick other times.`,
    });
  }
  await insertRow("race_sessions", row);
  clearRaceCache();
  void logAudit({ ...adminActor(req), action: "race_created", details: describe(row) });
  res.json({ session: withState(row) });
}));

// End the race now.
router.post("/:id/end", requireAdmin, guarded(async (req, res) => {
  const session = await getRow("race_sessions", "id", req.params.id);
  if (!session) return res.status(404).json({ error: "That race isn't there any more." });
  if (sessionState(session) !== "live") return res.status(400).json({ error: "That race isn't running." });
  const updated = await updateRow("race_sessions", session.id, { endsAt: new Date().toISOString() });
  clearRaceCache();
  void logAudit({ ...adminActor(req), action: "race_ended", details: describe(updated) });
  res.json({ session: withState(updated) });
}));

// Change a session's name or times: { name?, startsAt?, endsAt? } (endsAt
// null or "" means no end set).
router.put("/:id", requireAdmin, guarded(async (req, res) => {
  const session = await getRow("race_sessions", "id", req.params.id);
  if (!session) return res.status(404).json({ error: "That race isn't there any more." });
  const body = req.body || {};
  const name = parseName(body.name ?? session.name);
  const startsAt = parseTime(body.startsAt ?? session.startsAt, "start");
  const endsAt = "endsAt" in body ? parseTime(body.endsAt, "end") : { value: session.endsAt };
  const error = name.error || startsAt.error || endsAt.error;
  if (error) return res.status(400).json({ error });
  if (!startsAt.value) return res.status(400).json({ error: "Pick a start time." });
  if (endsAt.value && endsAt.value <= startsAt.value) return res.status(400).json({ error: "The end must be after the start." });
  const sessions = await listSessions();
  const clash = overlapping(sessions, startsAt.value, endsAt.value, session.id);
  if (clash) return res.status(409).json({ error: `That overlaps ${clash.name}. Pick other times.` });
  const changes = { name: name.value || session.name, startsAt: startsAt.value, endsAt: endsAt.value };
  const updated = await updateRow("race_sessions", session.id, changes);
  clearRaceCache();
  void logAudit({ ...adminActor(req), action: "race_changed", details: describe(updated) });
  res.json({ session: withState(updated) });
}));

router.delete("/:id", requireAdmin, guarded(async (req, res) => {
  const session = await getRow("race_sessions", "id", req.params.id);
  if (!session) return res.json({ ok: true });
  await deleteRow("race_sessions", session.id);
  clearRaceCache();
  void logAudit({ ...adminActor(req), action: "race_deleted", details: describe(session) });
  res.json({ ok: true });
}));

export default router;
