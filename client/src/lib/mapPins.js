import L from "leaflet";
import { initials } from "../components/Avatar.jsx";
import { formatMinutes } from "./routeProgress.js";

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// The destination flag shown on every map.
export function addDestinationPin(layer, destination) {
  const marker = L.marker([destination.lat, destination.lng], {
    icon: L.divIcon({
      className: "",
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      tooltipAnchor: [0, -18],
      html: '<div class="dest-pin">🏁</div>',
    }),
    zIndexOffset: 2000,
    title: destination.name,
  }).addTo(layer);
  marker.bindTooltip(`🏁 ${escapeHtml(destination.name)}`, { direction: "top", permanent: false });
  return marker;
}

function ago(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return `${Math.round(min / 60)} h ago`;
}

// Where someone raised an SOS: red while unresolved, grey once resolved.
export function addSosPin(layer, spot) {
  const marker = L.marker([spot.lat, spot.lng], {
    icon: L.divIcon({
      className: "",
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      tooltipAnchor: [0, -17],
      html: `<div class="sos-pin${spot.active ? "" : " sos-pin--resolved"}">🆘</div>`,
    }),
    // Below rider pins, so a rider still at their own SOS spot stays tappable;
    // the pulsing ring shows around them.
    zIndexOffset: spot.active ? -500 : -1000,
    title: `SOS: ${spot.riderName}`,
  }).addTo(layer);
  const who = `${escapeHtml(spot.riderName)}${spot.bibNumber ? ` #${spot.bibNumber}` : ""}`;
  const what = spot.message ? `<br>${escapeHtml(spot.message)}` : "";
  const when = spot.active ? `Needs help · ${ago(spot.createdAt)}` : `Resolved · raised ${ago(spot.createdAt)}`;
  marker.bindTooltip(`<b>🆘 ${who}</b>${what}<br><span style="opacity:.75">${when}</span>`, { direction: "top" });
  return marker;
}

// A cyclist seen from the side, facing right; `color` is the rider's helmet
// and jersey (their status colour).
function bikeSvg(color) {
  const rider = `<path d="M19 9.5 L28 6.5 L33.5 9" /><path d="M19 9.5 L24.5 15.5 L23 22.5" />`;
  return `<svg viewBox="0 0 48 34" width="46" height="33" aria-hidden="true">
<g fill="rgba(255,255,255,.9)" stroke="#0f172a" stroke-width="2.2"><circle class="bike-wheel" cx="10" cy="24" r="8"/><circle class="bike-wheel" cx="38" cy="24" r="8"/></g>
<g fill="none" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 24 L18.5 13 L31 13 L38 24 M18.5 13 L23 24 L31 13 M10 24 L23 24 M31 13 L32.5 8 L36 8 M16.5 10.5 L21 10.5 M18.5 13 L18.8 10.5"/></g>
<g fill="none" stroke="#fff" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round">${rider}</g>
<g fill="none" stroke="${color}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round">${rider}</g>
<circle cx="30.5" cy="3.9" r="3.5" fill="${color}" stroke="#0f172a" stroke-width="1.3"/>
</svg>`;
}

// Rank and initials, gold/silver/bronze for the top three.
function rankTag(rank, label) {
  const medal = rank >= 1 && rank <= 3 ? ` rank-tag--${["gold", "silver", "bronze"][rank - 1]}` : "";
  const number = rank ? `<b>${rank}</b>` : "";
  return `<span class="rank-tag${medal}">${number}${escapeHtml(label)}</span>`;
}

