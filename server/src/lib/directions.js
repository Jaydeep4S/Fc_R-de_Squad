import { haversineKm } from "./geo.js";
import { ROUTING_PROFILE, ROUTING_TIMEOUT_MS, ROUTING_URL, routingEnabled } from "./gapFill.js";

// Routes from one position to another with their turns, for riders finding
// each other. They come from OpenStreetMap's bicycle routing, or from the
// service gapFill.js uses (car roads) when that has none. Only the positions
// are sent, with nothing that says whose they are. DIRECTIONS_URL picks
// another OSRM server; DIRECTIONS_URL=off turns directions off.
const DIRECTIONS_URL = (process.env.DIRECTIONS_URL || "https://routing.openstreetmap.de/routed-bike").replace(/\/+$/, "");
const SERVICES = [
  { base: `${DIRECTIONS_URL}/route/v1/driving`, cycling: true },
  ...(routingEnabled() ? [{ base: `${ROUTING_URL}/route/v1/${ROUTING_PROFILE}`, cycling: false }] : []),
];
const CYCLING_KMH = 15; // for times, when the service only knows cars
const SPACING_MS = 1000; // the public services allow one request a second
const MAX_WAITING = 8; // a longer queue would be answered too late to be useful

export const MAX_ROUTES = 3;
const MAX_LONGER = 1.5; // another way this much longer isn't worth offering
const MAX_SHARED = 0.7; // nor is one that's mostly the same road
const SAME_ROAD_KM = 0.03;
const MIN_OTHER_WAYS_KM = 1; // straight-line distance worth finding more for
const MAX_OTHER_WAYS_KM = 60;

const ARROWS = {
  left: "⬅️", "slight left": "↖️", "sharp left": "↙️",
  right: "➡️", "slight right": "↗️", "sharp right": "↘️",
  straight: "⬆️", uturn: "↩️",
};

function turnWords(modifier) {
  const [how, side] = modifier.split(" ");
  if (how === "slight") return `Bear ${side}`;
  if (how === "sharp") return `Turn sharp ${side}`;
  return `Turn ${modifier}`;
}

// One turn as { icon, text }, or null for steps that need nothing doing.
export function describeStep({ maneuver = {}, name }) {
  const { type, modifier, exit } = maneuver;
  const onto = name ? ` onto ${name}` : "";
  if (type === "depart" || type === "exit roundabout" || type === "exit rotary") return null;
  if (type === "arrive") return { icon: "📍", text: "You'll reach them" };
  if (type === "roundabout" || type === "rotary") {
    return { icon: "🔄", text: `At the roundabout, take exit ${exit || 1}${onto}` };
  }
  if (!modifier || modifier === "straight") {
    // A road changing its name, or carrying straight on, isn't a turn.
    return type === "turn" || type === "end of road" ? { icon: "⬆️", text: `Go straight${onto}` } : null;
  }
  if (modifier === "uturn") return { icon: "↩️", text: `Make a U-turn${onto}` };
  if (type === "new name" || type === "continue") return { icon: ARROWS[modifier], text: `Keep ${modifier.split(" ").pop()}${onto}` };
  if (["fork", "merge", "on ramp", "off ramp"].includes(type)) {
    return { icon: ARROWS[modifier], text: `Keep ${modifier.split(" ").pop()}${onto}` };
  }
  return { icon: ARROWS[modifier] || "⬆️", text: `${turnWords(modifier)}${onto}` };
}

// One OSRM route as { km, minutes, line: [[lat, lng]], steps: [{ km, icon, text }] },
// `km` in a step being how far along the route it comes. Null if unusable.
export function parseRoute(route, cycling = true) {
  const coordinates = route?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const steps = [];
  let metres = 0;
  const legs = route.legs || [];
  legs.forEach((leg, i) => {
    for (const step of leg.steps || []) {
      const viaPoint = step.maneuver?.type === "arrive" && i < legs.length - 1;
      const turn = viaPoint ? null : describeStep(step);
      if (turn) steps.push({ km: metres / 1000, ...turn });
      metres += step.distance || 0;
    }
  });
  const km = route.distance / 1000;
  return {
    km,
    minutes: cycling ? route.duration / 60 : (km / CYCLING_KMH) * 60,
    line: coordinates.map(([lng, lat]) => [lat, lng]),
    steps,
  };
}

let queue = Promise.resolve();
let waiting = 0;

// Runs `request` when its turn comes, SPACING_MS after the one before it went.
function inTurn(request) {
  if (waiting >= MAX_WAITING) return Promise.resolve(null);
  waiting += 1;
  const turn = queue.then(request);
  queue = queue.then(() => new Promise((resolve) => setTimeout(resolve, SPACING_MS)));
  return turn.finally(() => (waiting -= 1));
}

