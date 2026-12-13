import express from "express";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { getRow, insertRow, readPages, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { photosDir, photoUpload, riderWithMobile, validateRiderInput, MOBILE_RE } from "../lib/riderShared.js";
import { namedReactionsFor } from "../lib/reactions.js";
import { logAudit, riderActor, riderLabel } from "../lib/audit.js";
import { liveSnapshot, publicLiveRow } from "../lib/liveSquad.js";
import { performanceFor } from "../lib/performance.js";
import { getAdminRole } from "../lib/adminRoles.js";

const router = express.Router();

router.post("/", photoUpload.single("profilePhoto"), asyncHandler(async (req, res) => {
  const photoFile = req.file;
  const cleanup = () => {
    if (photoFile) fs.unlink(photoFile.path, () => {});
  };

  const errors = validateRiderInput(req.body);
  if (!photoFile) errors.push("Profile photo is required.");
  if (errors.length) {
    cleanup();
    return res.status(400).json({ error: errors.join(" ") });
  }

  if (await riderWithMobile(req.body.mobileNumber)) {
    cleanup();
    return res.status(409).json({
      error: "This mobile number is already registered. Log in with it on the My Rides page instead.",
      code: "mobile_taken",
    });
  }

  const id = crypto.randomUUID();
  const { name, mobileNumber, emergencyMobileNumber, address, city, bloodGroup, tshirtSize, birthDate } = req.body;

  await insertRow("riders", {
    id,
    name: name.trim(),
    mobileNumber,
    emergencyMobileNumber,
    address: address.trim(),
    city: city.trim(),
    bloodGroup,
    tshirtSize,
    birthDate,
    photoPath: photoFile.filename,
    status: "pending",
    bibNumber: null,
    reviewNote: null,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  });

  void logAudit({
    riderId: id,
    actorType: "rider",
    actorId: id,
    actorName: name.trim(),
    action: "registered",
    details: `Registered from ${city.trim()}`,
  });

  res.status(201).json({ id, status: "pending" });
}));

const lookupLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8 });

router.post("/lookup", lookupLimiter, asyncHandler(async (req, res) => {
  const { mobileNumber } = req.body || {};
  if (!mobileNumber || !MOBILE_RE.test(mobileNumber)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }

  const matches = await readPages((from, to) =>
    supabase.from("riders").select("*").eq("mobileNumber", mobileNumber)
      .order("createdAt", { ascending: false }).order("id").range(from, to)
  );
  if (matches.length === 0) {
    return res.status(404).json({ error: "No registration found for that mobile number." });
  }
  void logAudit({ riderId: matches[0].id, ...riderActor(matches[0]), action: "link_lookup", details: "Recovered tracking link by mobile number" });
  res.json({ id: matches[0].id, name: matches[0].name });
}));

const callLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 30 });

router.post("/:id/call", callLimiter, asyncHandler(async (req, res) => {
  const { callerId } = req.body || {};
  const [caller, target] = await Promise.all([
    getRow("riders", "id", callerId),
    getRow("riders", "id", req.params.id),
  ]);

  if (!caller || caller.status !== "approved") {
    return res.status(403).json({ error: "Only approved riders can call squad mates. Open your own tracker link first." });
  }
  if (!target || target.status !== "approved") {
    return res.status(404).json({ error: "Rider not found." });
  }
  if (caller.id === target.id) {
    return res.status(400).json({ error: "That's you!" });
  }

  void logAudit({
    riderId: target.id,
    ...riderActor(caller),
    action: "call",
    details: `${riderLabel(caller)} called ${riderLabel(target)}`,
  });
  res.json({ name: target.name, mobileNumber: target.mobileNumber });
}));

router.get("/:id/messages", asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });

  const rows = await run(
    supabase.from("messages").select("id, body, createdAt")
      .contains("recipientIds", [rider.id])
      .order("createdAt", { ascending: false })
      .limit(20)
  );
  res.json(rows);
}));

// Where every approved squad mate is and how far their current ride has gone,
// so riders can find each other on the road. Only approved riders may look.
router.get("/:id/squad-live", asyncHandler(async (req, res) => {
  const viewer = await getRow("riders", "id", req.params.id);
  if (!viewer || viewer.status !== "approved") {
    return res.status(403).json({ error: "The squad map unlocks once your registration is approved." });
  }
  const rows = await liveSnapshot();
  res.json(rows.map(publicLiveRow));
}));

// Best performers for a date range [from, to), and overall up to `to`. The
// client sends the range boundaries in its own time zone; leaving out `from`
// means "since the very first ride". `race` (a race session id, or "all")
// ranks that race instead: only km ridden between its start and end ("all":
// every race day that started between `from` and `to`, both optional).
router.get("/performance", asyncHandler(async (req, res) => {
  const raceId = req.query.race ? String(req.query.race) : null;
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(0);
  const to = raceId && !req.query.to ? new Date() : new Date(String(req.query.to || ""));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    return res.status(400).json({ error: "Pick a valid date range." });
  }
  res.json(await performanceFor(from.toISOString(), to.toISOString(), { raceId }));
}));

