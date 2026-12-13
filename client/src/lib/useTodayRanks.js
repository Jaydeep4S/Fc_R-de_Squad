import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { localDayRange, toDateInput } from "./rideMath.js";
import { isRiding } from "./squadStatus.js";

const POLL_MS = 60000;
const RACE_POLL_MS = 20000; // while a race is live, rankings move faster

// Today's performance (GET /riders/performance for today, which also says
// whether a race is on), fetched once for the whole app however many
// components use it, and refreshed while any of them is on screen.
const store = { data: null, timer: null, listeners: new Set() };

function schedule() {
  clearTimeout(store.timer);
  if (store.listeners.size === 0) {
    store.timer = null;
    return;
  }
  store.timer = setTimeout(refreshTodayPerformance, store.data?.race?.live ? RACE_POLL_MS : POLL_MS);
}

// Loads it again now, e.g. after the admin starts or ends a race.
export function refreshTodayPerformance() {
  const { from, to } = localDayRange(toDateInput());
  return api
    .getPerformance(from, to)
    .then((data) => {
      store.data = data;
      for (const listener of store.listeners) listener(data);
    })
    .catch(() => {})
    .finally(schedule);
}

export function useTodayPerformance() {
  const [data, setData] = useState(store.data);
  useEffect(() => {
    store.listeners.add(setData);
    if (!store.timer) {
      store.timer = -1; // loading: other components wait for this load
      refreshTodayPerformance();
    }
    return () => {
      store.listeners.delete(setData);
      if (store.listeners.size === 0) {
        clearTimeout(store.timer);
        store.timer = null;
      }
    };
  }, []);
  return data;
}

// Ranks every rider by performance. During a race day: km ridden inside the
// race (the server counts rides still going on). Otherwise: today's km, rides
// saved today plus the ride they're on now (not saved yet, so nothing counts
// twice). `rows` are live squad rows ({ riderId, rideKm, ... }).
// Returns Map riderId -> { rank, km, race }, only for riders with km.
export function rankRiders(rows, performance) {
  const race = performance?.race;
  const km = new Map();
  for (const r of (race || performance?.day)?.ranking || []) km.set(r.riderId, r.km);
  if (!race) {
    for (const r of rows || []) {
      if (isRiding(r) && r.rideKm > 0) km.set(r.riderId, (km.get(r.riderId) || 0) + r.rideKm);
    }
  }
  const ranks = new Map();
  [...km.entries()]
    .filter(([, value]) => value >= 0.05)
    .sort((a, b) => b[1] - a[1])
    .forEach(([riderId, value], i) => ranks.set(riderId, { rank: i + 1, km: value, race: !!race }));
  return ranks;
}

export function useTodayRanks(rows) {
  const performance = useTodayPerformance();
  return useMemo(() => rankRiders(rows, performance), [rows, performance]);
}

// The race to show for today: { name, live } or null.
export function useTodayRace() {
  const race = useTodayPerformance()?.race;
  return race ? { name: race.sessions.map((s) => s.name).join(" + "), live: race.live, session: race.sessions[0] } : null;
}
