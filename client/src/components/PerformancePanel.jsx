import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import Avatar from "./Avatar.jsx";
import { getMyRiderId } from "../lib/myRider.js";
import { useSettings } from "../lib/useSettings.js";
import { formatDuration, localDayRange, shiftDateInput, toDateInput } from "../lib/rideMath.js";
import { medalFor } from "../lib/medals.js";
import { useTodayPerformance } from "../lib/useTodayRanks.js";

function clock(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function day(iso) {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

// "Sat 13 Dec · 6:00 am – 10:30 am", or "… – now" while it runs.
export function raceTimes(session) {
  const end = session.endsAt ? clock(session.endsAt) : "no end set";
  return `${day(session.startsAt)} · ${clock(session.startsAt)} – ${session.state === "live" ? (session.endsAt ? `${end} (live)` : "now (live)") : end}`;
}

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

// A race day's local date ("2026-12-13"), for the date inputs.
const raceDate = (session) => toDateInput(new Date(session.startsAt));

// Gold, silver and bronze on a podium: 2nd, 1st, 3rd, the winner highest.
function Podium({ ranking, myRiderId }) {
  const top = ranking.slice(0, 3);
  if (!top.length) return null;
  const order = [top[1], top[0], top[2]];
  const heights = ["h-16", "h-24", "h-12"];
  const places = [2, 1, 3];
  return (
    <div className="mt-4 grid grid-cols-3 items-end gap-2" aria-label="Top three">
      {order.map((r, i) => {
        const medal = medalFor(places[i]);
        if (!r) return <div key={places[i]} />;
        return (
          <div key={r.riderId} className="flex min-w-0 flex-col items-center text-center">
            <span className="text-2xl">{medal.emoji}</span>
            <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={places[i] === 1 ? 14 : 12} rounded="rounded-full" />
            <p className="mt-1 w-full truncate font-display text-sm font-extrabold text-ink">
              {r.name.split(" ")[0]}
              {r.riderId === myRiderId && <span className="text-xs text-primary"> (you)</span>}
            </p>
            <p className="font-display text-xs font-extrabold text-primary">{r.km.toFixed(1)} km</p>
            <div
              className={`mt-1 flex w-full items-start justify-center rounded-t-xl pt-1 font-display text-lg font-extrabold ${heights[i]}`}
              style={{ background: medal.hex, color: "#0f172a" }}
            >
              {places[i]}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DateRange({ from, to, min, max, onFrom, onTo }) {
  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <label className="block">
        <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted">From</span>
        <input
          type="date"
          className="input px-3 py-2 text-sm"
          value={from}
          min={min}
          max={to}
          onChange={(e) => e.target.value && onFrom(e.target.value)}
          aria-label="From date"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted">To</span>
        <input
          type="date"
          className="input px-3 py-2 text-sm"
          value={to}
          min={from || min}
          max={max}
          onChange={(e) => e.target.value && onTo(e.target.value)}
          aria-label="To date"
        />
      </label>
    </div>
  );
}

// Two views:
//  - Race (cyclothon): one race day's ranking (only km between the admin's
//    start and end that day), with its top three on a podium; or the overall
//    race ranking, adding up the race days between the chosen dates.
//  - Practice: any other riding, by date range, as on a normal day.
// Opens on Race on a race day, otherwise on Practice.
export default function PerformancePanel() {
  const { flagSpeedKmh } = useSettings();
  const today = toDateInput();
  const todayData = useTodayPerformance();
  const races = (todayData?.races || []).filter((r) => r.state !== "upcoming");
  const todayRaceId = todayData?.race?.sessions?.[0]?.id ?? null;
  const firstRaceDate = races.length ? raceDate(races[0]) : today;
  const lastRaceDate = races.length ? raceDate(races[races.length - 1]) : today;

  const [view, setView] = useState(todayRaceId ? "race" : "practice");
  // A race session's id, or "overall" for the race days between raceFrom and raceTo.
  const [raceId, setRaceId] = useState(todayRaceId);
  const [raceFrom, setRaceFrom] = useState(firstRaceDate);
  const [raceTo, setRaceTo] = useState(lastRaceDate);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  // Today's race opens first, once we know of it, unless the rider has picked something.
  const pickedRef = useRef(todayRaceId != null);
  useEffect(() => {
    if (pickedRef.current || !todayData) return;
    pickedRef.current = true;
    if (todayRaceId) {
      setView("race");
      setRaceId(todayRaceId);
    }
    setRaceFrom(firstRaceDate);
    setRaceTo(lastRaceDate);
  }, [todayData, todayRaceId, firstRaceDate, lastRaceDate]);

  const raceView = view === "race" && races.length > 0;
  const pickedRace = raceView && raceId !== "overall" ? races.find((r) => r.id === raceId) || races[races.length - 1] : null;
  const overallRaces = races.filter((r) => raceDate(r) >= raceFrom && raceDate(r) <= raceTo);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const myRiderId = getMyRiderId();

  const request = !raceView
    ? `dates:${from}:${to}`
    : pickedRace
      ? `race:${pickedRace.id}`
      : `overall:${raceFrom}:${raceTo}`;
  // A live race refreshes along with today's data.
  const liveTick = raceView && races.some((r) => r.state === "live") ? todayData : null;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    let load;
    if (!raceView) load = api.getPerformance(from ? localDayRange(from).from : null, localDayRange(to).to);
    else if (pickedRace) load = api.getRacePerformance(pickedRace.id);
    else load = api.getRacePerformance("all", localDayRange(raceFrom).from, localDayRange(raceTo).to);
    load
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err instanceof TypeError ? "No signal — can't load performance right now." : err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [request, liveTick]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickView(next) {
    pickedRef.current = true;
    setView(next);
  }
  function pickRace(id) {
    pickedRef.current = true;
    setRaceId(id);
  }

  // Keep a range the right way round whichever end is edited.
  function changeFrom(value) {
    pickedRef.current = true;
    setFrom(value);
    if (value > to) setTo(value > today ? today : value);
  }
  function changeTo(value) {
    pickedRef.current = true;
    const next = value > today ? today : value;
    setTo(next);
    if (from && from > next) setFrom(next);
  }
  function changeRaceFrom(value) {
    setRaceFrom(value);
    if (value > raceTo) setRaceTo(value);
  }
  function changeRaceTo(value) {
    setRaceTo(value);
    if (value < raceFrom) setRaceFrom(value);
  }

  const section = data?.day;
  const isSingleDay = from && from === to;
  const raceLive = raceView && data?.race?.live;
  const tab = "flex-1 rounded-xl px-3 py-2 text-sm font-bold transition";

  return (
    <div>
      {races.length > 0 && (
        <div className="mb-3 flex gap-1 rounded-2xl bg-surface p-1" role="tablist">
          <button role="tab" aria-selected={raceView} onClick={() => pickView("race")} className={`${tab} ${raceView ? "bg-night text-white" : "text-ink"}`}>
            🏁 Race
          </button>
          <button role="tab" aria-selected={!raceView} onClick={() => pickView("practice")} className={`${tab} ${!raceView ? "bg-white text-ink shadow-card" : "text-ink"}`}>
            🚴 Practice
          </button>
        </div>
      )}

      {raceView ? (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[...races, { id: "overall", name: "🏆 Overall" }].map((r) => {
              const active = r.id === "overall" ? !pickedRace : pickedRace?.id === r.id;
              return (
                <button
                  key={r.id}
                  onClick={() => pickRace(r.id)}
                  aria-pressed={active}
                  className={`pill flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs transition ${active ? "bg-night text-white" : "bg-surface text-ink"}`}
                >
                  {r.state === "live" && <span className="h-2 w-2 rounded-full bg-red-500" />}
                  {r.name}
                </button>
              );
            })}
          </div>
          {pickedRace ? (
            <p className="mt-2 text-center text-xs font-bold text-muted">
              {pickedRace.name} · {raceTimes(pickedRace)}
            </p>
          ) : (
            <>
              <DateRange from={raceFrom} to={raceTo} min={firstRaceDate} max={lastRaceDate} onFrom={changeRaceFrom} onTo={changeRaceTo} />
              <p className="mt-2 text-center text-xs font-bold text-muted">
                {overallRaces.length
                  ? `Overall of ${overallRaces.map((r) => r.name).join(", ")}: race time only`
                  : "No race days between these dates."}
              </p>
            </>
          )}
          {raceLive && (
            <p className="mt-1 text-center text-[11px] font-bold text-red-600">● Live: km still being ridden count, updated every 20 s</p>
          )}
        </>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {presets(today).map((p) => {
              const active = p.from === from && p.to === to;
              return (
                <button
                  key={p.label}
                  onClick={() => {
                    pickedRef.current = true;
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
          <DateRange from={from} to={to} max={today} onFrom={changeFrom} onTo={changeTo} />
          <p className="mt-2 text-center text-xs font-bold text-muted">{rangeLabel(from, to, today)}</p>
        </>
      )}

      {loading && !data && <p className="py-8 text-center text-sm text-muted">Loading…</p>}
      {error && <p className="mt-3 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      {section && (
        <div className={loading ? "opacity-60 transition" : "transition"}>
          {section.ranking.length > 0 ? (
            <>
              {raceView && <Podium ranking={section.ranking} myRiderId={myRiderId} />}
              <div className="mb-2 mt-4 flex items-baseline justify-between">
                <p className="font-display text-sm font-extrabold text-ink">
                  {raceView ? (pickedRace ? `${pickedRace.name} ranking` : "Overall race ranking") : "Ranking"}
                </p>
                <p className="text-xs text-muted">
                  {section.totals.riders} rider{section.totals.riders === 1 ? "" : "s"} · {section.totals.km.toFixed(1)} squad km
                </p>
              </div>
              <ol className="space-y-1.5">
                {section.ranking.map((r, i) => {
                  const medal = medalFor(i + 1);
                  const isMe = r.riderId === myRiderId;
                  return (
                    <li
                      key={r.riderId}
                      className={`flex items-center gap-3 rounded-2xl p-2.5 ${medal ? medal.row : isMe ? "bg-primary/10" : "bg-surface/60"}`}
                    >
                      <span
                        aria-label={medal ? `${medal.name}, place ${i + 1}` : `Place ${i + 1}`}
                        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full font-display text-sm font-extrabold ${
                          medal ? `${medal.badge} text-base` : "bg-white text-muted"
                        }`}
                      >
                        {medal ? medal.emoji : i + 1}
                      </span>
                      <Avatar src={api.photoUrl(r.riderId)} name={r.name} size={10} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-sm font-bold text-ink">
                          {r.name}
                          {isMe && <span className="ml-1 text-xs font-extrabold text-primary">(you)</span>}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {r.liveKm > 0 && <span className="font-bold text-red-600">● riding · </span>}
                          {r.rides} ride{r.rides === 1 ? "" : "s"} · {formatDuration(r.seconds)} · {r.avgKmh.toFixed(1)} km/h
                        </p>
                      </div>
                      <span className="flex-shrink-0 font-display text-sm font-extrabold text-primary">{r.km.toFixed(1)} km</span>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <div className="mt-3 rounded-[24px] bg-surface p-6 text-center">
              <p className="text-3xl">🚴</p>
              <p className="mt-1 font-display font-bold text-ink">
                {raceView ? (pickedRace ? "No km in this race yet." : "No race km between these dates.") : isSingleDay ? "No rides on this day yet." : "No rides in this period."}
              </p>
              {(raceLive || (!raceView && to === today)) && <p className="text-sm text-muted">Start a ride and take the top spot!</p>}
            </div>
          )}

          <p className="mb-2 mt-4 font-display text-sm font-extrabold text-ink">Records</p>
          <div className="grid grid-cols-2 gap-2">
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