router.get("/board", asyncHandler(async (_req, res) => {
  const [riders, rides] = await Promise.all([
    readPages((from, to) => supabase.from("riders").select("*").eq("status", "approved").order("id").range(from, to)),
    readPages((from, to) => supabase.from("rides").select("*").order("id").range(from, to)),
  ]);

  const rows = riders.map((r) => {
    const mine = rides.filter((rd) => rd.riderId === r.id);
    const totalKm = mine.reduce((sum, rd) => sum + rd.distanceKm, 0);
    const totalSeconds = mine.reduce((sum, rd) => sum + rd.durationSeconds, 0);
    const avgSpeedKmh = totalSeconds > 0 ? totalKm / (totalSeconds / 3600) : 0;
    return {
      id: r.id,
      bibNumber: r.bibNumber,
      name: r.name,
      bloodGroup: r.bloodGroup,
      tshirtSize: r.tshirtSize,
      city: r.city,
      totalKm,
      avgSpeedKmh,
    };
  });

  rows.sort((a, b) => b.totalKm - a.totalKm || (a.bibNumber ?? 0) - (b.bibNumber ?? 0));
  res.json(rows);
}));

router.get("/:id/photo", asyncHandler(async (req, res) => {
  const row = await getRow("riders", "id", req.params.id);
  if (!row || row.status !== "approved" || !row.photoPath) {
    return res.status(404).end();
  }
  res.sendFile(path.join(photosDir, row.photoPath));
}));

router.get("/:id/status", asyncHandler(async (req, res) => {
  const row = await getRow("riders", "id", req.params.id);
  if (!row) return res.status(404).json({ error: "Not found." });
  const role = await getAdminRole(row.id);
  res.json({ name: row.name, status: row.status, reviewNote: row.reviewNote, bibNumber: row.bibNumber, isAdmin: !!role });
}));

router.get("/:id/rides", asyncHandler(async (req, res) => {
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Not found." });

  const rows = await readPages((from, to) =>
    supabase.from("rides").select("*").eq("riderId", req.params.id)
      .order("startedAt", { ascending: false }).order("id").range(from, to)
  );
  const reactions = await namedReactionsFor(rows.map((r) => r.id));
  res.json(rows.map(({ id, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt }) => ({
    id, distanceKm, durationSeconds, avgSpeedKmh, startedAt, endedAt, reactions: reactions.get(id) || [],
  })));
}));

// What a rider does in their tracker, for the admins' activity log.
const ACTIVITIES = {
  tracker_opened: "Opened their tracker",
  ride_started: "Started a ride",
  ride_paused: "Paused their ride",
  ride_resumed: "Resumed their ride",
};
const OPEN_THROTTLE_MS = 15 * 60 * 1000; // reloads within 15 min count as one visit
const activityLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 60 });
const lastOpened = new Map(); // riderId -> ms

// "Android · Chrome" from the browser's User-Agent.
function deviceSummary(ua = "") {
  const os = /Android/i.test(ua) ? "Android"
    : /iPhone|iPad|iPod/i.test(ua) ? "iPhone"
      : /Windows/i.test(ua) ? "Windows"
        : /Mac OS/i.test(ua) ? "Mac"
          : /Linux/i.test(ua) ? "Linux" : "Unknown device";
  const browser = /SamsungBrowser/i.test(ua) ? "Samsung Internet"
    : /Edg\//i.test(ua) ? "Edge"
      : /OPR\/|Opera/i.test(ua) ? "Opera"
        : /Firefox|FxiOS/i.test(ua) ? "Firefox"
          : /Chrome|CriOS/i.test(ua) ? "Chrome"
            : /Safari/i.test(ua) ? "Safari" : "browser";
  return `${os} · ${browser}`;
}

router.post("/:id/activity", activityLimiter, asyncHandler(async (req, res) => {
  const action = req.body?.action;
  if (!ACTIVITIES[action]) return res.status(400).json({ error: "Unknown activity." });
  const rider = await getRow("riders", "id", req.params.id);
  if (!rider) return res.status(404).json({ error: "Rider not found." });

  if (action === "tracker_opened") {
    const last = lastOpened.get(rider.id) || 0;
    if (Date.now() - last < OPEN_THROTTLE_MS) return res.json({ ok: true, skipped: true });
    lastOpened.set(rider.id, Date.now());
  }

  const via = req.body?.via === "app" ? " · installed app" : "";
  void logAudit({
    riderId: rider.id,
    ...riderActor(rider),
    action,
    details: `${ACTIVITIES[action]} on ${deviceSummary(req.get("user-agent"))}${via}`,
  });
  res.json({ ok: true });
}));

export default router;
