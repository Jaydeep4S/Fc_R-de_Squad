import express from "express";
import { asyncHandler } from "../lib/asyncHandler.js";
import { rateLimit } from "../middleware/rateLimit.js";

// Useful places and road warnings around a rider, from OpenStreetMap via the
// public Overpass API. The server asks on the riders' behalf (their phones
// never contact Overpass) and caches by area, so riders riding together
// share one lookup.
const router = express.Router();
const limiter = rateLimit({ windowMs: 60 * 1000, max: 30 });

const CELL_DEG = 0.05; // ~5.5 km; each lookup covers the rider's cell and its 8 neighbours
const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE = 300;
const FAILURE_BACKOFF_MS = 60 * 1000; // after every server failed, wait before asking again for that area
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

// OSM tag -> our kind. Order matters: the first match wins.
const KIND_RULES = [
  ["amenity", "hospital", "hospital"],
  ["healthcare", "hospital", "hospital"],
  ["amenity", "clinic", "clinic"],
  ["amenity", "doctors", "clinic"],
  ["healthcare", "clinic", "clinic"],
  ["amenity", "pharmacy", "pharmacy"],
  ["healthcare", "pharmacy", "pharmacy"],
  ["amenity", "police", "police"],
  ["tourism", "hotel", "hotel"],
  ["tourism", "motel", "hotel"],
  ["tourism", "guest_house", "hotel"],
  ["tourism", "hostel", "hotel"],
  ["amenity", "drinking_water", "water"],
  ["amenity", "fuel", "fuel"],
  ["shop", "bicycle", "bike_shop"],
  ["highway", "traffic_signals", "signal"],
  ["highway", "stop", "stop"],
  ["highway", "give_way", "give_way"],
  ["highway", "speed_camera", "camera"],
  ["railway", "level_crossing", "rail_crossing"],
  ["traffic_calming", "*", "speed_breaker"],
  ["hazard", "*", "hazard"],
];

const QUERY = (s, w, n, e) => {
  const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:25];
(
  nwr["amenity"~"^(hospital|clinic|doctors|pharmacy|police|drinking_water|fuel)$"]${b};
  nwr["healthcare"~"^(hospital|clinic|pharmacy)$"]${b};
  nwr["tourism"~"^(hotel|motel|guest_house|hostel)$"]${b};
  nwr["shop"="bicycle"]${b};
  node["highway"~"^(traffic_signals|stop|give_way|speed_camera)$"]${b};
  node["railway"="level_crossing"]${b};
  node["traffic_calming"]${b};
  node["hazard"]${b};
);
out center tags;`;
};

function kindOf(tags) {
  for (const [key, value, kind] of KIND_RULES) {
    if (tags[key] !== undefined && (value === "*" || tags[key] === value)) {
      // "traffic_calming=no" and similar aren't speed breakers
      if (value === "*" && ["no", "none"].includes(tags[key])) continue;
      return kind;
    }
  }
  return null;
}

export function compact(elements) {
  const seen = new Set();
  const places = [];
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    const tags = el.tags || {};
    const kind = kindOf(tags);
    if (lat == null || lng == null || !kind) continue;
    const key = `${el.type}${el.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const place = { id: key, kind, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    const name = tags["name:en"] || tags.name;
    if (name) place.name = String(name).slice(0, 80);
    if (tags.phone || tags["contact:phone"]) place.phone = String(tags.phone || tags["contact:phone"]).slice(0, 40);
    if (tags.opening_hours === "24/7") place.open24 = true;
    places.push(place);
  }
  return places;
}

const cache = new Map(); // cellKey -> { at, places } or { at, pending }

async function fetchOverpass(query) {
  let lastError;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "fc-ride-squad/1.0" },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`Overpass answered ${res.status}`);
      const text = await res.text();
      if (!text.trimStart().startsWith("{")) throw new Error("Overpass sent an error page");
      const data = JSON.parse(text);
      // A busy server can answer 200 with a "remark" instead of full results.
      if (data.remark && /error|timed out|out of memory/i.test(data.remark)) throw new Error(data.remark.slice(0, 120));
      return data.elements || [];
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function placesForCell(cx, cy) {
  const key = `${cx}:${cy}`;
  const hit = cache.get(key);
  if (hit?.failedAt && Date.now() - hit.failedAt < FAILURE_BACKOFF_MS) throw new Error("Recently failed; backing off");
  if (hit && !hit.failedAt && Date.now() - hit.at < CACHE_MS) return hit.pending || hit.places;

  const s = ((cy - 1) * CELL_DEG).toFixed(4);
  const w = ((cx - 1) * CELL_DEG).toFixed(4);
  const n = ((cy + 2) * CELL_DEG).toFixed(4);
  const e = ((cx + 2) * CELL_DEG).toFixed(4);
  const pending = fetchOverpass(QUERY(s, w, n, e)).then(compact);
  cache.set(key, { at: Date.now(), pending });
  try {
    const places = await pending;
    cache.set(key, { at: Date.now(), places });
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    return places;
  } catch (error) {
    cache.set(key, { at: Date.now(), failedAt: Date.now() });
    throw error;
  }
}

router.get("/", limiter, asyncHandler(async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: "lat and lng are required." });
  }
  const cx = Math.floor(lng / CELL_DEG);
  const cy = Math.floor(lat / CELL_DEG);
  try {
    const places = await placesForCell(cx, cy);
    res.set("Cache-Control", "public, max-age=3600");
    res.json({ cell: `${cx}:${cy}`, places });
  } catch (error) {
    console.error("Places lookup failed:", error.message);
    res.status(503).json({ error: "Map places are unavailable right now. Try again in a minute." });
  }
}));

export default router;
