import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { initials } from "./Avatar.jsx";
import { addDestinationPin, addSosPin, escapeHtml } from "../lib/mapPins.js";
import { formatRelativeTime } from "../lib/rideMath.js";

const FIVE_MIN = 5 * 60 * 1000;
const THIRTY_MIN = 30 * 60 * 1000;

// Green: riding now. Amber: riding, but no GPS for 5+ minutes.
// Grey: not riding; the pin is their last known spot.
export function riderStatus(r) {
  const age = Date.now() - new Date(r.recordedAt).getTime();
  if (!r.fromLastRide && age < FIVE_MIN) return { color: "#10b981", label: "Riding now" };
  if (!r.fromLastRide && age < THIRTY_MIN) return { color: "#f59e0b", label: `No GPS for ${Math.round(age / 60000)} min` };
  return { color: "#94a3b8", label: `Not riding · last seen ${formatRelativeTime(r.recordedAt)}` };
}

// Shown under a map: what the pin colours mean.
export function RiderLegend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold text-muted">
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Riding now</span>
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> No GPS 5+ min</span>
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Not riding (last known spot)</span>
    </div>
  );
}

// A round pin showing the rider's initials, coloured by how fresh their
// location is. The selected rider (or "you" on a rider's own map) is larger.
function riderIcon(r, color, isSelected) {
  const size = isSelected ? 38 : 30;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    tooltipAnchor: [0, -size / 2],
    html: `<div class="rider-pin${isSelected ? " rider-pin--selected" : ""}" style="background:${color};width:${size}px;height:${size}px">${escapeHtml(initials(r.name) || "?")}</div>`,
  });
}

export default function LiveMap({ riders, trail, selectedId, onSelectRider, destination = null, sosSpots = [], height = 420 }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const trailLayerRef = useRef(null);
  const destLayerRef = useRef(null);
  const sosLayerRef = useRef(null);
  const hasFitOnceRef = useRef(false);
  const hasFitDestRef = useRef(false);
  const framedSosRef = useRef(new Set());

  useEffect(() => {
    const map = L.map(containerRef.current, { attributionControl: false });
    map.setView([20.5937, 78.9629], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    trailLayerRef.current = L.layerGroup().addTo(map);
    destLayerRef.current = L.layerGroup().addTo(map);
    sosLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const trackedRiders = riders.filter((r) => r.lat != null && r.lng != null);

    const bounds = destination ? [[destination.lat, destination.lng]] : [];
    for (const r of trackedRiders) {
      const status = riderStatus(r);
      const color = status.color;
      const isSelected = r.riderId === selectedId;
      const marker = L.marker([r.lat, r.lng], {
        icon: riderIcon(r, color, isSelected),
        zIndexOffset: isSelected ? 1000 : r.onRoad ? 200 : 0, // riders on the road above idle ones
        title: r.name,
      }).addTo(layer);
      marker.bindTooltip(`<b>${escapeHtml(r.name)}</b><br>${escapeHtml(status.label)}`, { direction: "top" });
      marker.on("click", () => onSelectRider?.(r.riderId));
      bounds.push([r.lat, r.lng]);
    }

    const activeSos = sosSpots.filter((s) => s.active);
    for (const s of activeSos) bounds.push([s.lat, s.lng]);
    const newSos = activeSos.some((s) => !framedSosRef.current.has(s.id));

    // Frame everyone (plus the destination and open SOS spots) once, and again
    // the first time a destination or a new SOS shows up; otherwise leave the
    // view to the user.
    if (bounds.length > 0 && (!hasFitOnceRef.current || newSos || (destination && !hasFitDestRef.current))) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
      hasFitOnceRef.current = true;
      if (destination) hasFitDestRef.current = true;
      for (const s of activeSos) framedSosRef.current.add(s.id);
    }
  }, [riders, selectedId, onSelectRider, destination, sosSpots]);

  useEffect(() => {
    const layer = destLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (destination) addDestinationPin(layer, destination);
  }, [destination]);

  useEffect(() => {
    const layer = sosLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const spot of sosSpots) addSosPin(layer, spot);
  }, [sosSpots]);

  useEffect(() => {
    const layer = trailLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (trail && trail.length > 1) {
      L.polyline(trail, { color: "#0D9488", weight: 3, dashArray: "6 6" }).addTo(layer);
    }
  }, [trail]);

  return <div ref={containerRef} style={{ height }} className="w-full rounded-2xl" />;
}
