import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addDestinationPin, addSosPin, escapeHtml } from "../lib/mapPins.js";
import { formatDuration, haversineKm, isBreakPoint } from "../lib/rideMath.js";
import {
  PLACE_GROUPS, PLACE_KINDS, directionsUrl, formatDistance, headingFrom, nearestOf, nextRoadWarning, usePlaces,
} from "../lib/places.js";

const TRAFFIC_KEY = import.meta.env.VITE_TOMTOM_API_KEY || "";
const GROUPS_KEY = "fc_nav_groups";
const ROAD_MIN_ZOOM = 14; // road signs are only drawn when zoomed in
const HELP = [
  { key: "hospital", icon: "🏥", label: "Hospital", kinds: ["hospital", "clinic"] },
  { key: "pharmacy", icon: "💊", label: "Medical", kinds: ["pharmacy"] },
  { key: "police", icon: "👮", label: "Police", kinds: ["police"] },
];

function loadGroups() {
  try {
    const saved = JSON.parse(localStorage.getItem(GROUPS_KEY) || "null");
    if (saved && typeof saved === "object") return saved;
  } catch {
    // fall through
  }
  return { health: true, police: true, stay: true, supplies: true, road: true, traffic: true };
}

function placeIcon(place) {
  const kind = PLACE_KINDS[place.kind];
  return L.divIcon({
    className: "",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    tooltipAnchor: [0, -15],
    html: `<div class="poi-pin poi-pin--${kind.group}">${kind.icon}</div>`,
  });
}

function placePopup(place, position) {
  const kind = PLACE_KINDS[place.kind];
  const far = position ? ` · ${formatDistance(haversineKm(position, [place.lat, place.lng]))} away` : "";
  const phone = place.phone ? `<a class="poi-link" href="tel:${escapeHtml(place.phone.replace(/[^\d+]/g, ""))}">📞 Call</a>` : "";
  return `<div class="poi-popup">
    <b>${kind.icon} ${escapeHtml(place.name || kind.label)}</b><br>
    <span>${kind.label}${place.open24 ? " · open 24/7" : ""}${far}</span><br>
    <a class="poi-link" href="${directionsUrl(place)}" target="_blank" rel="noopener">🧭 Directions</a>${phone}
  </div>`;
}

