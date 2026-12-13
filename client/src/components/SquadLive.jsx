import { memo, useCallback, useState } from "react";
import { api } from "../api.js";
import Avatar from "./Avatar.jsx";
import { formatDuration, formatRelativeTime } from "../lib/rideMath.js";
import { isRiding, riderStatus, squadState } from "../lib/squadStatus.js";
import { medalFor } from "../lib/medals.js";

const NO_RANKS = new Map();

// Best placed today first; riders with no km today after them, as they were.
function byRank(rows, ranks) {
  return [...rows].sort((a, b) => (ranks.get(a.riderId)?.rank ?? Infinity) - (ranks.get(b.riderId)?.rank ?? Infinity));
}

function directionsUrl(r) {
  return `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`;
}

function RiderRow({ r, rank, isMe, selected, onSelect, onCall, calling }) {
  const state = squadState(r);
  const riding = isRiding(r);
  const medal = medalFor(rank?.rank);
  return (
    <div
      className={`flex items-center gap-2 rounded-2xl p-2.5 transition ${
        selected && !isMe ? "bg-surface ring-2 ring-primary" : medal ? medal.row : isMe ? "bg-primary/10" : "bg-surface/60"
      }`}
    >
      <span
        title={rank ? `${medal ? `${medal.name}: ` : ""}#${rank.rank} ${rank.race ? "in the race" : "today"}` : "No km yet"}
        className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full font-display text-xs font-extrabold ${
          medal ? medal.badge : rank ? "bg-night text-white" : "bg-surface text-muted"
        }`}
      >
        {medal ? medal.emoji : rank ? rank.rank : "–"}
      </span>
      <button onClick={() => onSelect(r.riderId)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={10} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-display text-sm font-bold text-ink">
              {r.name}
              {isMe && <span className="ml-1 text-xs font-extrabold text-primary">(you)</span>}
            </span>
            {rank && (
              <span className="flex-shrink-0 font-display text-sm font-extrabold text-primary" title={rank.race ? "Km in the race" : "Km today"}>
                {rank.km.toFixed(1)} km
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
            <span
              className={`h-2 w-2 flex-shrink-0 rounded-full ${
                riderStatus(r).dot
              }`}
            />
            <span className="truncate">
              {r.bibNumber ? `#${r.bibNumber} · ` : ""}
              {state === "lost"
                ? `No internet · seen ${formatRelativeTime(r.recordedAt)}`
                : riding
                ? `this ride ${r.rideKm.toFixed(1)} km · ${formatDuration(r.rideSeconds)} · ${r.rideAvgKmh.toFixed(1)} km/h`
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

// Every approved rider, listed by today's performance (km today, ride in
// progress included; `ranks` from useTodayRanks), so the squad can find and
// help each other. They're on the ride map above; tapping one shows them
// there (`onPick(row)`).
export default memo(function SquadLive({ riderId, squad, ranks = NO_RANKS, onPick }) {
  const { rows, offline, updatedAt } = squad;
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(riderId);
  const [callingId, setCallingId] = useState(null);
  const [showOthers, setShowOthers] = useState(false);

  const select = useCallback(
    (id) => {
      setSelectedId(id);
      const row = rows?.find((r) => r.riderId === id);
      if (row) onPick?.(row);
    },
    [rows, onPick]
  );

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

  if (!rows) {
    return squad.error ? <p className="text-center text-sm text-muted">{squad.error}</p> : null;
  }

  const onRoad = byRank(rows.filter(isRiding), ranks);
  const raceOn = [...ranks.values()].some((r) => r.race);
  const others = byRank(rows.filter((r) => !isRiding(r)), ranks); // last known spot, or no location yet

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="font-display text-base font-extrabold text-ink">🛰️ Squad live</p>
        <p className="text-xs text-muted">
          {onRoad.length} riding · {others.length} not riding · {offline ? `no internet, from ${formatRelativeTime(updatedAt)}` : "updates every 15s"}
        </p>
      </div>

      {rows.length === 0 && (
        <p className="rounded-2xl bg-surface p-4 text-center text-sm text-muted">
          No squad mates yet.
        </p>
      )}

      {error && <p className="mt-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      {onRoad.length > 0 && (
        <>
          <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-muted">
            Riding now · {raceOn ? "best in the race first" : "best performance today first"}
          </p>
          <div className="space-y-2">
            {onRoad.map((r) => (
              <RiderRow
                key={r.riderId}
                r={r}
                rank={ranks.get(r.riderId)}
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
                  rank={ranks.get(r.riderId)}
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
});
