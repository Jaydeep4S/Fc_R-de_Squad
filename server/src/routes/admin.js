import express from "express";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getRow, insertRow, nextBibNumber, readPages, readTable, run, supabase, updateRow } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  ROLES_TABLE_MISSING, adminRiderIds, birthDateKey, getAdminRole, isMissingTable, normalizeMobile, writeRoles,
} from "../lib/adminRoles.js";
import { photosDir, photoUpload, riderWithMobile, validateRiderInput } from "../lib/riderShared.js";
import { logAudit, adminActor, riderLabel } from "../lib/audit.js";
import { CLEARED_BY } from "../lib/cheatDetection.js";
import { liveSnapshot, publicLiveRow } from "../lib/liveSquad.js";

const router = express.Router();
const REVIEW_STATUSES = ["approved", "rejected", "removed"];
const AUDIENCES = ["approved", "pending", "all", "selected"];
const SESSION_LENGTH = "12h";
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

// A rider admin logs in with their mobile number and the date of birth on
// their profile. Returns { rider, role }, or null.
async function riderAdminLogin(mobile, birthDate) {
  const riders = await run(
    supabase.from("riders").select("id, name, bibNumber, status, birthDate").eq("mobileNumber", mobile)
  );
  for (const rider of riders) {
    if (rider.status !== "approved" || birthDateKey(rider.birthDate) !== birthDate) continue;
    const role = await getAdminRole(rider.id);
    if (role) return { rider, role };
  }
  return null;
}

router.post("/login", loginLimiter, asyncHandler(async (req, res) => {
  const { username, password, mobileNumber, birthDate } = req.body || {};

  if (mobileNumber !== undefined) {
    const mobile = normalizeMobile(mobileNumber);
    const dob = birthDateKey(birthDate);
    const match = mobile && dob ? await riderAdminLogin(mobile, dob) : null;
    if (!match) {
      void logAudit({
        actorType: "admin",
        actorId: mobile,
        actorName: mobile,
        action: "admin_login_failed",
        details: `Failed rider-admin login from ${req.ip}`,
      });
      return res.status(401).json({ error: "No admin found with that mobile number and date of birth." });
    }
    const { rider, role } = match;
    const token = jwt.sign(
      { role: "rider", riderId: rider.id, username: mobile, grantedAt: role.grantedAt },
      process.env.JWT_SECRET,
      { expiresIn: SESSION_LENGTH }
    );
    const name = riderLabel(rider);
    void logAudit({ riderId: rider.id, actorType: "admin", actorId: rider.id, actorName: name, action: "admin_login", details: `Logged in from ${req.ip}` });
    return res.json({ token, admin: { role: "rider", riderId: rider.id, name } });
  }

  if (username !== process.env.ADMIN_USERNAME || password !== process.env.ADMIN_PASSWORD) {
    const tried = typeof username === "string" ? username.slice(0, 60) : null;
    void logAudit({
      actorType: "admin",
      actorId: tried,
      actorName: tried,
      action: "admin_login_failed",
      details: `Failed admin login from ${req.ip}`,
    });
    return res.status(401).json({ error: "Invalid username or password." });
  }

  const token = jwt.sign({ role: "owner", username }, process.env.JWT_SECRET, { expiresIn: SESSION_LENGTH });
  void logAudit({ actorType: "admin", actorId: username, actorName: username, action: "admin_login", details: `Logged in from ${req.ip}` });
  res.json({ token, admin: { role: "owner", riderId: null, name: username } });
}));

// Who is logged in: the main admin ("owner") or a rider admin ("rider").
router.get("/me", requireAdmin, (req, res) => {
  const { role, name, riderId } = req.admin;
  res.json({ role, name, riderId });
});

router.get("/stats", requireAdmin, asyncHandler(async (_req, res) => {
  const [riders, rides] = await Promise.all([readTable("riders"), readTable("rides")]);
  const stats = { pending: 0, approved: 0, rejected: 0, removed: 0 };
  for (const rider of riders) {
    if (stats[rider.status] !== undefined) stats[rider.status] += 1;
  }
  stats.total = stats.pending + stats.approved + stats.rejected + stats.removed;
  stats.flaggedRides = rides.filter((ride) => ride.flagged).length;
  res.json(stats);
}));

