import { Capacitor } from "@capacitor/core";

// True inside the Android/iOS app (Capacitor), false in a browser.
export const isNativeApp = () => Capacitor.isNativePlatform();

// Whether the rider is using an installed app (the native app, or the website
// added to the home screen) rather than a browser tab.
export const isInstalledApp = () =>
  isNativeApp() || !!window.matchMedia?.("(display-mode: standalone)").matches;

// A link to one of the website's pages, to share with someone (a rider's
// tracker link). Inside the app the page's own address is the phone itself,
// so the website's public address (VITE_PUBLIC_URL) is used instead.
export function publicPageUrl(path) {
  const site = (import.meta.env.VITE_PUBLIC_URL || `${window.location.origin}${import.meta.env.BASE_URL}`).replace(
    /\/+$/,
    ""
  );
  return `${site}/${path.replace(/^\/+/, "")}`;
}
