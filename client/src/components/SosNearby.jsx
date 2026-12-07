import { useEffect, useState } from "react";
import { api } from "../api.js";
import { formatRelativeTime, haversineKm } from "../lib/rideMath.js";

export const SOS_NEAR_KM = 0.3;
const BUZZED_KEY = "fc_sos_buzzed";

function loadBuzzed() {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(BUZZED_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function distanceLabel(km) {
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
}

// When the rider reaches a spot where a squad mate raised an SOS, say so, even
// if they missed or silenced the alarm. Unresolved spots buzz the phone once.
export default function SosNearby({ spots, position, riderId }) {
  const [callingId, setCallingId] = useState(null);
  const [callError, setCallError] = useState("");

  const nearby = position
    ? spots
        .filter((s) => s.riderId !== riderId)
        .map((s) => ({ ...s, km: haversineKm(position, [s.lat, s.lng]) }))
        .filter((s) => s.km <= SOS_NEAR_KM)
        .sort((a, b) => b.active - a.active || a.km - b.km)
    : [];

  const activeIds = nearby.filter((s) => s.active).map((s) => s.id).join(",");
  useEffect(() => {
    if (!activeIds) return;
    const buzzed = loadBuzzed();
    const fresh = activeIds.split(",").filter((id) => !buzzed.has(id));
    if (fresh.length === 0) return;
    navigator.vibrate?.([400, 200, 400, 200, 400]);
    fresh.forEach((id) => buzzed.add(id));
    try {
      sessionStorage.setItem(BUZZED_KEY, JSON.stringify([...buzzed]));
    } catch {
      // storage unavailable — may buzz again on the next check
    }
  }, [activeIds]);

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

  return (
    <div className="space-y-3" role="status">
      {nearby.map((s) => (
        <div
          key={s.id}
          className={`card border-2 p-5 ${s.active ? "border-red-500 bg-red-50" : "border-slate-200"}`}
        >
          <p className={`font-display text-base font-extrabold ${s.active ? "text-red-700" : "text-ink"}`}>
            {s.active ? "🆘 Someone needed help right here" : "ℹ️ Something happened here earlier"}
          </p>
          <p className="mt-1 text-sm text-ink">
            <span className="font-bold">
              {s.riderName}
              {s.bibNumber ? ` #${s.bibNumber}` : ""}
            </span>{" "}
            raised an SOS {formatRelativeTime(s.createdAt)}
            {s.active ? ", and it isn't resolved yet." : ". It has since been resolved."}
          </p>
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
                onClick={() => call(s)}
                disabled={callingId === s.id}
                className="rounded-2xl bg-red-600 px-4 py-2.5 font-display text-sm font-bold text-white disabled:opacity-60"
              >
                📞 Call {s.riderName.split(" ")[0]}
              </button>
            </div>
          )}
        </div>
      ))}
      {callError && <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{callError}</p>}
    </div>
  );
}
