import { useSyncExternalStore } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { isNativeApp } from "./platform.js";
import { openLocationSettings, watchRideLocation } from "./rideGps.js";

// Keeps the phone's GPS on for as long as a rider has the app open, and knows
// when it isn't. The Android app can see the GPS switch itself and show the
// phone's "turn on location" pop-up (GpsSwitchPlugin.java); elsewhere we only
// learn of it when reading the position fails.
//   checking - not known yet
//   ok       - GPS is on and allowed
//   denied   - the rider hasn't allowed location
//   off      - allowed, but the phone's GPS is switched off
//   weak     - no position right now (browsers don't say why)
const GpsSwitch = registerPlugin("GpsSwitch");
const hasSwitch = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("GpsSwitch");

let state = "checking";
const listeners = new Set();

function setState(next) {
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useGpsState = () => useSyncExternalStore(subscribe, () => state);

let stopWatch = null;

function stopGps() {
  stopWatch?.();
  stopWatch = null;
}

// Reading the position is what keeps GPS on.
function startGps() {
  if (stopWatch) return;
  stopWatch = watchRideLocation(
    () => setState("ok"),
    (err) => {
      if (hasSwitch()) return; // the switch itself says what's wrong
      if (err.code === 1) {
        stopGps();
        setState("denied");
      } else if (err.code === 2 && state !== "denied") {
        setState("weak");
      }
    },
    { background: false }
  );
}

function applyStatus({ allowed, enabled }) {
  setState(!allowed ? "denied" : enabled ? "ok" : "off");
  if (allowed && enabled) startGps();
  else stopGps();
}

// Asks for whatever is missing. `byHand`: the rider pressed the button, so if
// the phone won't show its pop-up any more, its settings are opened.
export async function turnOnGps(byHand = true) {
  if (!hasSwitch()) {
    if (byHand && state === "denied" && isNativeApp()) return openLocationSettings();
    stopGps();
    return startGps(); // the browser asks, if it still may
  }
  try {
    let status = await GpsSwitch.status();
    if (!status.allowed) {
      status = await GpsSwitch.allow();
      if (!status.allowed && byHand) openLocationSettings();
    }
    if (status.allowed && !status.enabled) status = await GpsSwitch.turnOn();
    applyStatus(status);
  } catch {
    startGps();
  }
}

// Runs while a rider has the app open. Returns a function that ends it.
export function guardGps() {
  let ended = false;
  let removeNative = [];
  const listen = (plugin, event, handler) =>
    Promise.resolve(plugin.addListener(event, handler)).then((handle) => (ended ? handle.remove() : removeNative.push(handle)));

  // Coming back to the app, perhaps from the phone's settings. Only looks:
  // asking again here would pop up without end for someone who says no.
  const onReturn = () => {
    if (hasSwitch()) GpsSwitch.status().then((s) => !ended && applyStatus(s)).catch(() => {});
    else startGps();
  };

  if (isNativeApp()) {
    listen(App, "appStateChange", ({ isActive }) => (isActive ? onReturn() : stopGps()));
    if (hasSwitch()) {
      listen(GpsSwitch, "change", (status) => {
        const wasOn = state === "ok";
        applyStatus(status);
        if (wasOn && status.allowed && !status.enabled) turnOnGps(false); // just switched off
      });
    }
  }
  const onVisibility = () => (document.visibilityState === "visible" ? onReturn() : stopGps());
  if (!isNativeApp()) document.addEventListener("visibilitychange", onVisibility);
  turnOnGps(false);

  return () => {
    ended = true;
    removeNative.forEach((handle) => handle.remove());
    removeNative = [];
    document.removeEventListener("visibilitychange", onVisibility);
    stopGps();
    setState("checking");
  };
}
