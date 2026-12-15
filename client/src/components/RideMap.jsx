import { memo, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addDestinationPin, addRouteTime, addSosPin, escapeHtml, rankLine, riderPinIcon, syncRiderMarkers } from "../lib/mapPins.js";
import { isRiding, riderStatus, squadState } from "../lib/squadStatus.js";
import { formatRelativeTime } from "../lib/rideMath.js";
import { labelSpot } from "../lib/routeProgress.js";
import { isBreakPoint, isEstimatedPoint } from "../lib/rideMath.js";

const START_STYLE = { radius: 7, color: "#0f172a", weight: 2, fillColor: "#10b981", fillOpacity: 1 };
const END_STYLE = { radius: 7, color: "#0f172a", weight: 2, fillColor: "#ef4444", fillOpacity: 1 };

const OLD_FIX_MS = 2 * 60 * 1000; // after this, our own pin says how old it is
const NOBODY = [];
const NO_RANKS = new Map();

// `me` ({ lat, lng, accuracy, at, name }) is this phone's own position and `squad`
// the other riders, shown on the rider's own ride map. The map follows
// `me` until the rider moves it; "My location" follows again. `focus`
// ({ lat, lng }) moves the map to a spot. `ranks` (Map riderId -> { rank, km })
// puts everyone's place today on their pin; `myId` finds ours in it. Tapping a
// rider calls `onPickRider(row)`; `directions` (useDirections) is the way to
// one: routes to choose from (`onPickRoute(index)`), then the one followed.
function RideMap({
  points = [],
  height = 260,
  live = false,
  destination = null,
  sosSpots = [],
  me = null,
  squad = NOBODY,
  ranks = NO_RANKS,
  myId = null,
  focus = null,
  directions = null,
  onPickRider = null,
  onPickRoute = null,
  zoomButtons = true,
  onLocate = null,
  onFullScreen = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const destLayerRef = useRef(null);
  const sosLayerRef = useRef(null);
  const squadLayerRef = useRef(null);
  const meLayerRef = useRef(null);
  const wayLayerRef = useRef(null);
  const framedWayRef = useRef(null);
  const squadMarkersRef = useRef(new Map());
  const meFacingRef = useRef({ left: false, lng: null });
  const followRef = useRef(true);
  const framedMeRef = useRef(false);
  const [following, setFollowingState] = useState(true);
  const [tick, setTick] = useState(0);

  function setFollowing(on) {
    followRef.current = on;
    setFollowingState(on);
  }

  // Keeps "seen 5 min ago" and the pin colours right while nothing changes.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // Canvas draws long routes much faster than SVG.
    const map = L.map(containerRef.current, { attributionControl: false, preferCanvas: true });
    map.setView([20.5937, 78.9629], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    wayLayerRef.current = L.layerGroup().addTo(map);
    destLayerRef.current = L.layerGroup().addTo(map);
    sosLayerRef.current = L.layerGroup().addTo(map);
    squadLayerRef.current = L.layerGroup().addTo(map);
    meLayerRef.current = L.layerGroup().addTo(map);
    map.on("dragstart", () => setFollowing(false));
    mapRef.current = map;
    // Going to or from full screen changes the map's size.
    const resized = new ResizeObserver(() => map.invalidateSize());
    resized.observe(containerRef.current);

    return () => {
      resized.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // A new ride follows the rider again.
  useEffect(() => {
    if (live) setFollowing(true);
  }, [live]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (points.length === 0) {
      // Nothing ridden yet: show the destination if there is one.
      if (destination && !framedMeRef.current) map.setView([destination.lat, destination.lng], 13);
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
    let start = 0; // index in `points` where this stretch begins
    tracked.forEach((stretch) => {
      let current = [];
      const first = start;
      start += stretch.length;
      stretch.forEach((ll, j) => {
        const p = points[first + j];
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

    if (live && me) {
      // Following our own dot, below.
    } else if (live) {
      map.setView(latLngs[latLngs.length - 1], Math.max(map.getZoom(), 16));
    } else if (latLngs.length > 1) {
      // A finished ride: show all of it.
      map.fitBounds(line.getBounds(), { padding: [24, 24], maxZoom: 17 });
      setFollowing(false);
    } else {
      map.setView(latLngs[0], 16);
    }
    // `me` has its own effect; this one redraws the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, live, destination]);

  useEffect(() => {
    const layer = squadLayerRef.current;
    if (!layer) return;
    syncRiderMarkers(layer, squadMarkersRef.current, squad, (r, facingLeft) => {
      const status = riderStatus(r);
      const rank = ranks.get(r.riderId);
      return {
        icon: riderPinIcon({ name: r.name, color: status.color, rank: rank?.rank, riding: isRiding(r), facingLeft }),
        // Active riders on top of inactive ones, better ranked higher.
        zIndexOffset: ({ live: 400, lost: 200 }[squadState(r)] ?? 0) + (rank ? 100 - Math.min(rank.rank, 99) : 0),
        title: r.name,
        tooltip: `<b>${escapeHtml(r.name)}</b><br>${escapeHtml(status.label)}${rankLine(rank)}`,
        onClick: () => onPickRider?.(r),
      };
    });
  }, [squad, ranks, tick, onPickRider]);

  // The way to another rider. Choosing: every route with its time, the picked
  // one dark on top, all of it in view. Going: the one route, with the map
  // following us. Without a road route, a dashed straight line. The view is
  // set when one of these begins and is then the rider's to move.
  const wayTo = directions?.targetId ?? null;
  useEffect(() => {
    const map = mapRef.current;
    const layer = wayLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!directions) {
      framedWayRef.current = null;
      return;
    }
    const { line, straight, loading, going, routes, picked } = directions;
    if (straight) {
      L.polyline(line, { color: "#2563eb", weight: 4, dashArray: "4 10", interactive: false }).addTo(layer);
    } else {
      if (!going) {
        const others = routes.map((r, i) => ({ r, i })).filter(({ i }) => i !== picked);
        for (const { r, i } of others) {
          const pick = () => onPickRoute?.(i);
          L.polyline(r.line, { color: "#4f5bd5", weight: 9 }).on("click", pick).addTo(layer);
          L.polyline(r.line, { color: "#b4c5fb", weight: 6 }).on("click", pick).addTo(layer);
        }
      }
      L.polyline(line, { color: "#1e1b9b", weight: 10, interactive: false }).addTo(layer);
      L.polyline(line, { color: "#3b2ff5", weight: 7, interactive: false }).addTo(layer);
      if (!going) {
        routes.forEach((r, i) => {
          const rest = routes.filter((_, j) => j !== i).map((o) => o.line);
          addRouteTime(layer, labelSpot(r.line, rest), r.minutes, i === picked, () => onPickRoute?.(i));
        });
      }
    }
    if (loading) return;
    const frame = `${wayTo}:${going ? "going" : "choosing"}:${straight ? "straight" : going ? "road" : routes.length}`;
    if (framedWayRef.current === frame) return;
    framedWayRef.current = frame;
    if (going) {
      map.setView(line[0], Math.max(map.getZoom(), 17));
      setFollowing(true);
    } else {
      setFollowing(false);
      map.fitBounds(straight ? line : routes.flatMap((r) => r.line), { paddingTopLeft: [36, 130], paddingBottomRight: [36, 60], maxZoom: 17 });
    }
  }, [directions, wayTo, onPickRoute]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = meLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!me) return;
    const spot = [me.lat, me.lng];
    const old = Date.now() - me.at > OLD_FIX_MS;
    const color = live ? "#10b981" : "#94a3b8"; // riding or not, like everyone else's pin
    // Face the way we're heading, once we've moved enough to tell.
    const facing = meFacingRef.current;
    if (facing.lng == null) facing.lng = me.lng;
    else if (Math.abs(me.lng - facing.lng) > 0.00003) {
      facing.left = me.lng < facing.lng;
      facing.lng = me.lng;
    }
    if (!old && me.accuracy > 15) {
      L.circle(spot, { radius: me.accuracy, color: "#2563eb", weight: 1, opacity: 0.4, fillOpacity: 0.12, interactive: false }).addTo(layer);
    }
    L.marker(spot, {
      icon: riderPinIcon({ name: me.name || "You", color, rank: ranks.get(myId)?.rank, riding: live, selected: true, facingLeft: facing.left }),
      zIndexOffset: 1500,
      title: "You",
    })
      .bindTooltip(old ? `You · ${formatRelativeTime(new Date(me.at).toISOString())}` : "You", { direction: "top", permanent: true, className: "me-label" })
      .addTo(layer);
    if (followRef.current) {
      map.setView(spot, framedMeRef.current ? map.getZoom() : 16);
      framedMeRef.current = true;
    }
  }, [me, live, tick, following, ranks, myId]);

  useEffect(() => {
    const control = mapRef.current?.zoomControl;
    if (control) control.getContainer().style.display = zoomButtons ? "" : "none";
  }, [zoomButtons]);

  useEffect(() => {
    if (!focus || !mapRef.current) return;
    setFollowing(false);
    mapRef.current.setView([focus.lat, focus.lng], Math.max(mapRef.current.getZoom(), 14));
  }, [focus]);

  function showEveryone() {
    const spots = [...squad, ...(me ? [me] : [])].map((s) => [s.lat, s.lng]);
    if (!spots.length) return;
    setFollowing(false);
    mapRef.current.fitBounds(spots, { paddingTopLeft: [36, 48], paddingBottomRight: [36, 60], maxZoom: 16 });
  }

  function showMe() {
    if (!me) return onLocate?.();
    mapRef.current.setView([me.lat, me.lng], Math.max(mapRef.current.getZoom(), 16));
    setFollowing(true);
  }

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

  const mapBox = <div ref={containerRef} style={{ height }} className="w-full rounded-2xl" />;
  if (!onLocate) return mapBox;
  const button = "rounded-full px-3 py-2 text-xs font-bold shadow-card";
  return (
    <div className="relative isolate" style={{ height }}>
      {mapBox}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-[1000] flex justify-end gap-2">
        {onFullScreen && (
          <button type="button" onClick={onFullScreen} className={`pointer-events-auto ${button} mr-auto bg-white text-ink`}>
            ⛶ Full screen
          </button>
        )}
        {squad.length > 0 && (
          <button type="button" onClick={showEveryone} className={`pointer-events-auto ${button} bg-white text-ink`}>
            👥 Show riders
          </button>
        )}
        {!(me && following) && (
          <button type="button" onClick={showMe} className={`pointer-events-auto ${button} bg-blue-600 text-white`}>
            📍 {me ? "My location" : "Show my location"}
          </button>
        )}
      </div>
    </div>
  );
}

export default memo(RideMap);
