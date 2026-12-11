// In the app there's no service worker, so this does its job for API reads:
// every successful GET /api/... response is kept on the phone, and when
// there's no signal the last copy is used instead (rider name, ride history,
// ride rules, the board…). Writes are never cached: the tracker queues those
// itself and syncs them later.
const PREFIX = "fc_api_cache:";
const MAX_ENTRIES = 80;
const MAX_BODY_CHARS = 300000;
const SLOW_NETWORK_MS = 6000; // use the saved copy rather than wait longer

function isCachableGet(url, init) {
  const method = (init?.method || "GET").toUpperCase();
  return method === "GET" && /\/api\//.test(url) && !/\/api\/admin\//.test(url) &&
    !/\/squad-live$/.test(url) && // keeps its own copy, marked as old
    !/\/api\/watch\//.test(url);
}

function readCache(url) {
  try {
    const raw = localStorage.getItem(PREFIX + url);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(url, status, body) {
  if (body.length > MAX_BODY_CHARS) return;
  try {
    localStorage.setItem(PREFIX + url, JSON.stringify({ status, body, at: Date.now() }));
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length > MAX_ENTRIES) {
      keys
        .map((k) => [k, JSON.parse(localStorage.getItem(k) || "{}").at || 0])
        .sort((a, b) => a[1] - b[1])
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach(([k]) => localStorage.removeItem(k));
    }
  } catch {
    // Storage full: the ride queue matters more than this copy.
  }
}

const cachedResponse = ({ status, body }) =>
  new Response(body, { status, headers: { "Content-Type": "application/json", "X-From-Phone-Cache": "1" } });

export function installOfflineFetch() {
  const nativeFetch = window.fetch.bind(window);
  // With no internet a browser's fetch fails with a TypeError, which is how
  // the rest of the app tells "offline" from "the server said no". The app's
  // own networking fails with other errors, so make them the same.
  const networkFetch = (input, init) =>
    nativeFetch(input, init).catch((err) => {
      throw err instanceof TypeError ? err : new TypeError(err?.message || "Network request failed");
    });
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input?.url || String(input);
    if (!isCachableGet(url, init)) return networkFetch(input, init);

    const cached = readCache(url);
    const network = networkFetch(input, init).then(async (res) => {
      if (res.ok) writeCache(url, res.status, await res.clone().text());
      return res;
    });
    if (!cached) return network;

    // Have a saved copy: use it if the network fails or is very slow.
    const slow = new Promise((resolve) => setTimeout(() => resolve(null), SLOW_NETWORK_MS));
    try {
      const res = await Promise.race([network, slow]);
      return res || cachedResponse(cached);
    } catch {
      return cachedResponse(cached);
    }
  };
}