function arrowIcon(heading) {
  return L.divIcon({
    className: "",
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<div class="nav-arrow" style="transform: rotate(${heading ?? 0}deg)"><div class="nav-arrow__shape${heading == null ? " nav-arrow__shape--still" : ""}"></div></div>`,
  });
}

// Full-screen, car-navigation-style ride view: dark map that follows the
// rider, warnings for what's on the road ahead, useful places nearby, and the
// ride's numbers in big type.
export default function NavView({
  points, position, tracking, paused, autoPaused, speedKmh, distanceKm, elapsedSeconds, avgKmh,
  destination, sosSpots, onPause, onResume, onSos, onClose,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layers = useRef({});
  const markerRefs = useRef(new Map());
  const [follow, setFollow] = useState(true);
  const [groups, setGroups] = useState(loadGroups);
  const [showLayers, setShowLayers] = useState(false);
  const [viewTick, setViewTick] = useState(0);

  const heading = useMemo(() => headingFrom(points), [points]);
  const { places, status } = usePlaces(position);
  const ahead = useMemo(() => nextRoadWarning(places, position, heading), [places, position, heading]);
  const destKm = destination && position ? haversineKm(position, [destination.lat, destination.lng]) : null;

  // Keep the screen on while the navigation view is open.
  useEffect(() => {
    let lock = null;
    let cancelled = false;
    const request = () =>
      navigator.wakeLock?.request("screen").then((l) => {
        if (cancelled) l.release();
        else lock = l;
      }).catch(() => {});
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    document.body.style.overflow = "hidden";
    return () => {
      cancelled = true;
      lock?.release().catch(() => {});
      document.removeEventListener("visibilitychange", onVisible);
      document.body.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    const map = L.map(containerRef.current, { zoomControl: false, attributionControl: true });
    map.attributionControl.setPrefix(false);
    map.setView(position || [20.5937, 78.9629], position ? 17 : 5);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 19,
      subdomains: "abcd",
      attribution: "© OpenStreetMap © CARTO",
    }).addTo(map);
    layers.current = {
      traffic: TRAFFIC_KEY
        ? L.tileLayer(
            `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(TRAFFIC_KEY)}`,
            { maxZoom: 19, opacity: 0.8, attribution: "Traffic © TomTom" }
          )
        : null,
      route: L.layerGroup().addTo(map),
      places: L.layerGroup().addTo(map),
      extras: L.layerGroup().addTo(map),
      me: L.layerGroup().addTo(map),
    };
    L.control.zoom({ position: "bottomright" }).addTo(map);
    // Dragging the map stops following until "Re-centre".
    map.on("dragstart", () => setFollow(false));
    map.on("moveend zoomend", () => setViewTick((t) => t + 1));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
    } catch {
      // storage unavailable
    }
    const map = mapRef.current;
    const traffic = layers.current.traffic;
    if (!map || !traffic) return;
    if (groups.traffic && !map.hasLayer(traffic)) traffic.addTo(map);
    if (!groups.traffic && map.hasLayer(traffic)) map.removeLayer(traffic);
  }, [groups]);

  // Route so far and the rider's arrow.
  useEffect(() => {
    const map = mapRef.current;
    const { route, me } = layers.current;
    if (!map) return;
    route.clearLayers();
    if (points.length > 1) {
      const stretches = [[]];
      points.forEach((p, i) => {
        if (i > 0 && isBreakPoint(p)) stretches.push([]);
        stretches[stretches.length - 1].push([p[0], p[1]]);
      });
      L.polyline(stretches, { color: "#38bdf8", weight: 7, opacity: 0.9 }).addTo(route);
    }
    me.clearLayers();
    if (position) {
      L.marker(position, { icon: arrowIcon(heading), zIndexOffset: 3000, interactive: false }).addTo(me);
      if (follow) map.setView(position, Math.max(map.getZoom(), 16), { animate: true });
    }
  }, [points, position, heading, follow]);

  useEffect(() => {
    const { extras } = layers.current;
    if (!extras) return;
    extras.clearLayers();
    if (destination) addDestinationPin(extras, destination);
    for (const spot of sosSpots) addSosPin(extras, spot);
  }, [destination, sosSpots]);

  // Places inside the visible area (road signs only when zoomed in).
  useEffect(() => {
    const map = mapRef.current;
    const layer = layers.current.places;
    if (!map || !layer) return;
    layer.clearLayers();
    markerRefs.current.clear();
    const bounds = map.getBounds().pad(0.3);
    const zoom = map.getZoom();
    let drawn = 0;
    for (const place of places) {
      const kind = PLACE_KINDS[place.kind];
      if (!kind || !groups[kind.group]) continue;
      if (kind.group === "road" && zoom < ROAD_MIN_ZOOM) continue;
      if (!bounds.contains([place.lat, place.lng])) continue;
      if (++drawn > 400) break;
      const marker = L.marker([place.lat, place.lng], { icon: placeIcon(place), zIndexOffset: kind.group === "road" ? 0 : 500 })
        .bindTooltip(escapeHtml(place.name || kind.label), { direction: "top" })
        .bindPopup(() => placePopup(place, position))
        .addTo(layer);
      markerRefs.current.set(place.id, marker);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, groups, viewTick]);

  function showPlace(place) {
    const map = mapRef.current;
    if (!map) return;
    setFollow(false);
    setGroups((g) => ({ ...g, [PLACE_KINDS[place.kind].group]: true }));
    map.setView([place.lat, place.lng], Math.max(map.getZoom(), 16));
    setTimeout(() => markerRefs.current.get(place.id)?.openPopup(), 350);
  }

  const help = HELP.map((h) => ({ ...h, near: nearestOf(places, position, h.kinds) }));
  const stoppedLabel = paused ? "Paused" : autoPaused ? "Auto-paused" : null;

  return (
    <div className="fixed inset-0 z-[45] flex flex-col bg-night text-white" role="dialog" aria-label="Navigation view">
      {/* Top banner: what's on the road ahead, or the destination */}
      <div className="z-[2] flex items-center gap-3 bg-emerald-700 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] shadow-lg">
        {ahead ? (
          <>
            <span className="text-4xl">{PLACE_KINDS[ahead.place.kind].icon}</span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-3xl font-extrabold leading-none">{formatDistance(ahead.km)}</p>
              <p className="truncate text-sm font-bold text-white/85">
                {PLACE_KINDS[ahead.place.kind].label} ahead{ahead.place.name ? ` · ${ahead.place.name}` : ""}
              </p>
            </div>
          </>
        ) : destKm != null ? (
          <>
            <span className="text-4xl">🏁</span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-3xl font-extrabold leading-none">{formatDistance(destKm)}</p>
              <p className="truncate text-sm font-bold text-white/85">to {destination.name}</p>
            </div>
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-extrabold">🧭 Road ahead is clear</p>
            <p className="text-xs text-white/75">
              {status === "loading"
                ? "Loading places around you…"
                : status === "error"
                  ? "Couldn't load nearby places yet, retrying…"
                  : "Warnings for signals, speed breakers and crossings appear here."}
            </p>
          </div>
        )}
        <button
          onClick={onClose}
          className="flex-shrink-0 rounded-full bg-black/25 px-3 py-2 text-sm font-bold"
          aria-label="Exit navigation view"
        >
          ✕ Exit
        </button>
      </div>

      <div className="relative flex-1">
        <div ref={containerRef} className="nav-map absolute inset-0" />

        {/* Layer switches */}
        <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-2">
          <button
            onClick={() => setShowLayers((s) => !s)}
            className="rounded-full bg-night/90 px-3 py-2 text-sm font-bold shadow-lg"
            aria-expanded={showLayers}
          >
            🗂️ Show on map
          </button>
          {showLayers && (
            <div className="w-52 space-y-1 rounded-2xl bg-night/95 p-2 shadow-lg">
              {[...PLACE_GROUPS, ...(TRAFFIC_KEY ? [{ key: "traffic", label: "🚗 Live traffic" }] : [])].map((g) => (
                <label key={g.key} className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-sm">
                  <span>{g.label}</span>
                  <input
                    type="checkbox"
                    checked={!!groups[g.key]}
                    onChange={(e) => setGroups((cur) => ({ ...cur, [g.key]: e.target.checked }))}
                  />
                </label>
              ))}
              {!TRAFFIC_KEY && (
                <p className="px-2 pt-1 text-[11px] text-white/60">Live traffic needs a traffic map key from the organisers.</p>
              )}
            </div>
          )}
        </div>

        {!follow && position && (
          <button
            onClick={() => setFollow(true)}
            className="absolute bottom-4 left-3 z-[500] rounded-full bg-sky-500 px-4 py-2 font-bold shadow-lg"
          >
            📍 Re-centre
          </button>
        )}

        {/* Nearest help */}
        <div className="absolute left-3 top-3 z-[500] flex flex-col gap-1.5">
          {help.map((h) =>
            h.near ? (
              <button
                key={h.key}
                onClick={() => showPlace(h.near.place)}
                className="rounded-full bg-night/90 px-3 py-1.5 text-left text-xs font-bold shadow-lg"
                title={`Nearest ${h.label.toLowerCase()}`}
              >
                {h.icon} {formatDistance(h.near.km)}
              </button>
            ) : null
          )}
        </div>
      </div>

      {/* Bottom panel: ride numbers and controls */}
      <div className="z-[2] bg-night px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_20px_rgba(0,0,0,0.35)]">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-5xl font-extrabold leading-none">
              {tracking && !stoppedLabel ? speedKmh.toFixed(0) : "0"}
              <span className="ml-1 text-base font-bold text-white/60">km/h</span>
            </p>
            {stoppedLabel && <p className="mt-1 text-xs font-bold text-amber-300">⏸ {stoppedLabel}</p>}
          </div>
          <div className="grid grid-cols-3 gap-3 text-right">
            <div>
              <p className="font-display text-xl font-extrabold">{distanceKm.toFixed(2)}</p>
              <p className="text-[10px] font-bold uppercase text-white/55">km</p>
            </div>
            <div>
              <p className="font-display text-xl font-extrabold">{formatDuration(elapsedSeconds)}</p>
              <p className="text-[10px] font-bold uppercase text-white/55">time</p>
            </div>
            <div>
              <p className="font-display text-xl font-extrabold">{avgKmh.toFixed(1)}</p>
              <p className="text-[10px] font-bold uppercase text-white/55">avg</p>
            </div>
          </div>
        </div>
        {tracking && (
          <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
            {paused ? (
              <button onClick={onResume} className="rounded-2xl bg-emerald-500 py-3 font-display text-lg font-bold">
                ▶️ Resume
              </button>
            ) : (
              <button onClick={onPause} className="rounded-2xl bg-amber-400 py-3 font-display text-lg font-bold text-ink">
                ⏸ Pause
              </button>
            )}
            <button onClick={onSos} className="rounded-2xl bg-red-600 px-5 py-3 font-display text-lg font-bold">
              🆘 SOS
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
