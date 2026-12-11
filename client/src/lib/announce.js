import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { api } from "../api.js";
import { notifyOffScreen } from "./nativeApp.js";
import { chime } from "./siren.js";

// Spoken progress while riding: "You have crossed Manjalpur. Congratulations,
// you have completed 10 kilometres." The voice comes from the phone, so it
// works without internet (only the place name needs it).
const KEY = "fc_voice_off";
const PLACE_WAIT_MS = 5000; // don't hold the announcement up longer for a name

export function isVoiceOn() {
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}

export function setVoiceOn(on) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: back on next time
  }
  if (!on) TextToSpeech.stop().catch(() => {});
}

// Browsers only speak later on if they first spoke (even nothing) on a tap.
export function primeVoice() {
  try {
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(""));
  } catch {
    // no voice in this browser: chimes instead
  }
}

export async function speak(text) {
  if (!isVoiceOn()) return;
  try {
    await TextToSpeech.speak({ text, lang: "en-IN", rate: 1, volume: 1, category: "playback" });
  } catch (err) {
    if (err?.error === "interrupted" || err?.error === "canceled") return; // a newer announcement took over
    chime();
  }
}

const kmText = (km) => (Number.isInteger(km) ? String(km) : km.toFixed(1));
const kmSpoken = (km) => `${kmText(km)} ${km === 1 ? "kilometre" : "kilometres"}`;

// The milestone passed in going from `fromKm` to `toKm`, when there's one
// every `everyKm` (0 = none); null if none was. Several at once (after a GPS
// gap) count as the last one.
export function milestonePassed(fromKm, toKm, everyKm) {
  if (!(everyKm > 0)) return null;
  const steps = (km) => Math.floor(km / everyKm + 1e-9); // 1e-9: rounding, as in 0.3 / 0.1
  return steps(toKm) > steps(fromKm) ? Math.round(steps(toKm) * everyKm * 10) / 10 : null;
}

// Announces a milestone; `show(text)` puts it on screen.
export async function announceMilestone(km, [lat, lng], show) {
  const wait = new Promise((resolve) => setTimeout(() => resolve(null), PLACE_WAIT_MS));
  const place = await Promise.race([api.placeName(lat, lng).catch(() => null), wait]);
  const crossed = place ? `You have crossed ${place}. ` : "";
  const text = `${crossed}Congratulations, you have completed ${kmText(km)} km!`;
  show(text);
  notifyOffScreen(`🎉 ${kmText(km)} km completed`, text, { id: "ride-progress", name: "Ride progress", importance: 3 });
  speak(`${crossed}Congratulations, you have completed ${kmSpoken(km)}.`);
}

export function announceFinish(km) {
  const whole = Math.round(km * 10) / 10;
  if (whole >= 0.1) speak(`Ride finished. Congratulations, you have completed ${kmSpoken(whole)}.`);
}
