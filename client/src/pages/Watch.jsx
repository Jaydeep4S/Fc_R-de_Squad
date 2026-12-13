import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api.js";
import LiveMap from "../components/LiveMap.jsx";
import { riderStatus } from "../lib/squadStatus.js";
import { useDestination } from "../lib/useDestination.js";
import { useTodayRanks } from "../lib/useTodayRanks.js";
import { medalFor } from "../lib/medals.js";

const POLL_MS = 15000;

// What a viewer's link opens: where the riders are, and nothing else.
export default function Watch() {
  const { code } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const destination = useDestination();
  const ranks = useTodayRanks(data?.riders);
  // Listed by performance: best placed first.
  const listed = data
    ? [...data.riders].sort((a, b) => (ranks.get(a.riderId)?.rank ?? Infinity) - (ranks.get(b.riderId)?.rank ?? Infinity))
    : [];

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .watch(code)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError("");
        })
        .catch((err) => {
          if (!alive) return;
          if (err.status === 404) setData(null); // the link was taken away
          setError(err instanceof TypeError ? "No internet: positions may be old." : err.message);
        });
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [code]);

  return (
    <div className="safe-top-pad mx-auto flex max-w-4xl flex-col px-4 pb-4" style={{ minHeight: "100dvh" }}>
      <div className="mb-3 flex items-center gap-3">
        <img src={`${import.meta.env.BASE_URL}logo-icon.png`} alt="" className="h-11 w-11 rounded-full bg-black object-cover" />
        <div className="min-w-0">
          <h1 className="font-display text-lg font-extrabold text-ink">
            {data?.onlyRider ? `${data.onlyRider} live` : "Riders live"} 🛰️
          </h1>
          {data && <p className="text-xs text-muted">Hi {data.viewer}. Updates every 15 seconds.</p>}
        </div>
      </div>
      {error && <p className="mb-3 rounded-2xl bg-amber-100 p-3 text-sm font-bold text-amber-700">{error}</p>}
      {!data && !error && <p className="text-center text-muted">Loading…</p>}
      {data && (
        <>
          <div className="card isolate overflow-hidden">
            <LiveMap riders={data.riders} selectedId={selectedId} onSelectRider={setSelectedId} destination={destination} height="65dvh" />
          </div>
          {data.riders.length === 0 ? (
            <p className="mt-3 text-center text-sm text-muted">
              {data.onlyRider ? `${data.onlyRider} isn't` : "Nobody is"} riding right now.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {listed.map((r) => {
                const status = riderStatus(r);
                const rank = ranks.get(r.riderId);
                const medal = medalFor(rank?.rank);
                return (
                  <li key={r.riderId}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(r.riderId)}
                      className={`card w-full p-3 text-left ${selectedId === r.riderId ? "ring-2 ring-primary" : medal ? medal.row : ""}`}
                    >
                      <span className="flex items-center gap-2 font-display text-sm font-bold text-ink">
                        {rank && <span className="w-6 text-center">{medal ? medal.emoji : `#${rank.rank}`}</span>}
                        <span className={`h-2 w-2 rounded-full ${status.dot}`} />
                        {r.name} {r.bibNumber ? <span className="text-muted">#{r.bibNumber}</span> : null}
                      </span>
                      <span className="text-xs text-muted">
                        {status.label}
                        {rank && ` · ${rank.km.toFixed(1)} km ${rank.race ? "in the race" : "today"}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
