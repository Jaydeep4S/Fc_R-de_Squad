import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import AuditList from "./AuditList.jsx";
import { formatRelativeTime } from "../lib/rideMath.js";

const PAGE_SIZE = 50;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const FILTERS = [
  { key: "all", label: "All" },
  { key: "visits", label: "👀 Visits", actions: ["tracker_opened", "link_lookup", "registered"] },
  {
    key: "rides",
    label: "🚴 Rides",
    actions: ["ride_started", "ride_paused", "ride_resumed", "ride_saved", "ride_flagged"],
  },
  {
    key: "sos",
    label: "🆘 SOS & calls",
    actions: ["help_requested", "help_resolved", "call", "admin_call", "admin_call_emergency"],
  },
  { key: "admin", label: "🛠️ Admin actions", byAdmin: true },
];

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function Summary({ label, value, hint }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display text-base font-extrabold text-ink">{value}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

// Everything a rider did (opened their tracker, rides, SOS, calls) and what
// admins did about them, newest first, grouped by day.
export default function RiderActivity({ riderId, onSessionError }) {
  const [entries, setEntries] = useState([]);
  const [visits, setVisits] = useState([]);
  const [lastStart, setLastStart] = useState(null);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const fail = useCallback(
    (err) => {
      if (onSessionError?.(err)) return;
      setError(err.message);
    },
    [onSessionError]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      api.adminAudit({ riderId, limit: PAGE_SIZE }),
      api.adminAudit({ riderId, action: "tracker_opened", limit: 200 }),
      api.adminAudit({ riderId, action: "ride_started", limit: 1 }),
    ])
      .then(([rows, opened, started]) => {
        if (!alive) return;
        setEntries(rows);
        setMore(rows.length === PAGE_SIZE);
        setVisits(opened);
        setLastStart(started[0] || null);
      })
      .catch((err) => alive && fail(err))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [riderId, fail]);

  async function loadMore() {
    setLoading(true);
    try {
      const rows = await api.adminAudit({ riderId, before: entries[entries.length - 1].createdAt, limit: PAGE_SIZE });
      setEntries((cur) => [...cur, ...rows]);
      setMore(rows.length === PAGE_SIZE);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }

  const active = FILTERS.find((f) => f.key === filter);
  const shown = entries.filter((e) =>
    active.actions ? active.actions.includes(e.action) : active.byAdmin ? e.actorType === "admin" : true
  );
  const days = [];
  for (const e of shown) {
    const label = dayLabel(e.createdAt);
    if (days.length === 0 || days[days.length - 1].label !== label) days.push({ label, entries: [] });
    days[days.length - 1].entries.push(e);
  }
  const weekVisits = visits.filter((v) => Date.now() - new Date(v.createdAt).getTime() < WEEK_MS).length;
  const lastVisit = visits[0];

  return (
    <div data-tour="admin-rider-activity" className="card mt-5 p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-extrabold text-ink">Activity</h2>
        <Link to="/admin/audit" className="text-sm font-bold text-primary">
          Full audit log →
        </Link>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Summary
          label="Last opened tracker"
          value={lastVisit ? formatRelativeTime(lastVisit.createdAt) : "Never"}
          hint={lastVisit ? new Date(lastVisit.createdAt).toLocaleString() : "Not since visits started being logged"}
        />
        <Summary label="Visits, last 7 days" value={weekVisits} hint={lastVisit?.details?.replace(/^Opened their tracker on /, "")} />
        <Summary
          label="Last ride started"
          value={lastStart ? formatRelativeTime(lastStart.createdAt) : "Never"}
          hint={lastStart ? new Date(lastStart.createdAt).toLocaleString() : null}
        />
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`pill px-3 py-1.5 ${filter === f.key ? "bg-primary text-white" : "bg-surface text-ink"}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <p className="mb-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      {loading && entries.length === 0 ? (
        <p className="text-center text-sm text-muted">Loading…</p>
      ) : days.length === 0 ? (
        <p className="text-center text-sm text-muted">
          {entries.length === 0 ? "No activity recorded yet." : "Nothing of this kind in the entries loaded so far."}
        </p>
      ) : (
        days.map((day) => (
          <div key={day.label} className="mb-2">
            <p className="sticky top-20 z-[1] bg-white py-1 text-xs font-extrabold uppercase tracking-wide text-muted">
              {day.label}
            </p>
            <AuditList entries={day.entries} showRider={false} />
          </div>
        ))
      )}

      {more && (
        <button onClick={loadMore} disabled={loading} className="btn-ghost mt-2 w-full py-2 text-sm disabled:opacity-60">
          {loading ? "Loading…" : "Load older activity"}
        </button>
      )}
    </div>
  );
}
