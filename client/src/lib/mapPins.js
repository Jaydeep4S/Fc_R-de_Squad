import L from "leaflet";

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
