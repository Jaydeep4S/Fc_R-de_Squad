import { run, supabase } from "../db.js";

// Race sessions: the admin starts and ends the race on each day of the
// cyclothon, at that day's own times, or sets the times ahead. While one is
// live, and for the rest of its day, rankings count only km ridden inside it.

export const MISSING_TABLE =
  "The race_sessions table doesn't exist yet. Run server/supabase/add-race-sessions.sql in the Supabase SQL Editor.";

export function isMissingTable(error) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

const CACHE_MS = 10 * 1000;
let cache = null; // { at, sessions }

export function clearRaceCache() {
  cache = null;
}

// Every session, oldest first. An empty list before the table exists.
export async function listSessions() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.sessions;
  let sessions;
  try {
    sessions = await run(
      supabase.from("race_sessions").select("id, name, startsAt, endsAt, createdBy, createdAt").order("startsAt")
    );
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    sessions = [];
  }
  cache = { at: Date.now(), sessions };
  return sessions;
}

// upcoming: not started yet; live: started and not ended; finished.
export function sessionState(session, now = Date.now()) {
  if (new Date(session.startsAt).getTime() > now) return "upcoming";
  if (!session.endsAt || new Date(session.endsAt).getTime() > now) return "live";
  return "finished";
}

export function withState(session, now = Date.now()) {
  return { ...session, state: sessionState(session, now) };
}

// The window a session covers so far: [start, end or now).
export function sessionWindow(session, now = Date.now()) {
  const from = new Date(session.startsAt).getTime();
  const end = session.endsAt ? new Date(session.endsAt).getTime() : now;
  return { from, to: Math.min(end, now) };
}

// The race to rank by for a day [fromIso, toIso): the live one if there is
// one, otherwise the latest that started that day. Null if neither.
export function raceForDay(sessions, fromIso, toIso, now = Date.now()) {
  const live = sessions.find((s) => sessionState(s, now) === "live");
  if (live) return live;
  const that = sessions.filter((s) => s.startsAt >= fromIso && s.startsAt < toIso && sessionState(s, now) === "finished");
  return that[that.length - 1] || null;
}