router.get("/riders", requireAdmin, asyncHandler(async (req, res) => {
  const status = req.query.status;
  const valid = ["pending", "approved", "rejected", "removed"];
  const rows = await readPages((from, to) => {
    let query = supabase.from("riders").select("*").order("createdAt", { ascending: false }).order("id");
    if (valid.includes(status)) query = query.eq("status", status);
    return query.range(from, to);
  });
  const admins = await adminRiderIds();
  res.json(rows.map(({ photoPath: _photo, ...rest }) => ({ ...rest, isAdmin: admins.has(rest.id) })));
}));

router.post("/riders", requireAdmin, photoUpload.single("profilePhoto"), asyncHandler(async (req, res) => {
  const photoFile = req.file;
  const errors = validateRiderInput(req.body);
  if (errors.length) {
    if (photoFile) fs.unlink(photoFile.path, () => {});
    return res.status(400).json({ error: errors.join(" ") });
  }
  const existing = await riderWithMobile(req.body.mobileNumber);
  if (existing) {
    if (photoFile) fs.unlink(photoFile.path, () => {});
    return res.status(409).json({
      error: `${existing.name}${existing.bibNumber ? ` #${existing.bibNumber}` : ""} is already registered with this mobile number.`,
      code: "mobile_taken",
      riderId: existing.id,
    });
  }

  const b = req.body;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const bibNumber = await nextBibNumber();
  await insertRow("riders", {
    id,
    name: b.name.trim(),
    mobileNumber: b.mobileNumber,
    emergencyMobileNumber: b.emergencyMobileNumber,
    address: b.address.trim(),
    city: b.city.trim(),
    bloodGroup: b.bloodGroup,
    tshirtSize: b.tshirtSize,
    birthDate: b.birthDate,
    photoPath: photoFile ? photoFile.filename : null,
    status: "approved",
    bibNumber,
    reviewNote: "Added by admin",
    createdAt: now,
    reviewedAt: now,
  });

  void logAudit({ riderId: id, ...adminActor(req), action: "added_by_admin", details: `Added ${b.name.trim()} as bib #${bibNumber}` });
  res.status(201).json({ id, bibNumber });
}));

router.get("/riders/:id", requireAdmin, asyncHandler(async (req, res) => {
  const row = await getRow("riders", "id", req.params.id);
  if (!row) return res.status(404).json({ error: "Not found." });
  const { photoPath: _photo, ...rest } = row;
  const role = await getAdminRole(row.id);
  res.json({ ...rest, isAdmin: !!role, adminSince: role?.grantedAt || null });
}));

// Mark an approved rider as an admin.
router.put("/riders/:id/admin", requireAdmin, asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });
  if (rider.status !== "approved") {
    return res.status(400).json({ error: "Approve this rider before making them an admin." });
  }

  const existing = await getAdminRole(rider.id);
  if (existing) return res.json({ ok: true, isAdmin: true, adminSince: existing.grantedAt });

  const row = { riderId: rider.id, grantedBy: req.admin.name, grantedAt: new Date().toISOString() };
  const { error } = await writeRoles(() => supabase.from("admin_roles").insert(row));
  if (error) {
    if (isMissingTable(error)) return res.status(503).json({ error: ROLES_TABLE_MISSING });
    throw error;
  }

  void logAudit({ riderId: rider.id, ...adminActor(req), action: "admin_granted", details: `Made ${riderLabel(rider)} an admin` });
  res.json({ ok: true, isAdmin: true, adminSince: row.grantedAt });
}));

async function revokeAdmin(req, rider, reason) {
  const { data, error } = await writeRoles(() => supabase.from("admin_roles").delete().eq("riderId", rider.id).select());
  if (error) {
    if (isMissingTable(error)) return false;
    throw error;
  }
  if (data.length === 0) return false;
  void logAudit({ riderId: rider.id, ...adminActor(req), action: "admin_revoked", details: `${riderLabel(rider)} is a rider again${reason}` });
  return true;
}

// Change an admin back to an ordinary rider. Their admin session ends at once.
router.delete("/riders/:id/admin", requireAdmin, asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });
  await revokeAdmin(req, rider, "");
  res.json({ ok: true, isAdmin: false });
}));

router.delete("/riders/:id", requireAdmin, asyncHandler(async (req, res) => {
  const row = await getRow("riders", "id", req.params.id);
  if (!row) return res.status(404).json({ error: "Not found." });

  const { error } = await supabase.from("riders").delete().eq("id", row.id);
  if (error) throw error;

  if (row.photoPath) fs.unlink(path.join(photosDir, row.photoPath), () => {});
  void logAudit({ riderId: row.id, ...adminActor(req), action: "deleted", details: `Permanently deleted ${riderLabel(row)}` });
  res.json({ ok: true });
}));

