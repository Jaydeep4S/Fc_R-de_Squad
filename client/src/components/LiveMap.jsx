import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addDestinationPin, addSosPin, escapeHtml, rankLine, riderPinIcon, syncRiderMarkers } from "../lib/mapPins.js";
import { isRiding, riderStatus } from "../lib/squadStatus.js";
import { useTodayRanks } from "../lib/useTodayRanks.js";

// Shown under a map: what the pin colours mean.
export function RiderLegend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold text-muted">
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Riding now</span>
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> No internet (last known spot)</span>
      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Not riding (last seen)</span>
      <span className="flex items-center gap-1">🚴 On a ride</span>
      <span className="flex items-center gap-1">🥇🥈🥉 Today's top 3 (number = rank by km today)</span>
    </div>
  );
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
  const markersRef = useRef(new Map());
  const ranks = useTodayRanks(riders);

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

    const trackedRiders = riders.filter((r) => r.lat != null && r.lng != null);
    const bounds = destination ? [[destination.lat, destination.lng]] : [];
    syncRiderMarkers(layer, markersRef.current, trackedRiders, (r, facingLeft) => {
      const status = riderStatus(r);
      const isSelected = r.riderId === selectedId;
      const rank = ranks.get(r.riderId);
      return {
        icon: riderPinIcon({ name: r.name, color: status.color, rank: rank?.rank, riding: isRiding(r), selected: isSelected, facingLeft }),
        // Selected on top, then riders on the road (better ranked higher), then idle ones.
        zIndexOffset: isSelected ? 1000 : (r.onRoad ? 200 : 0) + (rank ? 100 - Math.min(rank.rank, 99) : 0),
        title: r.name,
        tooltip: `<b>${escapeHtml(r.name)}</b><br>${escapeHtml(status.label)}${rankLine(rank)}`,
        onClick: () => onSelectRider?.(r.riderId),
      };
    });
    for (const r of trackedRiders) bounds.push([r.lat, r.lng]);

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
  }, [riders, ranks, selectedId, onSelectRider, destination, sosSpots]);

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
