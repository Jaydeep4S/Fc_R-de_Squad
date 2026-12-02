import express from "express";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getRow, insertRow, nextBibNumber, readPages, readTable, run, supabase, updateRow } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { photosDir, photoUpload, validateRiderInput } from "../lib/riderShared.js";
import { logAudit, adminActor, riderLabel } from "../lib/audit.js";

const router = express.Router();
const REVIEW_STATUSES = ["approved", "rejected", "removed"];
const AUDIENCES = ["approved", "pending", "all", "selected"];

router.post("/login", asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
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

  const token = jwt.sign({ username }, process.env.JWT_SECRET, { expiresIn: "12h" });
  void logAudit({ actorType: "admin", actorId: username, actorName: username, action: "admin_login", details: `Logged in from ${req.ip}` });
  res.json({ token });
}));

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
  res.json(rows.map(({ photoPath: _photo, ...rest }) => rest));
}));

router.post("/riders", requireAdmin, photoUpload.single("profilePhoto"), asyncHandler(async (req, res) => {
  const photoFile = req.file;
  const errors = validateRiderInput(req.body);
  if (errors.length) {
    if (photoFile) fs.unlink(photoFile.path, () => {});
    return res.status(400).json({ error: errors.join(" ") });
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
  res.json(rest);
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
  const [allRiders, locations] = await Promise.all([readTable("riders"), readTable("locations")]);
  const riders = allRiders.filter((rider) => rider.status === "approved");
  const latest = new Map();
  for (const location of locations) {
    const current = latest.get(location.riderId);
    if (!current || location.recordedAt > current.recordedAt) latest.set(location.riderId, location);
  }

  const rows = riders.map((rider) => {
    const loc = latest.get(rider.id);
    return {
      riderId: rider.id,
      name: rider.name,
      bibNumber: rider.bibNumber,
      mobileNumber: rider.mobileNumber,
      lat: loc?.lat ?? null,
      lng: loc?.lng ?? null,
      recordedAt: loc?.recordedAt ?? null,
    };
  }).sort((a, b) => {
    if (!a.recordedAt && !b.recordedAt) return (a.bibNumber ?? 0) - (b.bibNumber ?? 0);
    if (!a.recordedAt) return 1;
    if (!b.recordedAt) return -1;
    return new Date(b.recordedAt) - new Date(a.recordedAt);
  });
  res.json(rows);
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
