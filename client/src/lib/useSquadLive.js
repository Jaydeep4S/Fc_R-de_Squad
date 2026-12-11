import { useEffect, useState } from "react";
import { api } from "../api.js";

const POLL_MS = 15000;
const copyKey = (riderId) => `fc_squad_live_${riderId}`;

function savedCopy(riderId) {
  try {
    return JSON.parse(localStorage.getItem(copyKey(riderId))) || null;
  } catch {
    return null;
  }
}

// Every approved rider's latest position. Without internet, the last copy
// received is kept, and `offline` says so (with `updatedAt`, when it's from).
export function useSquadLive(riderId, enabled) {
  const [state, setState] = useState({ rows: null, updatedAt: null, offline: false, error: "" });

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const copy = savedCopy(riderId);
    setState({ rows: copy?.rows ?? null, updatedAt: copy?.at ?? null, offline: false, error: "" });
    const load = () =>
      api
        .getSquadLive(riderId)
        .then((rows) => {
          if (!alive) return;
          const at = Date.now();
          setState({ rows, updatedAt: at, offline: false, error: "" });
          try {
            localStorage.setItem(copyKey(riderId), JSON.stringify({ rows, at }));
          } catch {
            // storage full: no offline copy
          }
        })
        .catch((err) => {
          if (!alive) return;
          // A new `rows` list so positions' ages are worked out again.
          const offline = err instanceof TypeError;
          setState((s) => ({ ...s, rows: s.rows && [...s.rows], offline, error: offline ? "" : err.message }));
        });
    load();
    const interval = setInterval(load, POLL_MS);
    window.addEventListener("online", load);
    return () => {
      alive = false;
      clearInterval(interval);
      window.removeEventListener("online", load);
    };
  }, [riderId, enabled]);

  return state;
}
