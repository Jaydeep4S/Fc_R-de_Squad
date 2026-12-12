import { memo } from "react";
import { haversineKm } from "../lib/rideMath.js";
import { navigateUrl } from "../lib/useDestination.js";

const ARRIVED_KM = 0.15;

// Where the squad is heading, how far away it is, and a button that opens
// turn-by-turn directions in Google Maps. `position` is the rider's [lat, lng],
// or null when unknown.
function DestinationCard({ destination, position }) {
  const here = position;
  const km = here ? haversineKm(here, [destination.lat, destination.lng]) : null;
  const arrived = km != null && km <= ARRIVED_KM;

  return (
    <div className={`card border-2 p-5 ${arrived ? "border-emerald-300" : "border-primary/30"}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-surface text-2xl">🏁</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Destination</p>
          <p className="font-display text-lg font-extrabold text-ink">{destination.name}</p>
          {destination.note && <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{destination.note}</p>}
        </div>
        {km != null && !arrived && (
          <div className="flex-shrink-0 text-right">
            <p className="font-display text-xl font-extrabold text-primary">
              {km < 10 ? km.toFixed(1) : Math.round(km)} <span className="text-sm">km</span>
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">straight line</p>
          </div>
        )}
      </div>

      {arrived ? (
        <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-center font-display font-bold text-emerald-700">
          🎉 You've reached the destination!
        </p>
      ) : (
        <a
          href={navigateUrl(destination)}
          target="_blank"
          rel="noreferrer"
          className="btn-primary mt-3 block text-center"
        >
          🧭 Navigate in Google Maps
        </a>
      )}
    </div>
  );
}

export default memo(DestinationCard);
