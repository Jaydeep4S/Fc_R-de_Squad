import { useMemo, useState } from "react";
import LapTable from "./LapTable.jsx";
import { computeLaps } from "../lib/laps.js";

const SIZES = [1, 5];
const PREF_KEY = "fc_split_km";

function loadPref() {
  try {
    const saved = Number(localStorage.getItem(PREF_KEY));
    return SIZES.includes(saved) ? saved : 1;
  } catch {
    return 1;
  }
}

// Speed for every km (or every 5 km) of a ride, with a switch between the two.
export default function Splits({ path, live = false }) {
  const [lapKm, setLapKm] = useState(loadPref);
  const laps = useMemo(() => computeLaps(path, lapKm), [path, lapKm]);

  function choose(km) {
    setLapKm(km);
    try {
      localStorage.setItem(PREF_KEY, String(km));
    } catch {
      // storage unavailable — the choice lasts for this page only
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-display text-sm font-extrabold text-ink">⏱️ Splits</p>
        <div className="flex rounded-full bg-surface p-0.5 text-xs font-bold">
          {SIZES.map((km) => (
            <button
              key={km}
              onClick={() => choose(km)}
              aria-pressed={lapKm === km}
              className={`rounded-full px-3 py-1 transition ${lapKm === km ? "bg-primary text-white" : "text-muted"}`}
            >
              {km} km
            </button>
          ))}
        </div>
      </div>
      <LapTable laps={laps} lapKm={lapKm} live={live} />
    </div>
  );
}
