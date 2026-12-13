import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getAdminToken, isSessionError, setAdminToken } from "../api.js";
import { raceTimes } from "../components/PerformancePanel.jsx";
import { medalFor } from "../lib/medals.js";
import { refreshTodayPerformance } from "../lib/useTodayRanks.js";

const POLL_MS = 20000;

// "2026-12-13T06:00" in local time, for <input type="datetime-local">.
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);

function elapsed(fromIso, now) {
  const s = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${String(m).padStart(2, "0")}m ${String(s % 60).padStart(2, "0")}s`;
}

const STATE_BADGE = {
  live: "bg-red-100 text-red-700",
  upcoming: "bg-amber-100 text-amber-800",
  finished: "bg-surface text-muted",
};

function SessionRow({ session, busy, onSave, onDelete }) {
  const [name, setName] = useState(session.name);
  const [startsAt, setStartsAt] = useState(toLocalInput(session.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(session.endsAt));
  useEffect(() => {
    setName(session.name);
    setStartsAt(toLocalInput(session.startsAt));
    setEndsAt(toLocalInput(session.endsAt));
  }, [session.name, session.startsAt, session.endsAt]);
  const changed =
    name !== session.name || startsAt !== toLocalInput(session.startsAt) || endsAt !== toLocalInput(session.endsAt);

  return (
    <li className="rounded-2xl bg-surface/60 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className={`pill px-2 py-0.5 text-[11px] uppercase ${STATE_BADGE[session.state]}`}>
          {session.state === "live" ? "● Live" : session.state}
        </span>
        <span className="truncate text-xs text-muted">{raceTimes(session)}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1.3fr]">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">Name</span>
          <input className="input px-3 py-2 text-sm" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">Start</span>
          <input type="datetime-local" className="input px-3 py-2 text-sm" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">End (empty = until ended)</span>
          <input type="datetime-local" className="input px-3 py-2 text-sm" value={endsAt} min={startsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onDelete(session)}
          className="rounded-full px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-60"
        >
          Delete
        </button>
        <button
          type="button"
          disabled={busy || !changed || !startsAt}
          onClick={() => onSave(session, { name, startsAt: fromLocalInput(startsAt), endsAt: fromLocalInput(endsAt) })}
          className="btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
        >
          Save times
        </button>
      </div>
    </li>
  );
}

// The cyclothon's race days: the admin starts and ends the race each day (or
// sets the times ahead, each day its own), and rankings count only the km
// ridden between start and end.
export default function AdminRace() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState(null);
  const [standings, setStandings] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [startName, setStartName] = useState("");
  const [plan, setPlan] = useState({ name: "", startsAt: "", endsAt: "" });

  const live = sessions?.find((s) => s.state === "live") || null;

  const load = useCallback(() => {
    api
      .getRaces()
      .then(({ sessions: list }) => setSessions(list))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!getAdminToken()) {
      navigate("/admin");
      return undefined;
    }
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [navigate, load]);

  // The live race's ranking, and a ticking clock.
  useEffect(() => {
    if (!live) {
      setStandings(null);
      return undefined;
    }
    let alive = true;
    const get = () =>
      api.getRacePerformance(live.id).then((d) => alive && setStandings(d.day.ranking)).catch(() => {});
    get();
    const poll = setInterval(get, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [live?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn, success) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(success);
      load();
      refreshTodayPerformance();
    } catch (err) {
      if (isSessionError(err)) {
        setAdminToken(null);
        navigate("/admin");
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const startNow = () =>
    act(async () => {
      await api.adminCreateRace({ name: startName.trim() || undefined });
      setStartName("");
    }, "🏁 Race started. Rankings now count only km from this moment.");

  const endNow = () => {
    if (!window.confirm(`End ${live.name} now? Km ridden after this won't count.`)) return;
    act(() => api.adminEndRace(live.id), "🏁 Race ended. Final standings are saved under its name.");
  };

  const schedule = (e) => {
    e.preventDefault();
    if (!plan.startsAt) return setError("Pick a start time.");
    act(async () => {
      await api.adminCreateRace({
        name: plan.name.trim() || undefined,
        startsAt: fromLocalInput(plan.startsAt),
        endsAt: fromLocalInput(plan.endsAt),
      });
      setPlan({ name: "", startsAt: "", endsAt: "" });
    }, "✅ Race day added.");
  };

  const save = (session, body) => act(() => api.adminUpdateRace(session.id, body), `✅ ${body.name || session.name} saved.`);

  const remove = (session) => {
    if (!window.confirm(`Delete ${session.name}? Its race ranking goes too (rides stay).`)) return;
    act(() => api.adminDeleteRace(session.id), `${session.name} deleted.`);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink">Race control 🏁</h1>
          <p className="text-sm text-muted">
            Start and end the race on each day of the cyclothon. While a race runs, rankings and map pins count only
            the km ridden between its start and end.
          </p>
        </div>
        <Link to="/admin/dashboard" className="btn-ghost px-4 py-2 text-sm">
          ← Dashboard
        </Link>
      </div>

      {error && <p className="mb-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}
      {notice && <p className="mb-3 rounded-2xl bg-emerald-100 p-3 text-sm font-bold text-emerald-700">{notice}</p>}

      {!sessions ? (
        <p className="py-8 text-center text-muted">Loading…</p>
      ) : live ? (
        <div className="card mb-4 overflow-hidden">
          <div className="bg-night p-5 text-white">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-red-300">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" /> Race live
            </p>
            <p className="mt-1 font-display text-2xl font-extrabold">{live.name}</p>
            <p className="font-display text-4xl font-extrabold tabular-nums">{elapsed(live.startsAt, now)}</p>
            <p className="text-sm text-white/70">{raceTimes(live)}</p>
            <button
              type="button"
              disabled={busy}
              onClick={endNow}
              className="mt-4 w-full rounded-2xl bg-red-600 px-4 py-3 font-display text-lg font-extrabold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              ⏹ End race now
            </button>
          </div>
          <div className="p-4">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Standings so far</p>
            {!standings?.length ? (
              <p className="text-sm text-muted">No km in this race yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {standings.slice(0, 10).map((r, i) => {
                  const medal = medalFor(i + 1);
                  return (
                    <li key={r.riderId} className={`flex items-center gap-2 rounded-xl p-2 text-sm ${medal ? medal.row : "bg-surface/60"}`}>
                      <span className="w-7 text-center font-display font-extrabold text-muted">{medal ? medal.emoji : i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-bold text-ink">
                        {r.name}
                        {r.liveKm > 0 && <span className="ml-1 text-xs text-red-600">● riding</span>}
                      </span>
                      <span className="font-display font-extrabold text-primary">{r.km.toFixed(1)} km</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      ) : (
        <div className="card mb-4 p-5">
          <p className="font-display text-lg font-extrabold text-ink">Start today's race</p>
          <p className="mb-3 text-sm text-muted">The clock starts now. You end it with one tap when the day's race is over.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="input flex-1 px-3 py-2"
              placeholder={`Name (default: Day ${sessions.length + 1})`}
              value={startName}
              maxLength={40}
              onChange={(e) => setStartName(e.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={startNow}
              className="rounded-2xl bg-emerald-600 px-5 py-3 font-display text-lg font-extrabold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              🏁 Start race now
            </button>
          </div>
        </div>
      )}

      <form onSubmit={schedule} className="card mb-4 p-5">
        <p className="font-display text-base font-extrabold text-ink">Set a race day's times</p>
        <p className="mb-3 text-sm text-muted">
          For a day you plan ahead, or a race you forgot to start or end on time. Each day can have its own times; days
          can't overlap.
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1.3fr]">
          <input
            className="input px-3 py-2 text-sm"
            placeholder={`Day ${(sessions?.length || 0) + 1}`}
            value={plan.name}
            maxLength={40}
            onChange={(e) => setPlan({ ...plan, name: e.target.value })}
            aria-label="Name"
          />
          <input
            type="datetime-local"
            className="input px-3 py-2 text-sm"
            value={plan.startsAt}
            onChange={(e) => setPlan({ ...plan, startsAt: e.target.value })}
            aria-label="Start"
          />
          <input
            type="datetime-local"
            className="input px-3 py-2 text-sm"
            value={plan.endsAt}
            min={plan.startsAt}
            onChange={(e) => setPlan({ ...plan, endsAt: e.target.value })}
            aria-label="End (optional)"
          />
        </div>
        <div className="mt-2 flex justify-end">
          <button type="submit" disabled={busy} className="btn-primary px-4 py-2 text-sm disabled:opacity-60">
            Add race day
          </button>
        </div>
      </form>

      {sessions?.length > 0 && (
        <div className="card p-5">
          <p className="mb-3 font-display text-base font-extrabold text-ink">Race days</p>
          <ul className="space-y-2">
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} busy={busy} onSave={save} onDelete={remove} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
