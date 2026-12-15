import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { haversineKm } from "./rideMath.js";
import { progressAlong } from "./routeProgress.js";

const CHECK_MS = 3000;
const MIN_GAP_MS = 12000; // between two routes
const RETRY_MS = 20000; // after one couldn't be had
const OFF_ROUTE_KM = 0.06;
const MOVED_KM = 0.04; // since the last route, before being off it counts
const TARGET_MOVED_KM = 0.08;
const ARRIVED_KM = 0.04;
const KEEP_WAY_KM = 1; // with less than this to go, just take the best road
const MAX_ROUTES = 3;

const at = (p) => [p.lat, p.lng];

// Directions from `me` to `target` (a squad row), both { lat, lng } and both
// moving. First there are routes to choose from (`pick(index)`). Once `going`,
// only the picked one counts, and it's kept live: worked out again when we
// leave it or the other rider has moved on, still the way that was picked if
// we're on it. Without a route (no internet, or no road found) there's a
// straight line and its length instead. Null while either position is unknown.
export function useDirections(me, target, going) {
  const targetId = target?.riderId ?? null;
  // { targetId, routes, picked, ownWay, from, to }; `ownWay`: not the best
  // route but another the rider preferred.
  const [found, setFound] = useState(null);
  const [failedFor, setFailedFor] = useState(null);
  const [findingMore, setFindingMore] = useState(false);
  const latest = useRef({});
  latest.current = { me, target, found, going };

  useEffect(() => {
    setFound(null);
    setFailedFor(null);
    setFindingMore(false);
    if (!targetId) return undefined;
    let alive = true;
    let busy = false;
    let nextAt = 0;

    const plan = async (from, to) => {
      const routes = await api.getDirections(from, to, "plan").catch(() => []);
      if (!alive) return false;
      if (!routes.length) return false;
      const planned = { targetId, routes, picked: 0, ownWay: false, from, to };
      setFound(planned);
      if (routes.length < MAX_ROUTES) {
        // Others take longer to work out: add them as they come.
        setFindingMore(true);
        api
          .getDirections(from, to, "more")
          .then((more) => {
            if (!alive || !more.length) return;
            setFound((cur) => (cur?.from === from && !latest.current.going ? { ...cur, routes: [...cur.routes, ...more] } : cur));
          })
          .catch(() => {})
          .finally(() => alive && setFindingMore(false));
      }
      return true;
    };

    const follow = async (current, from, to) => {
      const route = current.routes[current.picked];
      const along = progressAlong(route.line, from);
      const left = along.offKm > OFF_ROUTE_KM && haversineKm(from, current.from) > MOVED_KM;
      if (!left && haversineKm(to, current.to) <= TARGET_MOVED_KM) return null;
      const ownWay = current.ownWay && !left && along.leftKm > KEEP_WAY_KM;
      const via = ownWay ? along.ahead[Math.floor(along.ahead.length / 2)] : null;
      const routes = await api.getDirections(from, to, "now", via).catch(() => []);
      if (!alive) return false;
      if (routes.length) setFound({ targetId, routes, picked: 0, ownWay, from, to });
      return routes.length > 0;
    };

    const check = async () => {
      const now = latest.current;
      if (busy || Date.now() < nextAt || !now.me || now.target?.lat == null) return;
      const current = now.found?.targetId === targetId ? now.found : null;
      if (current && !now.going) return; // still choosing: leave the choice alone
      busy = true;
      const ok = await (current ? follow : (_, from, to) => plan(from, to))(current, at(now.me), at(now.target));
      busy = false;
      if (!alive || ok === null) return; // null: nothing needed doing
      nextAt = Date.now() + (ok ? MIN_GAP_MS : RETRY_MS);
      setFailedFor(ok ? null : targetId);
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [targetId]);

  const pick = useCallback((index) => {
    setFound((cur) => (cur && cur.routes[index] && !latest.current.going ? { ...cur, picked: index, ownWay: index !== 0 } : cur));
  }, []);

  const directions = useMemo(() => {
    if (!me || target?.lat == null) return null;
    const from = at(me);
    const to = at(target);
    const straightKm = haversineKm(from, to);
    const base = { targetId, going, arrived: straightKm < ARRIVED_KM, next: null, routes: [], picked: 0, findingMore: false };
    if (found?.targetId !== targetId) {
      return { ...base, line: [from, to], km: straightKm, minutes: null, straight: true, loading: failedFor !== targetId };
    }
    const { routes, picked } = found;
    const route = routes[picked];
    if (!going) {
      return { ...base, routes, picked, findingMore, line: route.line, km: route.km, minutes: route.minutes, straight: false, loading: false };
    }
    const along = progressAlong(route.line, from);
    const turn = route.steps.find((s) => s.km > along.doneKm + 0.01);
    const km = along.leftKm + along.offKm;
    return {
      ...base,
      line: [from, ...along.ahead],
      km,
      minutes: (route.minutes * km) / Math.max(route.km, 0.01),
      straight: false,
      loading: false,
      next: turn ? { ...turn, inKm: turn.km - along.doneKm } : null,
    };
  }, [me, target, targetId, going, found, failedFor, findingMore]);

  return { directions, pick };
}
