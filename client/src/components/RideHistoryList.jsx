import { memo, useState } from "react";
import { api } from "../api.js";
import RideMap from "./RideMap.jsx";
import StatBlock from "./StatBlock.jsx";
import Splits from "./Splits.jsx";
import RideReactions from "./RideReactions.jsx";
import { formatDuration, haversineKm, isEstimatedPoint } from "../lib/rideMath.js";

// Kilometres of `path` filled in along the road where GPS was lost.
function filledKm(path) {
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    if (isEstimatedPoint(path[i]) || isEstimatedPoint(path[i - 1])) km += haversineKm(path[i - 1], path[i]);
  }
  return km;
}

function RideRow({ ride, riderId }) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState(null);
  const [loading, setLoading] = useState(false);

  async function toggle() {
    if (!open && !path) {
      setLoading(true);
      try {
        const detail = await api.getRide(ride.id);
        setPath(detail.path);
      } catch {
        // silently ignore — row still shows stats without the map
      } finally {
        setLoading(false);
      }
    }
    setOpen((o) => !o);
  }

  return (
    <div className={`card overflow-hidden ${ride.flagged ? "ring-2 ring-red-400" : ""}`}>
      <button onClick={toggle} className="flex w-full items-center justify-between gap-3 p-4 text-left">
        <div>
          <p className="flex items-center gap-1.5 font-display text-sm font-bold text-ink">
            {ride.flagged && <span title="Flagged for review">🚩</span>}
            {new Date(ride.startedAt).toLocaleDateString(undefined, {
              weekday: "short",
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </p>
          <p className="text-xs text-muted">
            {new Date(ride.startedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            –{" "}
            {new Date(ride.endedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-right">
            <span className={`block font-display text-sm font-extrabold ${ride.flagged ? "text-red-500" : "text-primary"}`}>
              {ride.distanceKm.toFixed(2)} km
            </span>
            <span className="block text-xs text-muted">{ride.avgSpeedKmh.toFixed(1)} km/h avg</span>
          </span>
          <span className="text-muted">{open ? "▲" : "▼"}</span>
        </div>
      </button>
      {ride.reactions?.length > 0 && (
        <div className="px-4 pb-4">
          <RideReactions rideId={ride.id} ownerId={riderId} reactions={ride.reactions} myId={riderId} />
        </div>
      )}
      {open && (
        <div className="border-t border-surface p-4">
          {ride.flagged && (
            <p className="mb-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">
              🚩 {ride.flagReason}
            </p>
          )}
          {loading && <p className="text-center text-sm text-muted">Loading route…</p>}
          {!loading && path && <RideMap points={path} height={220} />}
          {!loading && path && path.some(isEstimatedPoint) && (
            <p className="mt-2 text-center text-xs text-muted">
              ┈ Dotted line: the phone lost GPS there (screen off), so {filledKm(path).toFixed(2)} km were filled in
              along the road.
            </p>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <StatBlock label="Distance" value={ride.distanceKm.toFixed(2)} unit="km" />
            <StatBlock label="Avg Speed" value={ride.avgSpeedKmh.toFixed(1)} unit="km/h" />
            <StatBlock label="Duration" value={formatDuration(ride.durationSeconds)} />
          </div>
          {!loading && path && (
            <div className="mt-4">
              <Splits path={path} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RideHistoryList({ rides, riderId = null, emptyMessage = "No practice rides logged yet." }) {
  if (rides.length === 0) {
    return (
      <div className="card p-6 text-center text-sm text-muted">{emptyMessage}</div>
    );
  }

  return (
    <div className="space-y-3">
      {rides.map((ride) => (
        <RideRow key={ride.id} ride={ride} riderId={riderId} />
      ))}
    </div>
  );
}

export default memo(RideHistoryList);
