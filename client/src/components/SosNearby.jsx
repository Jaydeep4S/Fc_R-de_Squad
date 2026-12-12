import { memo, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api.js";
import { formatRelativeTime, haversineKm } from "../lib/rideMath.js";
import { notifySosSpot } from "../lib/nativeApp.js";
import { chime } from "../lib/siren.js";

export const SOS_NEAR_KM = 0.3;
// Having gone this far from a spot, coming back to it is reaching it again.
const SOS_LEFT_KM = 0.5;
const TOLD_KEY = "fc_sos_told";

function loadTold() {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(TOLD_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function distanceLabel(km) {
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
}

// When the rider reaches a spot where a squad mate raised an SOS, say so, even
// if they missed or silenced the alarm: once as a pop-up (with a buzz, a chime
// and, in the app, a notification), and on the page for as long as they're there.
function SosNearby({ spots, position, riderId }) {
  const [callingId, setCallingId] = useState(null);
  const [callError, setCallError] = useState("");

  const [popupIds, setPopupIds] = useState([]);

  const others = position
    ? spots
        .filter((s) => s.riderId !== riderId)
        .map((s) => ({ ...s, km: haversineKm(position, [s.lat, s.lng]) }))
    : [];
  const nearby = others.filter((s) => s.km <= SOS_NEAR_KM).sort((a, b) => b.active - a.active || a.km - b.km);
  const popup = nearby.filter((s) => popupIds.includes(s.id)); // closes once they ride on

  const reachedKey = nearby.map((s) => s.id).join(",");
  const leftKey = others.filter((s) => s.km > SOS_LEFT_KM).map((s) => s.id).join(",");
  useEffect(() => {
    if (!reachedKey && !leftKey) return;
    const told = loadTold();
    const before = told.size;
    const forgotten = leftKey.split(",").filter((id) => told.delete(id));
    const fresh = nearby.filter((s) => !told.has(s.id));
    if (fresh.length === 0 && forgotten.length === 0) return;
    fresh.forEach((s) => told.add(s.id));
    if (told.size !== before || fresh.length > 0) {
      try {
        sessionStorage.setItem(TOLD_KEY, JSON.stringify([...told]));
      } catch {
        // storage unavailable: may be told again
      }
    }
    if (fresh.length === 0) return;
    setPopupIds((cur) => [...cur, ...fresh.map((s) => s.id)]);
    navigator.vibrate?.([400, 200, 400, 200, 400]);
    chime();
    for (const s of fresh) notifySosSpot(spotTitle(s), `${spotText(s)}${s.message ? ` ${s.message}` : ""}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachedKey, leftKey]);

  async function call(spot) {
    setCallingId(spot.id);
    setCallError("");
    try {
      const { mobileNumber } = await api.callRider(spot.riderId, riderId);
      window.location.href = `tel:${mobileNumber}`;
    } catch (err) {
      setCallError(err.message);
    } finally {
      setCallingId(null);
    }
  }

  if (nearby.length === 0) return null;

  const card = (s) => (
    <SpotCard key={s.id} spot={s} calling={callingId === s.id} onCall={() => call(s)} />
  );
  const errorLine = callError && (
    <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{callError}</p>
  );

  return (
    <>
      <div className="space-y-3" role="status">
        {nearby.map(card)}
        {errorLine}
      </div>
      {popup.length > 0 &&
        createPortal(
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-night/60 p-4" role="alertdialog" aria-label="You've reached an SOS spot">
            <div className="max-h-full w-full max-w-md space-y-3 overflow-y-auto">
              {popup.map(card)}
              {errorLine}
              <button type="button" onClick={() => setPopupIds([])} className="btn-primary w-full py-3 text-lg">
                OK
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

const spotTitle = (s) => (s.active ? "🆘 Someone needed help right here" : "ℹ️ Something happened here earlier");
const spotText = (s) =>
  `${s.riderName}${s.bibNumber ? ` #${s.bibNumber}` : ""} raised an SOS ${formatRelativeTime(s.createdAt)}${
    s.active ? ", and it isn't resolved yet." : ". It has since been resolved."
  }`;

function SpotCard({ spot: s, calling, onCall }) {
  return (
    <div className={`card border-2 p-5 ${s.active ? "border-red-500 bg-red-50" : "border-slate-200"}`}>
      <p className={`font-display text-base font-extrabold ${s.active ? "text-red-700" : "text-ink"}`}>{spotTitle(s)}</p>
      <p className="mt-1 text-sm text-ink">{spotText(s)}</p>
      {s.message && <p className={`mt-1 font-display font-bold ${s.active ? "text-red-800" : "text-muted"}`}>{s.message}</p>}
      <p className="mt-1 text-xs font-bold text-muted">📍 {distanceLabel(s.km)}</p>

      {s.active && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost py-2.5 text-center text-sm"
          >
            🧭 Go to the spot
          </a>
          <button
            onClick={onCall}
            disabled={calling}
            className="rounded-2xl bg-red-600 px-4 py-2.5 font-display text-sm font-bold text-white disabled:opacity-60"
          >
            📞 Call {s.riderName.split(" ")[0]}
          </button>
        </div>
      )}
    </div>
  );
}

export default memo(SosNearby);
