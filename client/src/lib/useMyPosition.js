import { useCallback, useEffect, useState } from "react";
import { watchRideLocation } from "./rideGps.js";

// Set once the rider has agreed to show their location, so later visits show
// it straight away (some phones can't tell us in advance that it's allowed).
const ALLOWED_KEY = "fc_show_my_location";

function rememberAllowed(allowed) {
  try {
    if (allowed) localStorage.setItem(ALLOWED_KEY, "1");
    else localStorage.removeItem(ALLOWED_KEY);
  } catch {
    // private browsing: ask again next time
  }
}

function wasAllowed() {
  try {
    return localStorage.getItem(ALLOWED_KEY) === "1";
  } catch {
    return false;
  }
}

// Where this phone is, from its own GPS (no internet needed), kept up to date
// while the page is on screen. `rideFix` is the ride's own GPS position, which
// is used instead while a ride is being tracked. Never asks for permission by
// itself: call `locate` from a button for that.
export function useMyPosition(rideFix, tracking) {
  const [fix, setFix] = useState(null); // { lat, lng, accuracy, at }
  const [allowed, setAllowed] = useState(wasAllowed);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    // (Not after a refusal: location may be off for the whole phone.)
    if (allowed || denied || !navigator.permissions) return undefined;
    let alive = true;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => alive && status.state === "granted" && setAllowed(true))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [allowed, denied]);

  // Starting a ride asks for location, so a ride position means it's allowed.
  const riding = !!rideFix;
  useEffect(() => {
    if (!riding) return;
    rememberAllowed(true);
    setAllowed(true);
    setDenied(false);
  }, [riding]);

  useEffect(() => {
    if (tracking || !allowed) return undefined;
    let stopWatch = null;
    const start = () => {
      if (stopWatch || document.visibilityState !== "visible") return;
      stopWatch = watchRideLocation(
        ({ coords, timestamp }) => {
          rememberAllowed(true);
          setDenied(false);
          setFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp || Date.now() });
        },
        (err) => {
          if (err.code !== 1) return; // no fix yet: the phone keeps trying
          rememberAllowed(false);
          setAllowed(false);
          setDenied(true);
        },
        { background: false }
      );
    };
    const stop = () => {
      stopWatch?.();
      stopWatch = null;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tracking, allowed]);

  const locate = useCallback(() => {
    setDenied(false);
    setAllowed(true);
  }, []);

  // Whichever is newer, unless a ride is on.
  const best = tracking || !fix || (rideFix && rideFix.at > fix.at) ? rideFix : fix;
  return { fix: best || null, locate, denied, waiting: allowed && !best };
}
