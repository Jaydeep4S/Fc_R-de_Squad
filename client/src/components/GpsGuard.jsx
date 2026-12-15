import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getAdminToken } from "../api.js";
import { getAdminRiderId, getMyRiderId } from "../lib/myRider.js";
import { guardGps, turnOnGps, useGpsState } from "../lib/gpsGuard.js";
import { isNativeApp } from "../lib/platform.js";

// GPS is for riders: not admin pages, an admin looking at someone's tracker,
// or a phone no rider uses yet.
function isRiderPage(pathname) {
  if (pathname.startsWith("/admin")) return false;
  const tracker = pathname.match(/^\/rides\/([^/]+)/);
  if (tracker) return !getAdminToken() || getAdminRiderId() === tracker[1];
  return !!getMyRiderId();
}

// Keeps GPS on while a rider uses the app. If it's off or not allowed, this
// covers the app until it's on. They can still get past it, since SOS and
// calling the squad have to work even when GPS can't; a red button then stays.
export default function GpsGuard() {
  const active = isRiderPage(useLocation().pathname);
  const state = useGpsState();
  const [passed, setPassed] = useState(false);

  useEffect(() => (active ? guardGps() : undefined), [active]);
  useEffect(() => {
    if (state === "ok") setPassed(false); // switched off again later: cover again
  }, [state]);

  if (!active || (state !== "off" && state !== "denied")) return null;
  const off = state === "off";

  if (passed) {
    return (
      <button
        type="button"
        onClick={() => turnOnGps()}
        className="safe-bottom-bar fixed left-3 z-30 rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-soft"
      >
        📍 GPS is off: turn on
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="gps-title"
      className="fixed inset-0 z-[45] flex items-center justify-center bg-night/80 p-5"
    >
      <div className="w-full max-w-sm rounded-[28px] bg-white p-6 text-center shadow-soft">
        <p className="text-5xl">📍</p>
        <h2 id="gps-title" className="mt-3 font-display text-xl font-extrabold text-ink">
          {off ? "Turn on GPS" : "Allow location"}
        </h2>
        <p className="mt-2 text-sm text-muted">
          GPS must stay on while you use FC Ride Squad. It records your ride, shows you on the squad map and tells
          others where you are in an SOS.
        </p>
        {!off && (
          <p className="mt-2 text-sm text-muted">
            {isNativeApp()
              ? "If your phone opens its settings, choose Permissions, Location, and allow it with precise location on."
              : "If your browser doesn't ask, allow location for this site in its settings, then come back."}
          </p>
        )}
        <button type="button" autoFocus onClick={() => turnOnGps()} className="btn-primary mt-5 w-full py-3 text-lg">
          {off ? "Turn on GPS" : "Allow location"}
        </button>
        <button type="button" onClick={() => setPassed(true)} className="mt-3 w-full py-2 text-xs font-bold text-muted underline">
          Emergency? Continue without GPS
        </button>
      </div>
    </div>
  );
}