// A rider's pin. Out on a ride (`riding`) it's a cyclist, facing the way
// they're going, with their rank and initials underneath; otherwise a round
// pin with their initials, coloured by status, with a rank badge.
// `rank` is their place by today's performance (null if no km today).
export function riderPinIcon({ name, color, rank = null, riding = false, selected = false, facingLeft = false }) {
  const letters = initials(name || "") || "?";
  if (riding) {
    const width = 58;
    const height = 52;
    return L.divIcon({
      className: "",
      iconSize: [width, height],
      iconAnchor: [width / 2, 31], // the road under the wheels
      tooltipAnchor: [0, -30],
      html: `<div class="bike-pin${selected ? " bike-pin--selected" : ""}" style="width:${width}px;height:${height}px">
<div class="bike-pin__bike"${facingLeft ? ' style="transform:scaleX(-1)"' : ""}>${bikeSvg(color)}</div>${rankTag(rank, letters)}</div>`,
    });
  }
  const size = selected ? 38 : 30;
  const medal = rank >= 1 && rank <= 3 ? ` rider-pin--${["gold", "silver", "bronze"][rank - 1]}` : "";
  const badge = rank ? `<span class="rank-badge${medal ? ` rank-badge--${medal.split("--")[1]}` : ""}">${rank}</span>` : "";
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    tooltipAnchor: [0, -size / 2],
    html: `<div class="rider-pin${selected ? " rider-pin--selected" : ""}${medal}" style="background:${color};width:${size}px;height:${size}px">${escapeHtml(letters)}${badge}</div>`,
  });
}

// "🥇 #1 in the race · 12.4 km", for a pin's tooltip.
export function rankLine(entry) {
  if (!entry) return "";
  const medal = ["🥇 ", "🥈 ", "🥉 "][entry.rank - 1] || "";
  return `<br>${medal}#${entry.rank} ${entry.race ? "in the race" : "today"} · ${entry.km.toFixed(1)} km`;
}

const GLIDE_MS = 1200;
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Moves a marker smoothly to `to`, like a delivery app's rider, rather than
// jumping. Far moves (a stale spot catching up) jump.
function glide(marker, to) {
  cancelAnimationFrame(marker._glideFrame);
  const from = marker.getLatLng();
  if (reducedMotion() || from.distanceTo(to) > 3000) return marker.setLatLng(to);
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / GLIDE_MS);
    const ease = t * (2 - t);
    marker.setLatLng([from.lat + (to.lat - from.lat) * ease, from.lng + (to.lng - from.lng) * ease]);
    if (t < 1) marker._glideFrame = requestAnimationFrame(step);
  };
  marker._glideFrame = requestAnimationFrame(step);
}

// Keeps one marker per rider in `markers` (Map riderId -> marker), gliding
// each to its new spot instead of redrawing them all. `build(r, facingLeft)`
// gives { icon, zIndexOffset, title, tooltip, onClick }.
export function syncRiderMarkers(layer, markers, riders, build) {
  const seen = new Set();
  for (const r of riders) {
    seen.add(r.riderId);
    const to = L.latLng(r.lat, r.lng);
    let marker = markers.get(r.riderId);
    if (!marker) {
      marker = L.marker(to);
      marker._facingLeft = false;
      marker.on("click", () => marker._onClick?.());
      markers.set(r.riderId, marker);
      marker.addTo(layer);
    } else {
      const target = marker._target || marker.getLatLng();
      // Face the way they're heading, once they've moved enough to tell.
      if (Math.abs(to.lng - target.lng) > 0.00003) marker._facingLeft = to.lng < target.lng;
      if (!target.equals(to)) glide(marker, to);
    }
    marker._target = to;
    const { icon, zIndexOffset = 0, title, tooltip, onClick } = build(r, marker._facingLeft);
    if (title) marker.options.title = title; // before the icon, which shows it
    if (marker._iconHtml !== icon.options.html) {
      marker.setIcon(icon);
      marker._iconHtml = icon.options.html;
    }
    marker.setZIndexOffset(zIndexOffset);
    if (marker.getTooltip()) marker.setTooltipContent(tooltip);
    else marker.bindTooltip(tooltip, { direction: "top" });
    marker._onClick = onClick;
  }
  for (const [id, marker] of markers) {
    if (!seen.has(id)) {
      cancelAnimationFrame(marker._glideFrame);
      layer.removeLayer(marker);
      markers.delete(id);
    }
  }
}

// "19 min" beside a route on the map; tap it to choose that route.
export function addRouteTime(layer, spot, minutes, picked, onPick) {
  const marker = L.marker(spot, {
    icon: L.divIcon({
      className: "",
      iconSize: [0, 0],
      html: `<div class="route-time${picked ? " route-time--picked" : ""}">${formatMinutes(minutes)}</div>`,
    }),
    zIndexOffset: picked ? 1400 : 1300,
    title: `Route, ${formatMinutes(minutes)}`,
  });
  return marker.on("click", onPick).addTo(layer);
}
