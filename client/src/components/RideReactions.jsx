import { useState } from "react";
import { api } from "../api.js";

const KINDS = [
  { kind: "kudos", icon: "👏", label: "Kudos" },
  { kind: "like", icon: "❤️", label: "Like" },
];

// Kudos and likes on a ride. `myId` is the rider looking (null if unknown):
// they can give them to anyone's ride but their own.
export default function RideReactions({ rideId, ownerId, reactions = [], myId = null }) {
  const [list, setList] = useState(reactions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mine = !!myId && myId === ownerId;

  async function toggle(kind) {
    const on = !list.some((r) => r.kind === kind && r.riderId === myId);
    setBusy(true);
    setError("");
    try {
      setList((await api.reactToRide(rideId, myId, kind, on)).reactions);
    } catch (err) {
      setError(err instanceof TypeError ? "No internet. Try again when you're online." : err.message);
    } finally {
      setBusy(false);
    }
  }

  const names = [...new Set(list.map((r) => (r.riderId === myId ? "You" : r.name)))];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map(({ kind, icon, label }) => {
          const count = list.filter((r) => r.kind === kind).length;
          const on = list.some((r) => r.kind === kind && r.riderId === myId);
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={on}
              disabled={busy || mine || !myId}
              onClick={() => toggle(kind)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition active:scale-95 disabled:active:scale-100 ${
                on ? "bg-primary text-white" : "bg-surface text-ink"
              }`}
            >
              {icon} {label}
              {count > 0 && ` ${count}`}
            </button>
          );
        })}
      </div>
      {names.length > 0 && (
        <p className="mt-1.5 text-xs text-muted">
          {names.slice(0, 3).join(", ")}
          {names.length > 3 && ` and ${names.length - 3} more`}
        </p>
      )}
      {error && <p className="mt-1.5 text-xs font-bold text-red-600">{error}</p>}
    </div>
  );
}
