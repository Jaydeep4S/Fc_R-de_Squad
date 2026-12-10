import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { LocalNotifications } from "@capacitor/local-notifications";
import { isNativeApp } from "./platform.js";
import { installOfflineFetch } from "./offlineFetch.js";

// App-only behaviour, set up once at start. Does nothing in a browser.
export function setUpNativeApp() {
  if (!isNativeApp()) return;
  document.documentElement.classList.add("native-app");
  installOfflineFetch();
  // Dark status-bar icons (time, network, battery) on the app's light background.
  SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {});

  // Android's back button: go back a page, and on the first page send the app
  // to the background instead of closing it, so a ride keeps recording.
  App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else App.minimizeApp();
  });
}

// Android 13+ asks before an app may show notifications, and the "tracking
// your ride" notification is what keeps GPS running with the screen off.
// Asked once, when the rider first starts a ride.
export async function askForTrackingNotification() {
  if (!isNativeApp()) return;
  try {
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted") await LocalNotifications.requestPermissions();
  } catch {
    // Older Android, or no notification support: tracking still works.
  }
}
