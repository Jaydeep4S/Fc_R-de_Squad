import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addDestinationPin, addSosPin } from "../lib/mapPins.js";
import { isBreakPoint, isEstimatedPoint } from "../lib/rideMath.js";

const START_STYLE = { radius: 7, color: "#0f172a", weight: 2, fillColor: "#10b981", fillOpacity: 1 };
const END_STYLE = { radius: 7, color: "#0f172a", weight: 2, fillColor: "#ef4444", fillOpacity: 1 };

// Index in `points` where stretch `s` starts.
function stretchStart(stretches, s) {
  let n = 0;
  for (let k = 0; k < s; k++) n += stretches[k].length;
  return n;
}

export default function RideMap({ points = [], height = 260, live = false, destination = null, sosSpots = [] }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const destLayerRef = useRef(null);
  const sosLayerRef = useRef(null);

  useEffect(() => {
    const map = L.map(containerRef.current, { attributionControl: false });
    map.setView([20.5937, 78.9629], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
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
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (points.length === 0) {
      // Nothing ridden yet: show the destination if there is one.
      if (destination) map.setView([destination.lat, destination.lng], 13);
      return;
    }

    // Points may carry a trailing timestamp ([lat, lng, epochMs]) for speed
    // analysis — Leaflet only wants [lat, lng] pairs.
    const latLngs = points.map(([lat, lng]) => [lat, lng]);
    // A pause splits the route: don't draw a line across where the rider
    // went while paused. Road filled in where GPS was lost (screen off) is
    // drawn dotted.
    const tracked = [[]];
    const filled = [];
    points.forEach((p, i) => {
      if (i > 0 && isBreakPoint(p)) tracked.push([]);
      tracked[tracked.length - 1].push(latLngs[i]);
      const prev = points[i - 1];
      if (i > 0 && !isBreakPoint(p) && (isEstimatedPoint(p) || isEstimatedPoint(prev))) {
        if (!isEstimatedPoint(prev)) filled.push([latLngs[i - 1]]);
        filled[filled.length - 1].push(latLngs[i]);
      }
    });
    // The tracked line skips the filled-in stretches.
    const trackedOnly = [];
    tracked.forEach((stretch, s) => {
      let current = [];
      stretch.forEach((ll, j) => {
        const p = points[stretchStart(tracked, s) + j];
        if (isEstimatedPoint(p)) {
          if (current.length > 1) trackedOnly.push(current);
          current = [];
        } else {
          current.push(ll);
        }
      });
      if (current.length) trackedOnly.push(current);
    });

    const line = L.polyline(tracked, { opacity: 0 }).addTo(layer); // for fitting the view
    L.polyline(trackedOnly, { color: "#0D9488", weight: 4 }).addTo(layer);
    if (filled.length) {
      L.polyline(filled, { color: "#0D9488", weight: 4, dashArray: "2 8", lineCap: "round" })
        .bindTooltip("GPS lost here (screen off): road filled in")
        .addTo(layer);
    }
    L.circleMarker(latLngs[0], START_STYLE).addTo(layer);
    if (!live && latLngs.length > 1) {
      L.circleMarker(latLngs[latLngs.length - 1], END_STYLE).addTo(layer);
    }

    if (live) {
      map.setView(latLngs[latLngs.length - 1], Math.max(map.getZoom(), 16));
    } else if (latLngs.length > 1) {
      map.fitBounds(line.getBounds(), { padding: [24, 24], maxZoom: 17 });
    } else {
      map.setView(latLngs[0], 16);
    }
  }, [points, live, destination]);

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

  return <div ref={containerRef} style={{ height }} className="w-full rounded-2xl" />;
}
