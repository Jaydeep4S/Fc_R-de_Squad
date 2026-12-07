import { useEffect, useState } from "react";
import { api } from "../api.js";

const POLL_MS = 30000;

// SOS spots (unresolved, plus resolved in the last few hours), refreshed every
// 30 s. Keeps the same array while nothing changed so maps don't redraw.
export function useSosSpots() {
  const [spots, setSpots] = useState([]);

  useEffect(() => {
    let alive = true;
    const signature = (list) => list.map((s) => `${s.id}:${s.resolvedAt || ""}`).join("|");
    const load = () =>
      api
        .getSosSpots()
        .then((data) => {
          // Anything but a list (e.g. a captive-portal page) is ignored.
          if (!alive || !Array.isArray(data)) return;
          setSpots((cur) => (signature(cur) === signature(data) ? cur : data));
        })
        .catch(() => {}); // offline: keep the last known spots
    load();
    const interval = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);

  return spots;
}
