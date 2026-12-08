import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import Avatar from "./Avatar.jsx";
import LiveMap, { RiderLegend } from "./LiveMap.jsx";
import { formatDuration, formatRelativeTime } from "../lib/rideMath.js";

const POLL_MS = 20000;
const FIVE_MIN = 5 * 60 * 1000;

function directionsUrl(r) {
  return `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`;
}

function RiderRow({ r, rank, isMe, selected, onSelect, onCall, calling }) {
  const live = r.recordedAt && !r.fromLastRide && Date.now() - new Date(r.recordedAt).getTime() < FIVE_MIN;
  return (
    <div
      className={`flex items-center gap-2 rounded-2xl p-2.5 transition ${
        isMe ? "bg-primary/10" : selected ? "bg-surface ring-2 ring-primary" : "bg-surface/60"
      }`}
    >
      {rank != null && (
        <span className="w-6 flex-shrink-0 text-center font-display text-sm font-extrabold text-muted">
          {["🥇", "🥈", "🥉"][rank - 1] || `#${rank}`}
        </span>
      )}
      <button onClick={() => onSelect(r.riderId)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={10} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-display text-sm font-bold text-ink">
              {r.name}
              {isMe && <span className="ml-1 text-xs font-extrabold text-primary">(you)</span>}
            </span>
            {r.onRoad && (
              <span className="flex-shrink-0 font-display text-sm font-extrabold text-primary">
                {r.rideKm.toFixed(1)} km
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
            <span
              className={`h-2 w-2 flex-shrink-0 rounded-full ${
                live ? "bg-emerald-500" : r.onRoad ? "bg-amber-500" : "bg-slate-400"
              }`}
            />
            <span className="truncate">
              {r.bibNumber ? `#${r.bibNumber} · ` : ""}
              {r.onRoad
                ? `${formatDuration(r.rideSeconds)} · ${r.rideAvgKmh.toFixed(1)} km/h`
                : r.recordedAt
                  ? `${r.fromLastRide ? "last ride ended" : "seen"} ${formatRelativeTime(r.recordedAt)}`
                  : "no location yet"}
            </span>
          </span>
        </span>
      </button>
      {!isMe && (
        <div className="flex flex-shrink-0 gap-1">
          {r.lat != null && (
          <a
            href={directionsUrl(r)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Directions to ${r.name}`}
            title="Directions"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-base shadow-card"
          >
            🧭
          </a>
          )}
          <button
            onClick={() => onCall(r)}
            disabled={calling}
            aria-label={`Call ${r.name}`}
            title="Call"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-base disabled:opacity-60"
          >
            📞
          </button>
        </div>
      )}
    </div>
  );
}

// Every approved rider's position and the distance of their current ride,
// ranked furthest first, so the squad can find and help each other.
export default function SquadLive({ riderId, destination = null, sosSpots = [] }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(riderId);
  const [callingId, setCallingId] = useState(null);
  const [showOthers, setShowOthers] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .getSquadLive(riderId)
        .then((data) => {
          if (!alive) return;
          setRows(data);
          setError("");
        })
        .catch((err) => alive && !(err instanceof TypeError) && setError(err.message));
    load();
    const interval = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [riderId]);

  const select = useCallback((id) => setSelectedId(id), []);

  async function call(r) {
    setCallingId(r.riderId);
    setError("");
    try {
      const { mobileNumber } = await api.callRider(r.riderId, riderId);
      window.location.href = `tel:${mobileNumber}`;
    } catch (err) {
      setError(err.message);
    } finally {
      setCallingId(null);
    }
  }

  if (rows === null) {
    return error ? <p className="text-center text-sm text-muted">{error}</p> : null;
  }

  const onRoad = rows.filter((r) => r.onRoad);
  const others = rows.filter((r) => !r.onRoad); // last known spot, or no location yet
  const located = rows.filter((r) => r.lat != null);

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="font-display text-base font-extrabold text-ink">🛰️ Squad live</p>
        <p className="text-xs text-muted">
          {onRoad.length} riding · {others.length} not riding · updates every 20s
        </p>
      </div>

      {located.length > 0 || destination || sosSpots.length > 0 ? (
        <>
          <LiveMap
            riders={located}
            selectedId={selectedId}
            onSelectRider={select}
            destination={destination}
            sosSpots={sosSpots}
            height={260}
          />
          <RiderLegend />
        </>
      ) : (
        <p className="rounded-2xl bg-surface p-4 text-center text-sm text-muted">
          Nobody's sharing a location yet. Riders appear here once they start a ride.
        </p>
      )}

      {error && <p className="mt-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      {onRoad.length > 0 && (
        <>
          <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-muted">
            Riding now · most km this ride first
          </p>
          <div className="space-y-2">
            {onRoad.map((r, i) => (
              <RiderRow
                key={r.riderId}
                r={r}
                rank={i + 1}
                isMe={r.riderId === riderId}
                selected={r.riderId === selectedId}
                onSelect={select}
                onCall={call}
                calling={callingId === r.riderId}
              />
            ))}
          </div>
        </>
      )}

      {others.length > 0 && (
        <div className="mt-4">
          <button onClick={() => setShowOthers((s) => !s)} className="text-xs font-bold uppercase tracking-wide text-muted">
            {showOthers ? "▲" : "▼"} Not riding now ({others.length})
          </button>
          {showOthers && (
            <div className="mt-2 space-y-2">
              {others.map((r) => (
                <RiderRow
                  key={r.riderId}
                  r={r}
                  isMe={r.riderId === riderId}
                  selected={r.riderId === selectedId}
                  onSelect={select}
                  onCall={call}
                  calling={callingId === r.riderId}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
