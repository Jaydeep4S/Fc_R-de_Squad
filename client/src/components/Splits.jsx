import { memo, useMemo, useState } from "react";
import LapTable from "./LapTable.jsx";
import { computeLaps } from "../lib/laps.js";
import { useSettings } from "../lib/useSettings.js";

const PREF_KEY = "fc_split_mode"; // "km" or "lap"

function loadPref() {
  try {
    return localStorage.getItem(PREF_KEY) === "lap" ? "lap" : "km";
  } catch {
    return "km";
  }
}

// Speed for every km, or for every lap (the lap distance the admin set), with
// a switch between the two.
function Splits({ path, live = false }) {
  const { lapKm: adminLapKm } = useSettings();
  const [mode, setMode] = useState(loadPref);
  const sizes = adminLapKm === 1 ? [{ mode: "km", km: 1 }] : [{ mode: "km", km: 1 }, { mode: "lap", km: adminLapKm }];
  const lapKm = mode === "lap" && adminLapKm !== 1 ? adminLapKm : 1;
  const laps = useMemo(() => computeLaps(path, lapKm), [path, lapKm]);

  function choose(next) {
    setMode(next);
    try {
      localStorage.setItem(PREF_KEY, next);
    } catch {
      // storage unavailable — the choice lasts for this page only
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-display text-sm font-extrabold text-ink">⏱️ Splits</p>
        <div className="flex rounded-full bg-surface p-0.5 text-xs font-bold">
          {sizes.map((s) => (
            <button
              key={s.mode}
              onClick={() => choose(s.mode)}
              aria-pressed={lapKm === s.km}
              className={`rounded-full px-3 py-1 transition ${lapKm === s.km ? "bg-primary text-white" : "text-muted"}`}
            >
              {s.km} km
            </button>
          ))}
        </div>
      </div>
      <LapTable laps={laps} lapKm={lapKm} live={live} />
    </div>
  );
}

export default memo(Splits);
