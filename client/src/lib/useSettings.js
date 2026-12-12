import { useEffect, useState } from "react";
import { api } from "../api.js";

// Ride rules set by the admin: the flag speed, the lap distance, and how
// often the tracker says the km completed and the place crossed (km; 0 = never). The last
// known values are kept on the phone, so the tracker still knows them offline.
export const DEFAULT_SETTINGS = { flagSpeedKmh: 25, lapKm: 5, announceKm: 5, announcePlaceKm: 5 };
const KEY = "fc_settings";
const listeners = new Set();
let request = null;

export function getCachedSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && saved.flagSpeedKmh > 0 && saved.lapKm > 0) return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    // ignore bad or missing storage
  }
  return DEFAULT_SETTINGS;
}

// Remembers new values and updates every page using them.
export function storeSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage unavailable
  }
  for (const listener of listeners) listener(settings);
}

export function useSettings() {
  const [settings, setSettings] = useState(getCachedSettings);
  useEffect(() => {
    listeners.add(setSettings);
    if (!request) {
      request = api
        .getSettings()
        .then((s) => {
          if (s && s.flagSpeedKmh > 0 && s.lapKm > 0) storeSettings({ ...DEFAULT_SETTINGS, ...s });
        })
        .catch(() => {}) // offline: keep the cached values
        .finally(() => setTimeout(() => (request = null), 60000));
    }
    return () => listeners.delete(setSettings);
  }, []);
  return settings;
}
