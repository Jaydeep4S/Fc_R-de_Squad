import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// `vite build --mode android` builds the Android app (see capacitor.config.json):
// the app ships its own files, so it lives at "/" and needs no service worker.
export default defineConfig(({ mode }) => {
const nativeApp = mode === "android";
const base = !nativeApp && process.env.GITHUB_REPOSITORY === "Jaydeep4S/Fc_R-de_Squad"
  ? "/Fc_R-de_Squad/"
  : "/";

return {
  base,
  plugins: [
    react(),
    !nativeApp && VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["logo-icon.png", "logo-full.jpg"],
      manifest: {
        name: "FC RIDE SQUAD",
        short_name: "FC Ride Squad",
        description: "Registration, live tracking, and ride board for a 450km group ride.",
        theme_color: "#0D9488",
        background_color: "#EEF2F6",
        display: "standalone",
        start_url: base,
        icons: [
          { src: `${base}pwa-192.png`, sizes: "192x192", type: "image/png" },
          { src: `${base}pwa-512.png`, sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        // Precache the built app shell so the tracker page can open with no
        // signal at all, as long as it's been visited once before.
        globPatterns: ["**/*.{js,css,html,ico,png,jpg,svg}"],
        navigateFallback: `${base}index.html`,
        runtimeCaching: [
          {
            // Prefer fresh data, but fall back to the last-seen response
            // when offline (rider status, ride history, the board, etc.).
            // Writes (POST/PATCH) are never cached here — the app's own
            // localStorage queue in TrackRide.jsx handles those.
            urlPattern: ({ url, request }) => url.pathname.startsWith("/api/") && !url.pathname.endsWith("/squad-live") && !url.pathname.startsWith("/api/watch/") && request.method === "GET",
            handler: "NetworkFirst",
            options: {
              cacheName: "api-get-cache",
              networkTimeoutSeconds: 4,
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
      },
    },
  },
};
});
