import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getAdminToken, isSessionError, setAdminToken } from "../api.js";
import { storeSettings, useSettings } from "../lib/useSettings.js";

const SPEED_PRESETS = [20, 25, 30, 35];
const LAP_PRESETS = [5, 10, 15, 20];
const ANNOUNCE_PRESETS = [0, 1, 2, 5, 10];

function RuleField({ id, label, hint, unit, value, onChange, presets, min, max }) {
  return (
    <div>
      <label htmlFor={id} className="block font-display text-sm font-extrabold text-ink">
        {label}
      </label>
      <p className="text-xs text-muted">{hint}</p>
      <div className="mt-2 flex items-center gap-2">
        <input
          id={id}
          className="input w-32"
          type="number"
          inputMode="decimal"
          step="0.5"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <span className="font-bold text-muted">{unit}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(String(p))}
            aria-pressed={Number(value) === p}
            className={`pill px-3 py-1.5 ${Number(value) === p ? "bg-primary text-white" : "bg-surface text-ink"}`}
          >
            {p} {unit}
          </button>
        ))}
      </div>
    </div>
  );
}

// Admin page for the ride rules: the flag speed and the lap distance.
export default function AdminRideRules() {
  const navigate = useNavigate();
  const current = useSettings();
  const [speed, setSpeed] = useState(String(current.flagSpeedKmh));
  const [lap, setLap] = useState(String(current.lapKm));
  const [announce, setAnnounce] = useState(String(current.announceKm));
  const [announcePlace, setAnnouncePlace] = useState(String(current.announcePlaceKm));
  // null = follow the default: re-check when the speed changes.
  const [recheckChoice, setRecheck] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!getAdminToken()) navigate("/admin");
  }, [navigate]);

  // Show the server's values once they arrive, unless the admin started typing.
  useEffect(() => {
    if (touched) return;
    setSpeed(String(current.flagSpeedKmh));
    setLap(String(current.lapKm));
    setAnnounce(String(current.announceKm));
    setAnnouncePlace(String(current.announcePlaceKm));
  }, [current, touched]);

  const speedChanged = Number(speed) !== current.flagSpeedKmh;
  const recheck = recheckChoice ?? speedChanged;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const data = await api.adminSaveSettings({
        flagSpeedKmh: Number(speed),
        lapKm: Number(lap),
        announceKm: Number(announce),
        announcePlaceKm: Number(announcePlace),
        recheck,
      });
      storeSettings(data.settings);
      setTouched(false);
      setRecheck(null);
      setResult(data);
    } catch (err) {
      if (isSessionError(err)) {
        setAdminToken(null);
        navigate("/admin");
        return;
      }
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (setter) => (value) => {
    setTouched(true);
    setResult(null);
    setter(value);
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink">Ride Rules ⚙️</h1>
          <p className="text-sm text-muted">Applies to every rider straight away.</p>
        </div>
        <Link to="/admin/dashboard" className="btn-ghost px-4 py-2 text-sm">
          ← Dashboard
        </Link>
      </div>

      <form onSubmit={save} className="card space-y-6 p-5">
        <div data-tour="rules-flag">
          <RuleField
            id="flag-speed"
            label="🚩 Flag rides at or faster than"
            hint="A ride is flagged when its average is at or above this, or it stays at or above it for a full minute. Flagged rides don't count for best performers."
            unit="km/h"
            value={speed}
            onChange={edit(setSpeed)}
            presets={SPEED_PRESETS}
            min={5}
            max={100}
          />
          <label className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1"
              checked={recheck}
              onChange={(e) => setRecheck(e.target.checked)}
            />
            <span>
              <span className="font-bold">Re-check all saved rides</span> with {speedChanged ? "the new" : "this"}{" "}
              limit. Rides under it are un-flagged and rides at or over it are flagged. Rides where the phone lost
              GPS (screen off) are measured again, with the road filled in. Leave unticked to apply it to new rides
              only.
            </span>
          </label>
        </div>

        <div data-tour="rules-lap">
          <RuleField
            id="lap-km"
            label="⏱️ Lap distance"
            hint="Riders see their speed for every km and for every lap of this length."
            unit="km"
            value={lap}
            onChange={edit(setLap)}
            presets={LAP_PRESETS}
            min={1}
            max={100}
          />
        </div>

        <RuleField
          id="announce-km"
          label="🎉 Announce km completed every"
          hint={'While riding, riders hear "Congratulations, you have completed 10 kilometres." 0 turns it off.'}
          unit="km"
          value={announce}
          onChange={edit(setAnnounce)}
          presets={ANNOUNCE_PRESETS}
          min={0}
          max={100}
        />

        <RuleField
          id="announce-place-km"
          label="📍 Announce place crossed every"
          hint={'While riding, riders hear "You have crossed Adajan." (needs internet for the name). 0 turns it off.'}
          unit="km"
          value={announcePlace}
          onChange={edit(setAnnouncePlace)}
          presets={ANNOUNCE_PRESETS}
          min={0}
          max={100}
        />

        {error && <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}
        {result && (
          <div className="rounded-2xl bg-emerald-50 p-3 text-sm text-ink">
            <p className="font-bold text-emerald-700">
              ✅ Saved. Rides at {result.settings.flagSpeedKmh} km/h or faster are flagged; laps are{" "}
              {result.settings.lapKm} km.
            </p>
            {result.recheck && (
              <p className="mt-1">
                Re-checked {result.recheck.checked} rides: {result.recheck.nowFlagged} newly flagged,{" "}
                {result.recheck.cleared} un-flagged
                {result.recheck.repaired > 0 && `, ${result.recheck.repaired} re-measured after GPS gaps`}.{" "}
                <Link to="/admin/flagged" className="font-bold text-primary">
                  See flagged rides →
                </Link>
              </p>
            )}
            {result.recheck?.gapsFailed > 0 && (
              <p className="mt-1 text-amber-700">
                The road couldn't be found for {result.recheck.gapsFailed} GPS gap
                {result.recheck.gapsFailed > 1 ? "s" : ""} (no reply from the map service). Re-check again later to
                retry them.
              </p>
            )}
          </div>
        )}

        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy ? (recheck ? "Saving and re-checking rides…" : "Saving…") : "Save ride rules"}
        </button>
      </form>
    </div>
  );
}