router.get("/riders/:id/photo", requireAdmin, asyncHandler(async (req, res) => {
  const row = await getRow("riders", "id", req.params.id);
  if (!row || !row.photoPath) return res.status(404).end();

  const filePath = path.join(photosDir, row.photoPath);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.sendFile(filePath);
}));

router.get("/riders/:id/rides", requireAdmin, asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });

  const rows = await readPages((from, to) =>
    supabase.from("rides").select("*").eq("riderId", req.params.id)
      .order("startedAt", { ascending: false }).order("id").range(from, to)
  );
  res.json(rows.map(({ id, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt, flagged, flagReason }) => ({
    id, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt, flagged: !!flagged, flagReason,
  })));
}));

router.patch("/riders/:id", requireAdmin, asyncHandler(async (req, res) => {
  const { status, reviewNote } = req.body || {};
  if (!REVIEW_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Status must be 'approved', 'rejected' or 'removed'." });
  }

  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });
  const previousStatus = rider.status;
  const updated = await updateRow("riders", rider.id, {
    status,
    reviewNote: reviewNote || rider.reviewNote || null,
    reviewedAt: new Date().toISOString(),
    ...(status === "approved" && !rider.bibNumber ? { bibNumber: await nextBibNumber() } : {}),
  });
  if (!updated) return res.status(404).json({ error: "Not found." });

  void logAudit({
    riderId: req.params.id,
    ...adminActor(req),
    action: status,
    details: `${riderLabel(updated)}: ${previousStatus} → ${status}${reviewNote ? ` (${reviewNote})` : ""}`,
  });
  // Only approved riders can be admins.
  if (status !== "approved") await revokeAdmin(req, updated, ` (${status})`);
  res.json({ ok: true });
}));

router.post("/riders/:id/call-log", requireAdmin, asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });

  const emergency = req.body?.which === "emergency";
  void logAudit({
    riderId: rider.id,
    ...adminActor(req),
    action: emergency ? "admin_call_emergency" : "admin_call",
    details: emergency ? `Called emergency contact of ${riderLabel(rider)}` : `Called ${riderLabel(rider)}`,
  });
  res.json({ ok: true });
}));

router.get("/alerts", requireAdmin, asyncHandler(async (req, res) => {
  const [riders, alerts] = await Promise.all([readTable("riders"), readTable("alerts")]);
  const riderById = new Map(riders.map((rider) => [rider.id, rider]));
  let rows = alerts;
  if (req.query.status === "active") rows = rows.filter((alert) => !alert.resolvedAt);
  if (req.query.status === "resolved") rows = rows.filter((alert) => alert.resolvedAt);

  rows.sort((a, b) => !!a.resolvedAt - !!b.resolvedAt || new Date(b.createdAt) - new Date(a.createdAt));
  res.json(rows.slice(0, 300).map((alert) => {
    const rider = riderById.get(alert.riderId);
    return {
      ...alert,
      riderName: rider?.name ?? "Deleted rider",
      bibNumber: rider?.bibNumber ?? null,
      mobileNumber: rider?.mobileNumber ?? null,
      emergencyMobileNumber: rider?.emergencyMobileNumber ?? null,
      bloodGroup: rider?.bloodGroup ?? null,
    };
  }));
}));

router.post("/messages", requireAdmin, asyncHandler(async (req, res) => {
  const { body, audience, riderIds } = req.body || {};
  const text = typeof body === "string" ? body.trim() : "";
  if (!text) return res.status(400).json({ error: "Message can't be empty." });
  if (text.length > 1000) return res.status(400).json({ error: "Keep messages under 1000 characters." });
  if (!AUDIENCES.includes(audience)) return res.status(400).json({ error: "Pick who to send this to." });

  const riders = await readTable("riders");
  let recipients;
  if (audience === "selected") {
    const wanted = new Set(Array.isArray(riderIds) ? riderIds : []);
    recipients = riders.filter((rider) => wanted.has(rider.id));
  } else if (audience === "all") {
    recipients = riders.filter((rider) => rider.status === "approved" || rider.status === "pending");
  } else {
    recipients = riders.filter((rider) => rider.status === audience);
  }
  if (recipients.length === 0) return res.status(400).json({ error: "No riders match that audience." });

  const id = crypto.randomUUID();
  const actor = adminActor(req);
  await insertRow("messages", {
    id,
    body: text,
    audience,
    recipientIds: recipients.map((rider) => rider.id),
    recipientCount: recipients.length,
    sentBy: actor.actorName,
    createdAt: new Date().toISOString(),
  });

  const to = recipients.length === 1 ? riderLabel(recipients[0]) : `${recipients.length} riders (${audience})`;
  void logAudit({
    riderId: recipients.length === 1 ? recipients[0].id : null,
    ...actor,
    action: "message_sent",
    details: `To ${to}: ${text.slice(0, 140)}`,
  });
  res.status(201).json({ id, recipientCount: recipients.length, numbers: recipients.map((rider) => rider.mobileNumber) });
}));