async function ask({ base, cycling }, positions, alternatives) {
  const path = positions.map(([lat, lng]) => `${lng},${lat}`).join(";");
  const url = `${base}/${path}?overview=full&geometries=geojson&steps=true${alternatives ? "&alternatives=3" : ""}`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "ride-tracker/1.0" },
      signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (data?.code !== "Ok") return [];
    return (data.routes || []).map((r) => parseRoute(r, cycling)).filter(Boolean);
  } catch {
    return [];
  }
}

async function routesThrough(positions, alternatives = false) {
  if (DIRECTIONS_URL.toLowerCase() === "off") return [];
  for (const service of SERVICES) {
    const routes = await inTurn(() => ask(service, positions, alternatives));
    if (!routes) return []; // too busy
    if (routes.length) return routes;
  }
  return [];
}

// Every `stepKm` along `line`, roughly.
function samples(line, count = 80) {
  const step = Math.max(1, Math.floor(line.length / count));
  return line.filter((_, i) => i % step === 0);
}

// How far `p` is from the nearest part of `line`, in km.
function distanceToLine(p, line) {
  const kmPerLat = 111.2;
  const kmPerLng = kmPerLat * Math.cos((p[0] * Math.PI) / 180);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][1] - p[1]) * kmPerLng;
    const ay = (line[i - 1][0] - p[0]) * kmPerLat;
    const dx = (line[i][1] - line[i - 1][1]) * kmPerLng;
    const dy = (line[i][0] - line[i - 1][0]) * kmPerLat;
    const length2 = dx * dx + dy * dy;
    const t = length2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
  }
  return best;
}

// The share of `line` that runs along `other`.
export function sharedWith(line, other) {
  const points = samples(line);
  return points.filter((p) => distanceToLine(p, other) < SAME_ROAD_KM).length / points.length;
}

// Going through a point off the main road often means riding in and back out
// the same way. Returns where that detour leaves the road, or null if `line`
// passes straight through `via`.
export function spurAt(line, via) {
  let at = 0;
  line.forEach((p, i) => {
    if (haversineKm(p, via) < haversineKm(line[at], via)) at = i;
  });
  let k = 0;
  while (at - k - 1 >= 0 && at + k + 1 < line.length && haversineKm(line[at - k - 1], line[at + k + 1]) < 0.005) k += 1;
  return k > 0 && haversineKm(line[at], line[at - k]) > 0.02 ? line[at - k] : null;
}

const worthOffering = (route, known) =>
  route.km <= known[0].km * MAX_LONGER && known.every((k) => sharedWith(route.line, k.line) <= MAX_SHARED);

// Another way round, through a point off to one side (-1 or 1) of the middle.
async function wayRound(from, to, side, known) {
  const cosLat = Math.cos((from[0] * Math.PI) / 180);
  const dLat = to[0] - from[0];
  const dLng = (to[1] - from[1]) * cosLat;
  let via = [(from[0] + to[0]) / 2 + side * 0.3 * dLng, (from[1] + to[1]) / 2 - (side * 0.3 * dLat) / cosLat];
  let [route] = await routesThrough([from, via, to]);
  if (!route) return null;
  const road = spurAt(route.line, via);
  if (road) {
    via = road;
    [route] = await routesThrough([from, via, to]);
    if (!route || spurAt(route.line, via)) return null;
  }
  return worthOffering(route, known) ? route : null;
}

// What was just offered between two positions, so asking for more of it
// doesn't ask the service the same thing again.
const recent = new Map();
const keyOf = (from, to) => [...from, ...to].map((n) => n.toFixed(5)).join();

// Routes to choose from, best first.
export async function planRoutes(from, to) {
  const found = await routesThrough([from, to], true);
  const routes = [];
  for (const route of found) {
    if (!routes.length || worthOffering(route, routes)) routes.push(route);
  }
  if (routes.length) {
    if (recent.size >= 100) recent.delete(recent.keys().next().value);
    recent.set(keyOf(from, to), routes);
  }
  return routes.slice(0, MAX_ROUTES);
}

// Further routes besides the ones planRoutes gave, up to MAX_ROUTES in all.
// Slower: each is worked out by itself.
export async function moreRoutes(from, to) {
  const known = [...(recent.get(keyOf(from, to)) || [])].slice(0, MAX_ROUTES);
  const apart = haversineKm(from, to);
  if (!known.length || apart < MIN_OTHER_WAYS_KM || apart > MAX_OTHER_WAYS_KM) return [];
  const more = [];
  for (const side of [1, -1]) {
    if (known.length + more.length >= MAX_ROUTES) break;
    const route = await wayRound(from, to, side, [...known, ...more]);
    if (route) more.push(route);
  }
  return more;
}

// The one route to follow, through `via` if the rider chose another way.
export async function routeNow(from, to, via = null) {
  return (await routesThrough(via ? [from, via, to] : [from, to])).slice(0, 1);
}
