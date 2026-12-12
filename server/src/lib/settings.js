import { run, supabase } from "../db.js";

// Ride rules the admin can change: the speed above which a ride is flagged,
// the lap distance riders see their splits in, and how often (in km) the
// tracker says the km completed, and the place crossed, out loud (0 = never). Stored in the existing
// `counters` table (whole numbers only), as tenths, so 27.5 km/h is 275.
export const DEFAULT_SETTINGS = { flagSpeedKmh: 25, lapKm: 5, announceKm: 5, announcePlaceKm: 5 };
export const LIMITS = {
  flagSpeedKmh: { min: 5, max: 100 },
  lapKm: { min: 1, max: 100 },
  announceKm: { min: 0, max: 100 },
  announcePlaceKm: { min: 0, max: 100 },
};
const KEYS = { flagSpeedKmh: "setting_flag_speed_kmh_x10", lapKm: "setting_lap_km_x10", announceKm: "setting_announce_km_x10",
  announcePlaceKm: "setting_announce_place_km_x10",
};
const LABELS = { flagSpeedKmh: "Flag speed", lapKm: "Lap distance", announceKm: "Km announcement distance",
  announcePlaceKm: "Place announcement distance",
};
const CACHE_MS = 15000;

let cache = null; // { at, value }

export async function getSettings() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const rows = await run(supabase.from("counters").select("name, value").in("name", Object.values(KEYS)));
  const byName = new Map(rows.map((r) => [r.name, Number(r.value)]));
  const value = { ...DEFAULT_SETTINGS };
  for (const [field, key] of Object.entries(KEYS)) {
    if (byName.has(key)) value[field] = byName.get(key) / 10;
  }
  cache = { at: Date.now(), value };
  return value;
}

// Rounds to one decimal and checks the range. Returns { value } or { error }.
export function parseSetting(field, raw) {
  const n = Math.round(Number(raw) * 10) / 10;
  const { min, max } = LIMITS[field];
  const label = LABELS[field];
  const unit = field === "flagSpeedKmh" ? "km/h" : "km";
  if (!Number.isFinite(n) || n < min || n > max) return { error: `${label} must be between ${min} and ${max} ${unit}.` };
  return { value: n };
}

export async function saveSettings(changes) {
  const rows = Object.entries(changes).map(([field, v]) => ({ name: KEYS[field], value: Math.round(v * 10) }));
  if (rows.length) await run(supabase.from("counters").upsert(rows, { onConflict: "name" }));
  cache = null;
  return getSettings();
}
