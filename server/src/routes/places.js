import express from "express";
import { asyncHandler } from "../lib/asyncHandler.js";
import { rateLimit } from "../middleware/rateLimit.js";

// The name of the place around a position ("Manjalpur"), for the tracker's
// "you have crossed ..." announcements. Looked up from OpenStreetMap with the
// position rounded to about 100 m and nothing that says whose it is.
// PLACES_URL=off turns it off (announcements then only give the distance).
const PLACES_URL = (process.env.PLACES_URL || "https://nominatim.openstreetmap.org/reverse").trim();
const TIMEOUT_MS = 5000;
const SPACING_MS = 1100; // the service allows one lookup a second
const MAX_WAITING = 5; // a longer queue would be answered too late to be useful
const MAX_CACHED = 2000;

const router = express.Router();
const limiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 120 });
const cache = new Map(); // "lat,lng" -> name
let queue = Promise.resolve();
let waiting = 0;

function placeName(address = {}) {
  return (
    address.suburb || address.neighbourhood || address.village || address.hamlet || address.town ||
    address.city_district || address.road || address.city || null
  );
}

async function lookUp(lat, lng) {
  try {
    const url = `${PLACES_URL}?format=jsonv2&zoom=16&addressdetails=1&accept-language=en&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "ride-tracker/1.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return placeName((await res.json())?.address);
  } catch {
    return null;
  }
}

router.post("/name", limiter, asyncHandler(async (req, res) => {
  const { lat, lng } = req.body || {};
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: "A position is required." });
  }
  if (PLACES_URL.toLowerCase() === "off") return res.json({ name: null });
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (cache.has(key)) return res.json({ name: cache.get(key) });
  if (waiting >= MAX_WAITING) return res.json({ name: null });

  waiting += 1;
  const turn = queue.then(() => (cache.has(key) ? cache.get(key) : lookUp(...key.split(","))));
  queue = turn.then(() => new Promise((resolve) => setTimeout(resolve, SPACING_MS)));
  const name = await turn.finally(() => (waiting -= 1));
  if (name) {
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    cache.set(key, name);
  }
  res.json({ name });
}));

export default router;