router.get("/messages", requireAdmin, asyncHandler(async (_req, res) => {
  const rows = await run(
    supabase.from("messages").select("id, body, audience, recipientCount, sentBy, createdAt")
      .order("createdAt", { ascending: false }).limit(100)
  );
  res.json(rows);
}));

router.get("/audit", requireAdmin, asyncHandler(async (req, res) => {
  const { riderId, action, before } = req.query;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
  const baseQuery = () => {
    let query = supabase.from("audit_logs").select("*");
    if (action) query = query.eq("action", action);
    if (before) query = query.lt("createdAt", before);
    return query.order("createdAt", { ascending: false }).limit(limit);
  };

  let rows;
  if (riderId) {
    const [aboutRider, byRider] = await Promise.all([
      run(baseQuery().eq("riderId", riderId)),
      run(baseQuery().eq("actorType", "rider").eq("actorId", riderId)),
    ]);
    rows = [...new Map([...aboutRider, ...byRider].map((row) => [row.id, row])).values()]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit);
  } else {
    rows = await run(baseQuery());
  }

  const riders = await readTable("riders");
  const riderById = new Map(riders.map((rider) => [rider.id, rider]));
  res.json(rows.map((row) => {
    const rider = row.riderId ? riderById.get(row.riderId) : null;
    return { ...row, riderName: rider ? riderLabel(rider) : null };
  }));
}));

router.get("/live", requireAdmin, asyncHandler(async (_req, res) => {
  const rows = await liveSnapshot();
  res.json(rows.map((row) => ({ ...publicLiveRow(row), mobileNumber: row.rider.mobileNumber })));
}));

router.get("/live/:riderId/trail", requireAdmin, asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.riderId);
  if (!rider) return res.status(404).json({ error: "Not found." });

  const locations = await readPages((from, to) =>
    supabase.from("locations").select("lat, lng").eq("riderId", rider.id)
      .order("recordedAt").order("id").range(from, to)
  );
  res.json({ riderId: rider.id, name: rider.name, points: locations.map((location) => [location.lat, location.lng]) });
}));

// An admin has looked at a flagged ride and it's fine: it counts again, and a
// later re-check leaves it alone.
router.post("/rides/:id/clear-flag", requireAdmin, asyncHandler(async (req, res) => {
  const ride = await run(supabase.from("rides").select("id, riderId, distanceKm, flagged").eq("id", req.params.id).maybeSingle());
  if (!ride) return res.status(404).json({ error: "Ride not found." });
  await updateRow("rides", ride.id, { flagged: false, flagReason: `${CLEARED_BY}${req.admin.name}` });
  void logAudit({
    riderId: ride.riderId,
    ...adminActor(req),
    action: "flag_cleared",
    details: `Counted a flagged ride of ${Number(ride.distanceKm).toFixed(2)} km`,
  });
  res.json({ ok: true });
}));

router.get("/flagged-rides", requireAdmin, asyncHandler(async (_req, res) => {
  const [riders, rides] = await Promise.all([
    readTable("riders"),
    readPages((from, to) => supabase.from("rides").select("*").eq("flagged", true).order("id").range(from, to)),
  ]);
  const riderById = new Map(riders.map((rider) => [rider.id, rider]));
  const rows = rides.map((ride) => {
    const rider = riderById.get(ride.riderId);
    return {
      rideId: ride.id,
      riderId: ride.riderId,
      riderName: rider?.name ?? "Unknown rider",
      bibNumber: rider?.bibNumber ?? null,
      distanceKm: ride.distanceKm,
      avgSpeedKmh: ride.avgSpeedKmh,
      startedAt: ride.startedAt,
      endedAt: ride.endedAt,
      flagReason: ride.flagReason,
    };
  }).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  res.json(rows);
}));

export default router;
