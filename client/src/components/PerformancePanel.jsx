import { useEffect, useState } from "react";
import { api } from "../api.js";
import Avatar from "./Avatar.jsx";
import { getMyRiderId } from "../lib/myRider.js";
import { useSettings } from "../lib/useSettings.js";
import { formatDuration, localDayRange, shiftDateInput, toDateInput } from "../lib/rideMath.js";

const MEDALS = ["🥇", "🥈", "🥉"];

function prettyDate(dateInput) {
  return new Date(`${dateInput}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function RecordTile({ icon, label, record, format }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <p className="text-xs font-bold uppercase tracking-wide text-muted">
        {icon} {label}
      </p>
      {record ? (
        <>
          <p className="mt-1 font-display text-lg font-extrabold text-ink">{format(record.value)}</p>
          <p className="truncate text-xs font-bold text-primary">{record.name}</p>
        </>
      ) : (
        <p className="mt-1 font-display text-lg font-extrabold text-muted">—</p>
      )}
    </div>
  );
}

function presets(today) {
  const monthStart = `${today.slice(0, 8)}01`;
  return [
    { label: "Today", from: today, to: today },
    { label: "Yesterday", from: shiftDateInput(today, -1), to: shiftDateInput(today, -1) },
    { label: "Last 7 days", from: shiftDateInput(today, -6), to: today },
    { label: "This month", from: monthStart, to: today },
    { label: "All time", from: "", to: today },
  ];
}

function rangeLabel(from, to, today) {
  if (!from) return `All time, up to ${prettyDate(to)}`;
  if (from === to) return from === today ? `Today, ${prettyDate(to)}` : prettyDate(to);
  return `${prettyDate(from)} – ${prettyDate(to)}`;
}

// Best performer, records and full ranking for any date range: one day, a
// week, a month, or all time.
export default function PerformancePanel() {
  const { flagSpeedKmh } = useSettings();
  const today = toDateInput();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const myRiderId = getMyRiderId();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    const rangeFrom = from ? localDayRange(from).from : null;
    api
      .getPerformance(rangeFrom, localDayRange(to).to)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err instanceof TypeError ? "No signal — can't load performance right now." : err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [from, to]);

  // Keep the range the right way round whichever end is edited.
  function changeFrom(value) {
    if (!value) return;
    setFrom(value);
    if (value > to) setTo(value > today ? today : value);
  }
  function changeTo(value) {
    if (!value) return;
    const next = value > today ? today : value;
    setTo(next);
    if (from && from > next) setFrom(next);
  }

  const section = data?.day;
  const best = section?.ranking[0];
  const isSingleDay = from && from === to;

  return (
    <div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {presets(today).map((p) => {
          const active = p.from === from && p.to === to;
          return (
            <button
              key={p.label}
              onClick={() => {
                setFrom(p.from);
                setTo(p.to);
              }}
              aria-pressed={active}
              className={`pill whitespace-nowrap px-3 py-2 text-xs transition ${active ? "bg-primary text-white" : "bg-surface text-ink"}`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted">From</span>
          <input
            type="date"
            className="input px-3 py-2 text-sm"
            value={from}
            max={to}
            onChange={(e) => changeFrom(e.target.value)}
            aria-label="From date"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted">To</span>
          <input
            type="date"
            className="input px-3 py-2 text-sm"
            value={to}
            min={from || undefined}
            max={today}
            onChange={(e) => changeTo(e.target.value)}
            aria-label="To date"
          />
        </label>
      </div>
      <p className="mt-2 text-center text-xs font-bold text-muted">{rangeLabel(from, to, today)}</p>

      {loading && !data && <p className="py-8 text-center text-sm text-muted">Loading…</p>}
      {error && <p className="mt-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      {section && (
        <div className={loading ? "opacity-60 transition" : "transition"}>
          {best ? (
            <div className="mt-3 flex items-center gap-3 rounded-[24px] bg-gradient-to-r from-primary to-primaryDark p-4 text-white shadow-soft">
              <Avatar src={api.photoUrl(best.riderId)} name={best.name} size={14} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wide text-white/80">
                  🏆 {isSingleDay ? "Best performer of the day" : from ? "Best performer in this period" : "Overall best performer"}
                </p>
                <p className="truncate font-display text-xl font-extrabold">
                  {best.name}
                  {best.riderId === myRiderId && <span className="ml-1 text-sm">(you)</span>}
                </p>
                <p className="text-sm text-white/90">
                  {best.km.toFixed(1)} km · {best.rides} ride{best.rides === 1 ? "" : "s"} · {best.avgKmh.toFixed(1)} km/h avg
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-[24px] bg-surface p-6 text-center">
              <p className="text-3xl">🚴</p>
              <p className="mt-1 font-display font-bold text-ink">
                {isSingleDay ? "No rides on this day yet." : "No rides in this period."}
              </p>
              {to === today && <p className="text-sm text-muted">Start a ride and take the top spot!</p>}
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <RecordTile icon="📏" label="Most km" record={section.records.mostKm} format={(v) => `${v.toFixed(1)} km`} />
            <RecordTile icon="🛣️" label="Longest ride" record={section.records.longestRide} format={(v) => `${v.toFixed(1)} km`} />
            <RecordTile
              icon="⚡"
              label={`Fastest ride (${data.fastestMinKm}+ km)`}
              record={section.records.fastestRide}
              format={(v) => `${v.toFixed(1)} km/h`}
            />
            <RecordTile icon="🔁" label="Most rides" record={section.records.mostRides} format={(v) => `${v} ride${v === 1 ? "" : "s"}`} />
          </div>

          {section.ranking.length > 0 && (
            <>
              <div className="mb-2 mt-4 flex items-baseline justify-between">
                <p className="font-display text-sm font-extrabold text-ink">Ranking</p>
                <p className="text-xs text-muted">
                  {section.totals.riders} rider{section.totals.riders === 1 ? "" : "s"} · {section.totals.km.toFixed(1)} squad km
                </p>
              </div>
              <div className="space-y-1.5">
                {section.ranking.map((r, i) => (
                  <div
                    key={r.riderId}
                    className={`flex items-center gap-3 rounded-2xl p-2.5 ${r.riderId === myRiderId ? "bg-primary/10" : "bg-surface/60"}`}
                  >
                    <span className="w-7 flex-shrink-0 text-center font-display text-sm font-extrabold text-muted">
                      {MEDALS[i] || `#${i + 1}`}
                    </span>
                    <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={10} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-bold text-ink">
                        {r.name}
                        {r.riderId === myRiderId && <span className="ml-1 text-xs font-extrabold text-primary">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {r.rides} ride{r.rides === 1 ? "" : "s"} · {formatDuration(r.seconds)} · {r.avgKmh.toFixed(1)} km/h
                      </p>
                    </div>
                    <span className="flex-shrink-0 font-display text-sm font-extrabold text-primary">{r.km.toFixed(1)} km</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {section.flagged?.length > 0 && (
            <div className="mt-4 rounded-2xl bg-red-50 p-3">
              <p className="text-xs font-bold text-red-600">🚩 Flagged rides, not counted until an admin checks them</p>
              {section.flagged.map((r) => (
                <p key={r.riderId} className="mt-1 flex justify-between gap-2 text-sm text-ink">
                  <span className="truncate font-bold">{r.name}</span>
                  <span className="flex-shrink-0 text-muted">
                    {r.rides} ride{r.rides === 1 ? "" : "s"} · {r.km.toFixed(1)} km
                  </span>
                </p>
              ))}
            </div>
          )}

          <p className="mt-3 text-center text-[11px] text-muted">Flagged rides ({flagSpeedKmh} km/h or faster) don't count.</p>
        </div>
      )}
    </div>
  );
}
