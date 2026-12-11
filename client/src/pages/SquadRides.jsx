import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Avatar from "../components/Avatar.jsx";
import Hero from "../components/Hero.jsx";
import RideReactions from "../components/RideReactions.jsx";
import { getMyRiderId } from "../lib/myRider.js";
import { formatDuration } from "../lib/rideMath.js";

// The squad's latest rides, to give kudos and likes.
export default function SquadRides() {
  const [rides, setRides] = useState(null);
  const [error, setError] = useState("");
  const myId = getMyRiderId();

  useEffect(() => {
    let alive = true;
    api
      .getRideFeed()
      .then((data) => alive && setRides(data))
      .catch((err) => alive && setError(err instanceof TypeError ? "No internet. Open this page again when you're online." : err.message));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div>
      <Hero eyebrow="SQUAD RIDES" title="Cheer your squad 👏" subtitle="The latest rides. Give a kudos or a like." />
      <div className="mx-auto max-w-xl space-y-3 px-4 py-6">
        {!rides && !error && <p className="text-center text-muted">Loading rides…</p>}
        {error && <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}
        {!myId && (
          <p className="rounded-2xl bg-primary/10 p-3 text-center text-sm font-bold text-primary">
            <Link to="/rides" className="underline">Open your tracker</Link> once on this phone to give kudos.
          </p>
        )}
        {rides?.length === 0 && <p className="card p-6 text-center text-sm text-muted">No rides yet.</p>}
        {rides?.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex items-center gap-3">
              <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={10} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-bold text-ink">
                  {r.name}
                  {r.riderId === myId && <span className="ml-1 text-xs font-extrabold text-primary">(you)</span>}
                </p>
                <p className="text-xs text-muted">
                  {new Date(r.startedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-sm font-extrabold text-primary">{r.distanceKm.toFixed(2)} km</p>
                <p className="text-xs text-muted">
                  {formatDuration(r.durationSeconds)} · {r.avgSpeedKmh.toFixed(1)} km/h
                </p>
              </div>
            </div>
            {r.flagged && <p className="mt-2 text-xs font-bold text-red-600">🚩 Waiting for an admin's check</p>}
            <div className="mt-3">
              <RideReactions rideId={r.id} ownerId={r.riderId} reactions={r.reactions} myId={myId} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
