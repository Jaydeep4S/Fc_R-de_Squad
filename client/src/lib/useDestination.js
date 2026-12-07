import { useEffect, useState } from "react";
import { api } from "../api.js";

const POLL_MS = 60000;

// The ride's current destination pin (or null), re-checked every minute so a
// change by the admin reaches riders mid-ride. `version` forces a re-fetch.
export function useDestination(version = 0) {
  const [destination, setDestination] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .getDestination()
        // Keep the same object while nothing changed, so maps don't re-centre
        // every minute.
        .then((d) => alive && setDestination((cur) => (cur?.id === d.destination?.id ? cur : d.destination)))
        .catch(() => {}); // offline: keep showing the last one we knew
    load();
    const interval = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [version]);

  return destination;
}

export function navigateUrl(destination) {
  return `https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}`;
}
