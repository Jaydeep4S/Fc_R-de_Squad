import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./platform.js";

// GPS for a ride. In the app, the phone's own location service keeps running
// with the screen off or another app open (Android shows a "Tracking your
// ride" notification meanwhile), like Strava. In a browser it's the browser's
// GPS, which stops when the screen goes off.
const BackgroundGeolocation = registerPlugin("BackgroundGeolocation");

// Calls onFix({ coords: { latitude, longitude, accuracy, speed }, timestamp })
// for every fix, the same shape as the browser's watchPosition, and
// onError({ code, message }) on failure. Returns a function that stops it.
export function watchRideLocation(onFix, onError) {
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
  BackgroundGeolocation.addWatcher(
    {
      backgroundTitle: "FC Ride Squad: tracking your ride",
      backgroundMessage: "Your ride keeps recording with the screen off. Open the app to pause or end it.",
      requestPermissions: true,
      stale: false,
      distanceFilter: 0,
    },
    (location, error) => {
      if (stopped) return;
      if (error) {
        onError({
          // 1 = permission denied, like the browser's PERMISSION_DENIED.
          code: error.code === "NOT_AUTHORIZED" ? 1 : 2,
          message: error.message || "Location unavailable.",
          openSettings: error.code === "NOT_AUTHORIZED" ? () => BackgroundGeolocation.openSettings() : null,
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

  return () => {
    stopped = true;
    if (watcherId != null) BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
  };
}
