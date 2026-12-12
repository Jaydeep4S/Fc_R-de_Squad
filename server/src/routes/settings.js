import express from "express";
import { readPages, run, supabase } from "../db.js";
import { asyncHandler } from "../lib/asyncHandler.js";
import { requireAdmin } from "../middleware/auth.js";
import { logAudit, adminActor } from "../lib/audit.js";
import { CLEARED_BY, detectSuspiciousSpeed } from "../lib/cheatDetection.js";
import { getSettings, parseSetting, saveSettings } from "../lib/settings.js";
import { dropUnlikelyFills, hasGpsGaps, measureRide } from "../lib/gapFill.js";

// Ride rules: flag speed and lap distance. Everyone can read them (the
// tracker needs the lap); only admins can change them.
const router = express.Router();

router.get("/", asyncHandler(async (_req, res) => {
  res.json(await getSettings());
}));

// Applies the flag speed to every saved ride, so the flagged list and the
// best-performer rankings follow the new rule. Rides where the phone lost GPS
// (screen off) are measured again too: gaps filled along the road, and the
// time across them counted. Only rides whose result changes are written.
async function recheckRides(limitKmh) {
  const rides = await readPages((from, to) =>
    supabase
      .from("rides")
      .select("id, path, startedAt, endedAt, distanceKm, durationSeconds, avgSpeedKmh, flagged, flagReason")
      .order("id")
      .range(from, to)
  );
  let nowFlagged = 0;
  let cleared = 0;
  let repaired = 0;
  let gapsFilled = 0;
  let gapsFailed = 0;
  const updates = [];
  for (const ride of rides) {
    let path;
    try {
      path = JSON.parse(ride.path);
    } catch {
      continue;
    }
    const update = {};
    const savedLength = path.length;
    let avgSpeedKmh = Number(ride.avgSpeedKmh) || 0;
    path = dropUnlikelyFills(path);
    if (path.length !== savedLength || hasGpsGaps(path)) {
      const measured = await measureRide(path, ride.startedAt, ride.endedAt);
      gapsFilled += measured.filledGaps;
      gapsFailed += measured.failedGaps;
      const changed =
        measured.path.length !== savedLength ||
        Math.abs(measured.distanceKm - Number(ride.distanceKm)) > 0.001 ||
        measured.durationSeconds !== ride.durationSeconds;
      if (changed) {
        Object.assign(update, {
          path: JSON.stringify(measured.path),
          distanceKm: measured.distanceKm,
          durationSeconds: measured.durationSeconds,
          avgSpeedKmh: measured.avgSpeedKmh,
        });
        repaired += 1;
      }
      path = measured.path;
      avgSpeedKmh = measured.avgSpeedKmh;
    }
    const { flagged, reason } = detectSuspiciousSpeed(path, limitKmh, avgSpeedKmh);
    const judged = !ride.flagged && ride.flagReason?.startsWith(CLEARED_BY); // an admin has judged it
    if (!judged && (flagged !== !!ride.flagged || reason !== ride.flagReason)) {
      if (flagged && !ride.flagged) nowFlagged += 1;
      if (!flagged && ride.flagged) cleared += 1;
      Object.assign(update, { flagged, flagReason: reason });
    }
    if (Object.keys(update).length) updates.push({ id: ride.id, update });
  }
  for (let i = 0; i < updates.length; i += 10) {
    await Promise.all(
      updates.slice(i, i + 10).map((u) => run(supabase.from("rides").update(u.update).eq("id", u.id)))
    );
  }
  return { checked: rides.length, nowFlagged, cleared, repaired, gapsFilled, gapsFailed };
}

router.put("/", requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const before = await getSettings();
  const changes = {};
  for (const field of ["flagSpeedKmh", "lapKm", "announceKm", "announcePlaceKm"]) {
    if (body[field] === undefined || body[field] === null || body[field] === "") continue;
    const { value, error } = parseSetting(field, body[field]);
    if (error) return res.status(400).json({ error });
    if (value !== before[field]) changes[field] = value;
  }

  const settings = await saveSettings(changes);
  const recheck = body.recheck ? await recheckRides(settings.flagSpeedKmh) : null;

  const parts = [];
  if (changes.flagSpeedKmh !== undefined) parts.push(`flag speed ${before.flagSpeedKmh} → ${changes.flagSpeedKmh} km/h`);
  if (changes.lapKm !== undefined) parts.push(`lap ${before.lapKm} → ${changes.lapKm} km`);
  if (changes.announceKm !== undefined) parts.push(`km announced every ${before.announceKm} → ${changes.announceKm} km`);
  if (changes.announcePlaceKm !== undefined) parts.push(`place announced every ${before.announcePlaceKm} → ${changes.announcePlaceKm} km`);
  if (recheck) {
    parts.push(
      `re-checked ${recheck.checked} rides: ${recheck.nowFlagged} newly flagged, ${recheck.cleared} cleared, ` +
        `${recheck.repaired} re-measured after GPS gaps`
    );
  }
  if (parts.length) {
    void logAudit({ ...adminActor(req), action: "settings_changed", details: `Ride rules: ${parts.join("; ")}` });
  }
  res.json({ settings, recheck });
}));

export default router;
