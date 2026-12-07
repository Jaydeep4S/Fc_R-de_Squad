import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { haversineKm } from "./rideMath.js";

// Places from OpenStreetMap shown on the navigation map. "road" kinds are
// warnings on the road itself; the rest are places riders may need.
export const PLACE_KINDS = {
  hospital: { icon: "🏥", label: "Hospital", group: "health" },
  clinic: { icon: "🩺", label: "Clinic / dispensary", group: "health" },
  pharmacy: { icon: "💊", label: "Medical store", group: "health" },
  police: { icon: "👮", label: "Police station", group: "police" },
  hotel: { icon: "🏨", label: "Hotel", group: "stay" },
  water: { icon: "🚰", label: "Drinking water", group: "supplies" },
  fuel: { icon: "⛽", label: "Fuel station", group: "supplies" },
  bike_shop: { icon: "🔧", label: "Cycle shop", group: "supplies" },
  signal: { icon: "🚦", label: "Traffic signal", group: "road" },
  stop: { icon: "🛑", label: "Stop sign", group: "road" },
  give_way: { icon: "⚠️", label: "Give way", group: "road" },
  camera: { icon: "📷", label: "Speed camera", group: "road" },
  rail_crossing: { icon: "🚆", label: "Railway crossing", group: "road" },
  speed_breaker: { icon: "〰️", label: "Speed breaker", group: "road" },
  hazard: { icon: "⚠️", label: "Hazard", group: "road" },
};

export const PLACE_GROUPS = [
  { key: "health", label: "🏥 Health" },
  { key: "police", label: "👮 Police" },
  { key: "stay", label: "🏨 Hotels" },
  { key: "supplies", label: "🚰 Water & fuel" },
  { key: "road", label: "🚦 Road signs" },
];

const CELL_DEG = 0.05; // must match the server
const CACHE_KEY = "fc_places_cache";
const MAX_CACHED_CELLS = 8;
const RETRY_MS = 60000;

function cellOf([lat, lng]) {
  return `${Math.floor(lng / CELL_DEG)}:${Math.floor(lat / CELL_DEG)}`;
}

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeCache(cell, places) {
  try {
    const cache = readCache();
    delete cache[cell];
    cache[cell] = { at: Date.now(), places };
    const cells = Object.keys(cache);
    for (const old of cells.slice(0, Math.max(0, cells.length - MAX_CACHED_CELLS))) delete cache[old];
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full or unavailable: places just won't survive a reload
  }
}

// Places around `position` ([lat, lng] or null). Loads again when the rider
// moves into a new ~5 km area; keeps the last areas on the phone so a weak
// signal doesn't blank the map. Returns { places, status }.
export function usePlaces(position) {
  const cell = position ? cellOf(position) : null;
  const [state, setState] = useState({ cell: null, places: [], status: "idle" });
  const positionRef = useRef(position);
  positionRef.current = position;

  useEffect(() => {
    if (!cell) return undefined;
    let alive = true;
    let retry = null;
    const cached = readCache()[cell];
    if (cached) setState({ cell, places: cached.places, status: "ready" });
    else setState((s) => ({ ...s, status: "loading" }));

    const load = () => {
      const [lat, lng] = positionRef.current;
      api
        .getPlaces(lat, lng)
        .then((data) => {
          if (!alive) return;
          writeCache(cell, data.places);
          setState({ cell, places: data.places, status: "ready" });
        })
        .catch(() => {
          if (!alive) return;
          setState((s) => ({ ...s, status: s.places.length ? s.status : "error" }));
          retry = setTimeout(load, RETRY_MS);
        });
    };
    // A cached area younger than 6 hours doesn't need asking again.
    if (!cached || Date.now() - cached.at > 6 * 60 * 60 * 1000) load();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [cell]);

  return { places: state.places, status: state.status };
}

// Compass bearing in degrees (0 = north) from a to b, both [lat, lng].
export function bearingDeg([lat1, lng1], [lat2, lng2]) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Direction of travel from the recent route, or null when not moving.
// Uses the last point at least 20 m back so GPS jitter doesn't spin it.
export function headingFrom(points) {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  for (let i = points.length - 2; i >= 0 && i >= points.length - 15; i--) {
    if (haversineKm(points[i], last) >= 0.02) return bearingDeg(points[i], last);
  }
  return null;
}

const AHEAD_KM = 0.6;
const AHEAD_CONE_DEG = 40;

// The nearest road warning in front of the rider, within 600 m.
export function nextRoadWarning(places, position, heading) {
  if (!position || heading == null) return null;
  let best = null;
  for (const p of places) {
    if (PLACE_KINDS[p.kind]?.group !== "road") continue;
    const km = haversineKm(position, [p.lat, p.lng]);
    if (km > AHEAD_KM || km < 0.015) continue;
    const diff = Math.abs(((bearingDeg(position, [p.lat, p.lng]) - heading + 540) % 360) - 180);
    if (diff > AHEAD_CONE_DEG) continue;
    if (!best || km < best.km) best = { place: p, km };
  }
  return best;
}

// The closest place of any of `kinds`, with its distance.
export function nearestOf(places, position, kinds) {
  if (!position) return null;
  let best = null;
  for (const p of places) {
    if (!kinds.includes(p.kind)) continue;
    const km = haversineKm(position, [p.lat, p.lng]);
    if (!best || km < best.km) best = { place: p, km };
  }
  return best;
}

export function formatDistance(km) {
  return km < 1 ? `${Math.round((km * 1000) / 10) * 10} m` : `${km.toFixed(1)} km`;
}

export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}&travelmode=bicycling`;
}
