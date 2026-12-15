import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./platform.js";

// GPS for a ride. In the app, the phone's own location service keeps running
// with the screen off or another app open (Android shows a "Tracking your
// ride" notification meanwhile), like Strava. In a browser it's the browser's
// GPS, which stops when the screen goes off.
const BackgroundGeolocation = registerPlugin("BackgroundGeolocation");

// The app's page in the phone's settings, where location can be allowed.
export const openLocationSettings = () => BackgroundGeolocation.openSettings().catch(() => {});

// Calls onFix({ coords: { latitude, longitude, accuracy, speed }, timestamp })
// for every fix, the same shape as the browser's watchPosition, and
// onError({ code, message }) on failure. Returns a function that stops it.
// `background: false` is for just showing the position while the app is open.
export function watchRideLocation(onFix, onError, { background = true } = {}) {
  if (!isNativeApp()) {
    if (!navigator.geolocation) {
      onError({ code: 0, message: "This browser doesn't support location tracking." });
      return () => {};
    }
    const id = navigator.geolocation.watchPosition(onFix, onError, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 30000,
    });
    return () => navigator.geolocation.clearWatch(id);
  }

  let stopped = false;
  let watcherId = null;
  let retryTimer = null;
  const start = () => BackgroundGeolocation.addWatcher(
    {
      ...(background && {
        backgroundTitle: "FC Ride Squad: tracking your ride",
        backgroundMessage: "Your ride keeps recording with the screen off. Open the app to pause or end it.",
      }),
      requestPermissions: true,
      stale: false,
      distanceFilter: 0,
    },
    (location, error) => {
      if (stopped) return;
      if (error) {
        if (/service not running/i.test(error.message || "")) {
          // The app has only just opened: its location service isn't up yet.
          retryTimer = setTimeout(start, 1000);
          return;
        }
        onError({
          // 1 = permission denied, like the browser's PERMISSION_DENIED.
          code: error.code === "NOT_AUTHORIZED" ? 1 : 2,
          message: error.message || "Location unavailable.",
          openSettings: error.code === "NOT_AUTHORIZED" ? openLocationSettings : null,
        });
        return;
      }
      if (!location) return;
      onFix({
        coords: {
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy,
          speed: location.speed,
        },
        timestamp: location.time || Date.now(),
      });
    }
  )
    .then((id) => {
      watcherId = id;
      if (stopped) BackgroundGeolocation.removeWatcher({ id }).catch(() => {});
    })
    .catch((err) => onError({ code: 2, message: err?.message || "Location unavailable." }));
  start();

  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    if (watcherId != null) BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
  };
}
