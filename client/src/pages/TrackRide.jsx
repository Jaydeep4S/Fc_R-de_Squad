import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, getAdminToken } from "../api.js";
import Hero from "../components/Hero.jsx";
import RideMap from "../components/RideMap.jsx";
import StatBlock from "../components/StatBlock.jsx";
import RideHistoryList from "../components/RideHistoryList.jsx";
import DateRangeFilter from "../components/DateRangeFilter.jsx";
import SquadLive from "../components/SquadLive.jsx";
import DirectionsCard, { RouteEnds, RouteSheet } from "../components/DirectionsCard.jsx";
import { useDirections } from "../lib/useDirections.js";
import { announceFinish, announceProgress, isVoiceOn, primeVoice, setVoiceOn } from "../lib/announce.js";
import { useFullScreen } from "../lib/useFullScreen.js";
import { useSettings } from "../lib/useSettings.js";
import NearbyRiders from "../components/NearbyRiders.jsx";
import Splits from "../components/Splits.jsx";
import SosCard from "../components/SosCard.jsx";
import DestinationCard from "../components/DestinationCard.jsx";
import { useDestination } from "../lib/useDestination.js";
import { useSosSpots } from "../lib/useSosSpots.js";
import { useMyPosition } from "../lib/useMyPosition.js";
import { useSquadLive } from "../lib/useSquadLive.js";
import { useTodayRanks } from "../lib/useTodayRanks.js";
import { squadState } from "../lib/squadStatus.js";
import { useWakeLock } from "../lib/useWakeLock.js";
import { watchRideLocation } from "../lib/rideGps.js";
import { isNativeApp } from "../lib/platform.js";
import { askForTrackingNotification } from "../lib/nativeApp.js";
import SosNearby from "../components/SosNearby.jsx";
import {
  haversineKm,
  formatDuration,
  isWithinDateRange,
  formatRelativeTime,
  movingSeconds,
  AUTO_PAUSE_SECONDS,
} from "../lib/rideMath.js";
import {
  loadPendingLocations,
  savePendingLocations,
  loadPendingRides,
  savePendingRides,
  loadActiveRide,
  saveActiveRide,
  clearActiveRide,
} from "../lib/offlineStore.js";
import { getAdminRiderId, setMyRiderId } from "../lib/myRider.js";

const MIN_ACCURACY_M = 50;
const SYNC_INTERVAL_MS = 10000;
const SEND_TIMEOUT_MS = 90000; // give up waiting for a send this slow
const LOCATION_BATCH_SIZE = 200;
const STALE_RIDE_MS = 24 * 60 * 60 * 1000; // don't silently resume a days-old abandoned ride
const MESSAGES_POLL_MS = 60000;
// A new fix only counts as movement once it's this far from the last recorded
// point (scaled with GPS accuracy, within these bounds). Smaller shifts are
// GPS wobble while standing still, not distance ridden.
const MIN_MOVE_M = 10;
const MAX_MOVE_M = 25;
const STILL_SPEED_MS = 0.5; // the phone's own speed reading below this = not moving
// While standing still, keep re-sending the current spot this often so squad
// mates and admins can see the rider is still there.
const STILL_PING_MS = 60000;
const FIX_FOR_SOS_MS = 8000;
// A position rougher than this can't say whether we've reached an SOS spot.
const MAX_SOS_ACCURACY_M = 300;
// A jump this far after a GPS gap is worth telling the rider about.
const GPS_GAP_NOTICE_M = 200;

// One quick location reading, for an SOS raised while not tracking a ride.
function currentFix() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve([pos.coords.latitude, pos.coords.longitude]),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: FIX_FOR_SOS_MS, maximumAge: 60000 }
    );
  });
}

// The rider's totals over all their saved rides. Its own component, so the
// page's every-second clock doesn't redo them.
const MyPerformance = memo(function MyPerformance({ rides }) {
  const totalKm = rides.reduce((sum, r) => sum + r.distanceKm, 0);
  const totalSeconds = rides.reduce((sum, r) => sum + r.durationSeconds, 0);
  const overallAvgKmh = totalSeconds > 0 ? totalKm / (totalSeconds / 3600) : 0;
  const longestKm = rides.reduce((max, r) => Math.max(max, r.distanceKm), 0);
  return (
    <div data-tour="tracker-performance" className="card p-5">
      <p className="mb-4 font-display text-base font-extrabold text-ink">📊 My performance</p>
      <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-4">
        <StatBlock label="Total" value={totalKm.toFixed(1)} unit="km" />
        <StatBlock label="Avg Speed" value={overallAvgKmh.toFixed(1)} unit="km/h" />
        <StatBlock label="Rides" value={rides.length} />
        <StatBlock label="Longest" value={longestKm.toFixed(1)} unit="km" />
      </div>
      <p className="mt-3 text-center text-xs text-muted">
        Across all your saved rides. Open any ride below for its speed per km.
      </p>
    </div>
  );
});

// Saved rides, with a date filter.
const MyRideHistory = memo(function MyRideHistory({ rides, riderId }) {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const filteredRides = useMemo(
    () => rides.filter((r) => isWithinDateRange(r.startedAt, dateFrom, dateTo)),
    [rides, dateFrom, dateTo]
  );
  return (
    <div data-tour="tracker-history">
      <h2 className="mb-3 font-display text-lg font-extrabold text-ink">
        Ride History
        {(dateFrom || dateTo) && (
          <span className="ml-2 text-sm font-medium text-muted">
            ({filteredRides.length} of {rides.length})
          </span>
        )}
      </h2>

      {rides.length > 0 && (
        <div className="mb-3">
          <DateRangeFilter
            from={dateFrom}
            to={dateTo}
            onFromChange={setDateFrom}
            onToChange={setDateTo}
            onClear={() => {
              setDateFrom("");
              setDateTo("");
            }}
          />
        </div>
      )}

      <RideHistoryList
        riderId={riderId}
        rides={filteredRides}
        emptyMessage={
          rides.length === 0
            ? "No practice rides logged yet — start your first one above."
            : "No rides in that date range."
        }
      />
    </div>
  );
});

// Error codes as in the browser's GeolocationPositionError (the app's GPS uses
// the same ones).
const GEO_DENIED = 1;
const GEO_UNAVAILABLE = 2;
const GEO_TIMEOUT = 3;

function geoErrorMessage(err) {
  if (err.code === GEO_DENIED) {
    return isNativeApp()
      ? "Location access is off for FC Ride Squad. Open settings, tap Permissions → Location, and choose \"Allow all the time\" so your ride keeps recording with the screen off."
      : "Location access was denied. Allow location permission for this site to track a ride.";
  }
  if (err.code === GEO_UNAVAILABLE) {
    return "Couldn't determine your location. Try again outdoors with GPS enabled.";
  }
  if (err.code === GEO_TIMEOUT) {
    return "Still waiting for a GPS fix — this can take up to 30s outdoors, longer indoors. Tracking will pick up automatically once found.";
  }
  return "Something went wrong reading your location.";
}

export default function TrackRide() {
  const { riderId } = useParams();
  const [rider, setRider] = useState(null);
  const [riderError, setRiderError] = useState("");
  const [rides, setRides] = useState([]);

  const [tracking, setTracking] = useState(false);
  const [points, setPoints] = useState([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [now, setNow] = useState(Date.now());
  // The ride GPS's newest position, however rough: { lat, lng, accuracy, at }.
  const [rideFix, setRideFix] = useState(null);
  const [mapFocus, setMapFocus] = useState(null);
  const full = useFullScreen();
  const { announceKm, announcePlaceKm } = useSettings();
  const announceRef = useRef(null); // for the GPS callback
  announceRef.current = { kmEvery: announceKm, placeEvery: announcePlaceKm };
  const [milestone, setMilestone] = useState(""); // the latest announcement
  const [voiceOn, setVoice] = useState(isVoiceOn);
  const [hiddenStates, setHiddenStates] = useState([]); // kinds of rider hidden on the ride map
  const [geoError, setGeoError] = useState("");
  // In the app, a way to open its settings when location access is off.
  const [openGeoSettings, setOpenGeoSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(null);
  const [resumedNotice, setResumedNotice] = useState(false);
  const [pendingCounts, setPendingCounts] = useState({ locations: 0, rides: 0 });
  const [syncFailedRide, setSyncFailedRide] = useState(null);
  const [myAlertId, setMyAlertId] = useState(() => localStorage.getItem(`fc_my_alert_${riderId}`));
  const [myAlertMessage, setMyAlertMessage] = useState(() => localStorage.getItem(`fc_my_alert_msg_${riderId}`) || "");
  const [speedKmh, setSpeedKmh] = useState(0);
  // Manual pause: { pausedAt } while paused; { pausedAt, resumedAt } after
  // Resume until the next GPS fix starts a fresh stretch of the ride.
  const [pause, setPauseState] = useState(null);
  const [weakGpsM, setWeakGpsM] = useState(null);
  // Last time the phone lost GPS mid-ride (screen off): { minutes, km }.
  const [gpsGap, setGpsGap] = useState(null);
  const destination = useDestination();
  const sosSpots = useSosSpots();
  const [sosBusy, setSosBusy] = useState(false);
  const [sosError, setSosError] = useState("");
  // With no internet the alert can't reach the server: keep what was meant to
  // be sent so the rider can text it instead (SMS works without data).
  const [sosOffline, setSosOffline] = useState(null); // { message, spot }
  const [messages, setMessages] = useState([]);

  const stopWatchRef = useRef(null); // stops the ride's GPS
  const rideTokenRef = useRef(0); // changes when a ride ends
  const startTimeRef = useRef(null);
  const distanceKmRef = useRef(0);
  // The newest accurate GPS fix, even one too close to the last point to be
  // recorded. Ending a ride adds it, so even a few metres' ride is saved.
  const latestFixRef = useRef(null);
  const pointsRef = useRef([]);
  const lastPingMsRef = useRef(0);
  const pauseRef = useRef(null);
  const pendingLocationsRef = useRef([]);
  const pendingRidesRef = useRef([]);
  const sendingLocationsRef = useRef(0); // when the send under way began, 0 if none
  const sendingRideRef = useRef(0);
  const lastFlushMsRef = useRef(0);

  // Activity log: only the rider's own visits, not an admin peeking at
  // someone else's tracker.
  const logActivity = useCallback(
    (action) => {
      if (getAdminToken() && getAdminRiderId() !== riderId) return;
      api.logActivity(riderId, action);
    },
    [riderId]
  );

  // "Opened tracker": on load, and when they come back to it after a while
  // (the server counts reloads within 15 minutes as one visit).
  useEffect(() => {
    logActivity("tracker_opened");
    const onVisible = () => document.visibilityState === "visible" && logActivity("tracker_opened");
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [logActivity]);

  useEffect(() => {
    api
      .getStatus(riderId)
      .then((data) => {
        setRider(data);
        setMyRiderId(riderId);
      })
      .catch((err) => {
        // A TypeError means the request never reached the server (offline,
        // opened from the cached app shell) — not proof the rider doesn't
        // exist, so let tracking proceed rather than showing a scary error.
        if (!(err instanceof TypeError)) {
          setRiderError("We couldn't find a rider with this link.");
        }
      });
    api
      .getRiderRides(riderId)
      .then(setRides)
      .catch(() => {});
  }, [riderId]);

  // Admin broadcasts. Polled so a message sent mid-ride still shows up.
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .getMyMessages(riderId)
        .then((data) => alive && setMessages(data))
        .catch(() => {});
    load();
    const interval = setInterval(load, MESSAGES_POLL_MS);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [riderId]);

  // Pick up any location pings / finished rides that never made it to the
  // server last time (dead zone, tab killed, etc.) and keep retrying them.
  useEffect(() => {
    pendingLocationsRef.current = loadPendingLocations(riderId);
    pendingRidesRef.current = loadPendingRides(riderId);
    updatePendingCounts();

    const flush = () => flushQueues();
    flush();
    const interval = setInterval(flush, SYNC_INTERVAL_MS);
    window.addEventListener("online", flush);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", flush);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riderId]);

  // If a ride was left mid-flight (app closed, phone died, dead zone the
  // whole time), pick GPS tracking back up right where it left off.
  useEffect(() => {
    const saved = loadActiveRide(riderId);
    if (saved && saved.points?.length > 0 && Date.now() - saved.startedAtMs < STALE_RIDE_MS) {
      pointsRef.current = saved.points;
      setPoints(saved.points);
      setDistanceKm(saved.distanceKm);
      distanceKmRef.current = saved.distanceKm;
      startTimeRef.current = saved.startedAtMs;
      setPause(saved.pause || null);
      setNow(Date.now());
      setTracking(true);
      setResumedNotice(true);
      armWatch();
    } else if (saved) {
      clearActiveRide(riderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riderId]);

  useEffect(() => {
    if (!tracking) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [tracking]);

  useEffect(() => {
    if (!milestone) return undefined;
    const timer = setTimeout(() => setMilestone(""), 15000);
    return () => clearTimeout(timer);
  }, [milestone]);

  useEffect(() => {
    return () => {
      stopWatchRef.current?.();
    };
  }, []);

  function setPause(next) {
    pauseRef.current = next;
    setPauseState(next);
  }

  function persistRide(nextPoints = pointsRef.current) {
    saveActiveRide(riderId, {
      points: nextPoints,
      distanceKm: distanceKmRef.current,
      startedAtMs: startTimeRef.current,
      pause: pauseRef.current,
    });
  }

  // Seconds of riding so far: moving time only. Manual pauses don't count, and
  // the timer auto-pauses once the rider has gone AUTO_PAUSE_SECONDS without
  // moving, picking up again when they move.
  function rideSeconds(nowMs) {
    if (!startTimeRef.current) return 0;
    if (pause && !pause.resumedAt) return movingSeconds(points, startTimeRef.current, pause.pausedAt);
    if (pause?.resumedAt) {
      const sinceResume = Math.min(Math.max(0, (nowMs - pause.resumedAt) / 1000), AUTO_PAUSE_SECONDS);
      return movingSeconds(points, startTimeRef.current, pause.pausedAt) + sinceResume;
    }
    return movingSeconds(points, startTimeRef.current, nowMs);
  }

  // Until GPS finds us (a ride picked up again), where the route got to.
  const lastPoint = tracking && points.length > 0 ? points[points.length - 1] : null;
  const { fix: myFix, locate, denied: locationDenied, waiting: locating } = useMyPosition(
    useMemo(
      () => rideFix || (lastPoint && { lat: lastPoint[0], lng: lastPoint[1], accuracy: 0, at: lastPoint[2] }),
      [rideFix, lastPoint]
    ),
    tracking
  );
  const myPosition = useMemo(() => myFix && [myFix.lat, myFix.lng], [myFix]);
  const squad = useSquadLive(riderId, rider?.status === "approved");
  const squadMates = useMemo(
    () => (squad.rows || []).filter((r) => r.riderId !== riderId && r.lat != null),
    [squad.rows, riderId]
  );
  const shownMates = useMemo(
    () => squadMates.filter((r) => !hiddenStates.includes(squadState(r))),
    [squadMates, hiddenStates]
  );
  const toggleHidden = useCallback(
    (state) => setHiddenStates((cur) => (cur.includes(state) ? cur.filter((x) => x !== state) : [...cur, state])),
    []
  );
  const mapCardRef = useRef(null);
  // Shows a squad mate on the ride map, scrolling up to it if need be.
  const focusRider = useCallback((r) => {
    if (r.lat == null) return;
    setMapFocus({ lat: r.lat, lng: r.lng });
    mapCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);
  // Tapping a squad mate on the map shows the ways to them, full screen: the
  // small map has no room for it. Start then gives live directions.
  const [wayToId, setWayToId] = useState(null);
  const [going, setGoing] = useState(false);
  const wayTo = useMemo(() => squadMates.find((r) => r.riderId === wayToId) || null, [squadMates, wayToId]);
  const { directions, pick: pickRoute } = useDirections(wayTo && myFix, wayTo, going);
  const choosingRoute = full.on && !!wayTo && !going;
  const startDirections = useCallback(
    (r) => {
      setWayToId(r.riderId);
      setGoing(false);
      if (!myFix) locate(); // asks for location if it isn't on yet
      if (!full.on) full.open();
    },
    [myFix, locate, full.on, full.open]
  );
  const stopDirections = useCallback(() => {
    setWayToId(null);
    setGoing(false);
  }, []);
  // Leaving full screen while still choosing a route drops it.
  const wasFullRef = useRef(false);
  useEffect(() => {
    if (wasFullRef.current && !full.on && !going) stopDirections();
    wasFullRef.current = full.on;
  }, [full.on, going, stopDirections]);
  // Ending the ride from full screen shows the saved ride on the page.
  const wasTrackingRef = useRef(tracking);
  useEffect(() => {
    if (wasTrackingRef.current && !tracking && full.on) full.close();
    wasTrackingRef.current = tracking;
  }, [tracking, full.on, full.close]); // eslint-disable-line react-hooks/exhaustive-deps
  const meOnMap = useMemo(() => myFix && { ...myFix, name: rider?.name }, [myFix, rider?.name]);
  // While riding, our own pin is where this phone is, not what the server last heard.
  const squadForMap = useMemo(() => {
    if (!tracking || !rideFix || rideFix.accuracy > MIN_ACCURACY_M || !squad.rows) return squad;
    return {
      ...squad,
      rows: squad.rows.map((r) =>
        r.riderId === riderId
          ? { ...r, lat: rideFix.lat, lng: rideFix.lng, recordedAt: new Date(rideFix.at).toISOString(), onRoad: true, fromLastRide: false, rideKm: distanceKm }
          : r
      ),
    };
  }, [squad, tracking, rideFix, riderId, distanceKm]);
  // Everyone's place by today's km, for the map pins and the squad list.
  const ranks = useTodayRanks(squadForMap.rows);
  const manuallyPaused = tracking && !!pause && !pause.resumedAt;
  // The app records with the screen off; a browser needs the screen kept on.
  const wakeLock = useWakeLock(tracking && !manuallyPaused && !isNativeApp());
  const lastActiveMs = pause?.resumedAt ?? (points.length > 0 ? points[points.length - 1][2] : null);
  const autoPaused =
    tracking && !manuallyPaused && lastActiveMs != null && now - lastActiveMs > AUTO_PAUSE_SECONDS * 1000;
  const elapsedSeconds = tracking ? Math.floor(rideSeconds(now)) : 0;
  const liveAvgSpeed = elapsedSeconds > 0 ? distanceKm / (elapsedSeconds / 3600) : 0;
  const currentSpeed = tracking && !autoPaused && !manuallyPaused ? speedKmh : 0;

  function updatePendingCounts() {
    setPendingCounts({
      locations: pendingLocationsRef.current.length,
      rides: pendingRidesRef.current.length,
    });
  }

  function queueLocation(point) {
    pendingLocationsRef.current = [...pendingLocationsRef.current, point];
    savePendingLocations(riderId, pendingLocationsRef.current);
    updatePendingCounts();
  }

  function queueRide(payload) {
    pendingRidesRef.current = [...pendingRidesRef.current, payload];
    savePendingRides(riderId, pendingRidesRef.current);
    updatePendingCounts();
  }

  function flushQueues() {
    lastFlushMsRef.current = Date.now();
    flushLocations();
    flushRides();
  }

  // Sends everything waiting, newest first: after a stretch without internet
  // the squad sees where the rider is now straight away, and the road
  // travelled meanwhile fills in behind it.
  async function flushLocations() {
    const startedAt = Date.now();
    if (startedAt - sendingLocationsRef.current < SEND_TIMEOUT_MS) return;
    sendingLocationsRef.current = startedAt;
    try {
      while (pendingLocationsRef.current.length > 0 && sendingLocationsRef.current === startedAt) {
        const batch = pendingLocationsRef.current.slice(-LOCATION_BATCH_SIZE);
        await api.sendLocationPing(riderId, batch);
        const sent = new Set(batch); // more may have been added meanwhile
        pendingLocationsRef.current = pendingLocationsRef.current.filter((p) => !sent.has(p));
        savePendingLocations(riderId, pendingLocationsRef.current);
        updatePendingCounts();
      }
    } catch {
      // still offline — retried on the next tick
    } finally {
      if (sendingLocationsRef.current === startedAt) sendingLocationsRef.current = 0;
    }
  }

  async function flushRides() {
    const startedAt = Date.now();
    if (startedAt - sendingRideRef.current < SEND_TIMEOUT_MS) return;
    sendingRideRef.current = startedAt;
    try {
      await sendNextRide();
    } finally {
      if (sendingRideRef.current === startedAt) sendingRideRef.current = 0;
    }
  }

  async function sendNextRide() {
    if (pendingRidesRef.current.length > 0) {
      const [next] = pendingRidesRef.current;
      // Another ride may be queued while this one is on its way.
      const dropFromQueue = () => {
        pendingRidesRef.current = pendingRidesRef.current.filter((r) => r !== next);
        savePendingRides(riderId, pendingRidesRef.current);
        updatePendingCounts();
      };
      try {
        const saved = await api.saveRide(next);
        dropFromQueue();
        setJustSaved({ ...next, ...saved });
        const refreshed = await api.getRiderRides(riderId);
        setRides(refreshed);
      } catch (err) {
        const rejected = err.status >= 400 && err.status < 500 && ![408, 429].includes(err.status);
        if (!rejected) {
          // No signal, or the server is waking up — stays queued, retried next tick.
        } else {
          // The server was reached and rejected this ride outright — retrying
          // forever won't fix that, so stop looping on it and say so clearly
          // instead of it just silently never showing up.
          dropFromQueue();
          setSyncFailedRide({ ...next, reason: err.message });
        }
      }
    }
  }

  function addPoint(point) {
    const nextPoints = [...pointsRef.current, point];
    pointsRef.current = nextPoints;
    setPoints(nextPoints);
    setDistanceKm(distanceKmRef.current);
    persistRide(nextPoints);
    lastPingMsRef.current = point[2];
    queueLocation({ lat: point[0], lng: point[1], recordedAt: new Date(point[2]).toISOString() });
  }

  function pauseRide() {
    // Pausing again before any fix since the last Resume: keep the original
    // pause moment (the few seconds in between are too short to matter).
    const pausedAt = pause?.resumedAt ? pause.pausedAt : Date.now();
    setPause({ pausedAt });
    setSpeedKmh(0);
    persistRide();
    setNow(Date.now());
    logActivity("ride_paused");
  }

  function resumeRide() {
    setPause({ pausedAt: pause.pausedAt, resumedAt: Date.now() });
    persistRide();
    setNow(Date.now());
    logActivity("ride_resumed");
  }

  function armWatch() {
    stopWatchRef.current?.();
    stopWatchRef.current = watchRideLocation(
      (pos) => {
        setGeoError("");
        setOpenGeoSettings(null);
        const { latitude, longitude, accuracy, speed } = pos.coords;
        const seenAt = pos.timestamp || Date.now();
        setRideFix((cur) =>
          // A rough position doesn't replace a recent good one.
          accuracy > MIN_ACCURACY_M && cur && cur.accuracy < accuracy && seenAt - cur.at < 30000
            ? cur
            : { lat: latitude, lng: longitude, accuracy: accuracy || 0, at: seenAt }
        );
        // Phones slow timers down with the screen off, so GPS prompts syncing too.
        if (Date.now() - lastFlushMsRef.current > SYNC_INTERVAL_MS) flushQueues();
        if (accuracy && accuracy > MIN_ACCURACY_M) {
          // Too imprecise to measure a ride with (typical of laptops, or
          // phones indoors). Say so instead of silently ignoring it.
          setWeakGpsM(Math.round(accuracy));
          return;
        }
        setWeakGpsM(null);

        const fixTimeMs = pos.timestamp || Date.now();
        const fix = [latitude, longitude, fixTimeMs];
        const prev = pointsRef.current;
        const last = prev[prev.length - 1];
        const hasSpeed = typeof speed === "number" && Number.isFinite(speed);
        const paused = pauseRef.current;
        if (!paused) latestFixRef.current = fix;

        if (paused && !paused.resumedAt) {
          // Paused: nothing counts towards the ride, but squad mates still
          // see where we are.
          setSpeedKmh(0);
          if (fixTimeMs - lastPingMsRef.current >= STILL_PING_MS) {
            lastPingMsRef.current = fixTimeMs;
            queueLocation({ lat: latitude, lng: longitude, recordedAt: new Date(fixTimeMs).toISOString() });
          }
          return;
        }

        if (paused?.resumedAt) {
          // First fix after Resume starts a fresh stretch right here: wherever
          // the rider went while paused doesn't count as distance.
          setPause(null);
          setSpeedKmh(hasSpeed ? speed * 3.6 : 0);
          addPoint([latitude, longitude, fixTimeMs, paused.pausedAt, paused.resumedAt]);
          return;
        }

        if (last) {
          const movedM = haversineKm(last, fix) * 1000;
          const hours = (fixTimeMs - last[2]) / 3600000;
          const sinceLastKmh = hours > 0 ? movedM / 1000 / hours : 0;
          const thresholdM = Math.min(Math.max(accuracy || 0, MIN_MOVE_M), MAX_MOVE_M);
          if (movedM < thresholdM || (hasSpeed && speed < STILL_SPEED_MS)) {
            // Not really moving: don't add GPS wobble to the ride, but keep
            // the squad's view of where we are fresh.
            setSpeedKmh(hasSpeed ? speed * 3.6 : sinceLastKmh);
            if (fixTimeMs - lastPingMsRef.current >= STILL_PING_MS) {
              lastPingMsRef.current = fixTimeMs;
              queueLocation({ lat: last[0], lng: last[1], recordedAt: new Date(fixTimeMs).toISOString() });
            }
            return;
          }
          const gapMs = fixTimeMs - last[2];
          if (gapMs > AUTO_PAUSE_SECONDS * 1000 && movedM >= GPS_GAP_NOTICE_M) {
            // No fixes for a while, yet we're somewhere else: the screen was
            // off (or the page in the background). The server fills the road in.
            setGpsGap({ minutes: Math.max(1, Math.round(gapMs / 60000)), km: movedM / 1000 });
          }
          const beforeKm = distanceKmRef.current;
          distanceKmRef.current += movedM / 1000;
          announceProgress(beforeKm, distanceKmRef.current, fix, announceRef.current, setMilestone);
          setSpeedKmh(hasSpeed && gapMs <= AUTO_PAUSE_SECONDS * 1000 ? speed * 3.6 : sinceLastKmh);
        }
        addPoint(fix);
      },
      (err) => {
        setGeoError(geoErrorMessage(err));
        setOpenGeoSettings(() => err.openSettings || null);
      }
    );
  }

  function startRide() {
    if (!isNativeApp() && !navigator.geolocation) {
      setGeoError("This browser doesn't support location tracking.");
      return;
    }
    setGeoError("");
    setJustSaved(null);
    setResumedNotice(false);
    pointsRef.current = [];
    lastPingMsRef.current = 0;
    latestFixRef.current = null;
    setPoints([]);
    setSpeedKmh(0);
    setRideFix(null);
    setWeakGpsM(null);
    setGpsGap(null);
    setPause(null);
    setDistanceKm(0);
    distanceKmRef.current = 0;
    setMilestone("");
    primeVoice();
    startTimeRef.current = Date.now();
    setNow(Date.now());
    setTracking(true);
    persistRide([]);
    if (isNativeApp()) {
      // Notification first: the GPS permission prompt comes right after it.
      // (Skipped if the ride was ended while the prompt was open.)
      const token = rideTokenRef.current;
      askForTrackingNotification().finally(() => {
        if (rideTokenRef.current === token) armWatch();
      });
    } else {
      armWatch();
    }
    logActivity("ride_started");
  }

  async function stopRide() {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
    // Moving time only, same as the live timer.
    const durationSeconds = Math.max(1, Math.round(rideSeconds(Date.now())));
    rideTokenRef.current += 1;
    setTracking(false);
    setResumedNotice(false);
    setPause(null);
    setWeakGpsM(null);

    if (points.length === 0) {
      setGeoError(
        "No GPS position was recorded, so there's nothing to save. Allow location access and wait until the map shows your position before riding (a phone outdoors works best; laptops usually can't)."
      );
      clearActiveRide(riderId);
      return;
    }

    // Every ride is saved, however short: finish at the newest GPS fix (even
    // a few metres on), and if there's no newer fix, at the last point.
    let path = points;
    let rideKm = distanceKm;
    const last = path[path.length - 1];
    const latest = latestFixRef.current;
    if (latest && latest[2] > last[2]) {
      rideKm += haversineKm(last, latest);
      path = [...path, latest];
    }
    if (path.length < 2) path = [...path, [last[0], last[1], Math.max(Date.now(), last[2] + 1000)]];

    announceFinish(rideKm);
    const avgSpeedKmh = rideKm / (durationSeconds / 3600);
    const payload = {
      riderId,
      distanceKm: rideKm,
      durationSeconds,
      avgSpeedKmh,
      startedAt: new Date(startTimeRef.current).toISOString(),
      endedAt: new Date().toISOString(),
      path,
    };

    clearActiveRide(riderId);
    setSaving(true);
    try {
      // The server measures the ride from its path, filling any GPS gaps
      // along the road, so show its numbers.
      const saved = await api.saveRide(payload);
      setJustSaved({ ...payload, ...saved });
      const refreshed = await api.getRiderRides(riderId);
      setRides(refreshed);
    } catch {
      // No signal right now — queue it and it'll save automatically once
      // you're back in range, same as the location pings.
      queueRide(payload);
      setJustSaved({ ...payload, queued: true });
    } finally {
      setSaving(false);
    }
  }

  // Returns true once the alert is raised, so the picker can close.
  async function sendSos(message) {
    setSosBusy(true);
    setSosError("");
    setSosOffline(null);
    let spot = null;
    try {
      const last = pointsRef.current[pointsRef.current.length - 1];
      spot = last || (await currentFix());
      const { id } = await api.createAlert(riderId, spot?.[0] ?? null, spot?.[1] ?? null, message);
      localStorage.setItem(`fc_my_alert_${riderId}`, id);
      localStorage.setItem(`fc_my_alert_msg_${riderId}`, message);
      setMyAlertId(id);
      setMyAlertMessage(message);
      return true;
    } catch (err) {
      if (err instanceof TypeError) {
        setSosError("No internet, so the alert couldn't reach the squad. Send it by text message or call for help below.");
        setSosOffline({ message, spot });
      } else {
        setSosError(err.message);
      }
      return false;
    } finally {
      setSosBusy(false);
    }
  }

  async function imSafe() {
    setSosBusy(true);
    setSosError("");
    try {
      await api.resolveAlert(myAlertId, riderId);
      localStorage.removeItem(`fc_my_alert_${riderId}`);
      localStorage.removeItem(`fc_my_alert_msg_${riderId}`);
      setMyAlertId(null);
      setMyAlertMessage("");
    } catch (err) {
      setSosError(err.message);
    } finally {
      setSosBusy(false);
    }
  }

  if (riderError) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="card p-8">
          <p className="text-4xl">🔗</p>
          <p className="mt-3 font-display font-bold text-ink">{riderError}</p>
          <p className="mt-1 text-sm text-muted">
            Use the personal tracking link you got after registering.
          </p>
        </div>
      </div>
    );
  }

  const hasPending = pendingCounts.locations > 0 || pendingCounts.rides > 0;

  return (
    <div>
      <Hero
        eyebrow="PRACTICE TRACKER"
        title={rider ? `Ride on, ${rider.name.split(" ")[0]}! 🚴` : "Practice Tracker"}
        subtitle="Track distance, speed, time, and your route — keeps recording even with no signal."
        stats={[{ icon: "📈", label: `${rides.length} Rides Logged` }]}
      />

      <div className="mx-auto max-w-xl px-4 py-6 space-y-5">
        {rider?.isAdmin && (
          <div className="card flex items-center gap-3 border-2 border-amber-200 bg-amber-50 p-4">
            <span className="text-2xl">👑</span>
            <div className="min-w-0 flex-1">
              <p className="font-display font-extrabold text-ink">You're an admin</p>
              <p className="text-xs text-muted">
                {getAdminToken() ? "Manage riders, SOS, messages and more." : "Log in as \"Rider admin\" with your mobile number and date of birth."}
              </p>
            </div>
            <Link to={getAdminToken() ? "/admin/dashboard" : "/admin"} className="pill flex-shrink-0 bg-primary px-3 py-2 text-white">
              🛠️ Admin
            </Link>
          </div>
        )}

        {hasPending && (
          <div className="card flex items-center gap-3 border-2 border-amber-300 bg-amber-50 p-4">
            <span className="text-2xl">📡</span>
            <p className="text-sm font-bold text-amber-700">
              No signal right now — {pendingCounts.locations > 0 && `${pendingCounts.locations} location update(s)`}
              {pendingCounts.locations > 0 && pendingCounts.rides > 0 && " and "}
              {pendingCounts.rides > 0 && `${pendingCounts.rides} ride(s)`} waiting to sync. This
              happens automatically once you're back in range. Until then, the squad sees you at the last spot you had internet.
            </p>
          </div>
        )}

        {resumedNotice && (
          <div className="card border-2 border-primary/30 bg-primary/5 p-4 text-center text-sm font-bold text-primary">
            ▶️ Picked up your in-progress ride right where it left off.
          </div>
        )}

        {syncFailedRide && (
          <div className="card border-2 border-red-300 bg-red-50 p-4">
            <p className="text-sm font-bold text-red-700">
              ⚠️ A ride couldn't be saved and was dropped: {syncFailedRide.reason}
            </p>
            <p className="mt-1 text-xs text-red-600">
              {syncFailedRide.distanceKm.toFixed(2)} km on{" "}
              {new Date(syncFailedRide.startedAt).toLocaleString()}. If this keeps happening,
              tell whoever manages this app.
            </p>
            <button
              onClick={() => setSyncFailedRide(null)}
              className="mt-2 pill bg-white px-3 py-1 text-red-700"
            >
              Dismiss
            </button>
          </div>
        )}

        {messages.length > 0 && (
          <div data-tour="tracker-messages" className="card border-2 border-primary/30 p-5">
            <p className="mb-3 font-display text-base font-extrabold text-ink">📢 Messages from the organisers</p>
            <ul className="space-y-2">
              {messages.slice(0, 5).map((m) => (
                <li key={m.id} className="rounded-2xl bg-primary/5 p-3">
                  <p className="whitespace-pre-wrap text-sm text-ink">{m.body}</p>
                  <p className="mt-1 text-xs text-muted">{formatRelativeTime(m.createdAt)}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div data-tour="tracker-sos">
          <SosCard
            activeMessage={myAlertId ? myAlertMessage : undefined}
            busy={sosBusy}
            error={sosError}
            onSend={sendSos}
            onSafe={imSafe}
          />
          {sosOffline && (
            <div className="mt-3 rounded-3xl border-2 border-red-200 bg-red-50 p-4">
              <p className="font-display font-extrabold text-red-700">📵 No internet? Text or call instead</p>
              <p className="mt-1 text-sm text-red-800">
                Text messages and calls work without mobile data. Your message and location are filled in;
                just pick who to send it to.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={`sms:?&body=${encodeURIComponent(
                    `SOS from ${rider?.name || "a rider"}${rider?.bibNumber ? ` #${rider.bibNumber}` : ""} (FC Ride Squad): ${sosOffline.message}.` +
                      (sosOffline.spot
                        ? ` My location: https://maps.google.com/?q=${sosOffline.spot[0].toFixed(6)},${sosOffline.spot[1].toFixed(6)}`
                        : "")
                  )}`}
                  className="rounded-2xl bg-red-600 px-3 py-3 text-center font-display font-bold text-white"
                >
                  📩 Send SOS by text
                </a>
                <a href="tel:108" className="rounded-2xl bg-white px-3 py-3 text-center font-display font-bold text-red-700 shadow-card">
                  📞 Call 108
                </a>
              </div>
              <button onClick={() => setSosOffline(null)} className="mt-2 w-full text-center text-xs font-bold text-red-700">
                Dismiss
              </button>
            </div>
          )}
        </div>

        <SosNearby spots={sosSpots} position={myFix?.accuracy > MAX_SOS_ACCURACY_M ? null : myPosition} riderId={riderId} />

        {destination && (
          <div data-tour="tracker-destination">
            <DestinationCard destination={destination} position={myPosition} />
          </div>
        )}

        <div ref={mapCardRef} data-tour="tracker-map" className="card scroll-mt-24 p-5">
          <div
            className={full.on ? "fixed inset-0 z-40 flex flex-col bg-white" : ""}
            style={full.on ? { paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" } : undefined}
          >
          <div className={`relative ${full.on ? "min-h-0 flex-1" : ""}`}>
          <RideMap
            points={points}
            live={tracking}
            height={full.on ? "100%" : 300}
            onFullScreen={full.on ? null : full.open}
            destination={destination}
            sosSpots={sosSpots}
            me={meOnMap}
            squad={shownMates}
            ranks={ranks}
            myId={riderId}
            focus={mapFocus}
            directions={directions}
            onPickRider={startDirections}
            onPickRoute={pickRoute}
            zoomButtons={!choosingRoute}
            onLocate={locate}
          />
          {choosingRoute && <RouteEnds target={wayTo} located={!!myFix} />}
          {wayTo && going && (
            <DirectionsCard target={wayTo} directions={directions} denied={locationDenied} onStop={stopDirections} />
          )}
          </div>
          {choosingRoute && (
            <RouteSheet
              target={wayTo}
              directions={directions}
              denied={locationDenied}
              onPick={pickRoute}
              onStart={() => setGoing(true)}
              onClose={stopDirections}
            />
          )}
          {full.on && !choosingRoute && (
            <div className="p-3">
              {milestone && <p className="mb-2 rounded-2xl bg-primary/10 p-2 text-center text-sm font-bold text-primary">🎉 {milestone}</p>}
              <div className="grid grid-cols-4 gap-1">
                <StatBlock label="km" value={distanceKm.toFixed(2)} />
                <StatBlock label={autoPaused || manuallyPaused ? "Paused" : "Time"} value={formatDuration(elapsedSeconds)} />
                <StatBlock label="km/h" value={currentSpeed.toFixed(1)} />
                <StatBlock label="Avg" value={liveAvgSpeed.toFixed(1)} />
              </div>
              {!tracking ? (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button type="button" onClick={full.close} className="rounded-2xl bg-surface py-3 font-display font-bold text-ink">
                    ✕ Exit
                  </button>
                  <button type="button" onClick={startRide} className="col-span-2 rounded-2xl bg-primary py-3 font-display font-bold text-white">
                    ▶️ Start Ride
                  </button>
                </div>
              ) : (
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" onClick={full.close} className="rounded-2xl bg-surface py-3 font-display font-bold text-ink">
                  ✕ Exit
                </button>
                <button
                  type="button"
                  onClick={manuallyPaused ? resumeRide : pauseRide}
                  className={`rounded-2xl py-3 font-display font-bold ${manuallyPaused ? "bg-primary text-white" : "bg-amber-400 text-ink"}`}
                >
                  {manuallyPaused ? "▶️ Resume" : "⏸ Pause"}
                </button>
                <button type="button" onClick={stopRide} className="rounded-2xl bg-red-500 py-3 font-display font-bold text-white">
                  ⏹ End
                </button>
              </div>
              )}
            </div>
          )}
          </div>
          {milestone && !full.on && (
            <p role="status" className="mt-3 rounded-2xl bg-primary/10 p-3 text-center text-sm font-bold text-primary">
              🎉 {milestone}
            </p>
          )}
          {(announceKm > 0 || announcePlaceKm > 0) && (
            <button
              type="button"
              aria-pressed={voiceOn}
              onClick={() => {
                setVoiceOn(!voiceOn);
                setVoice(!voiceOn);
              }}
              className="mt-3 w-full rounded-2xl bg-surface px-3 py-2 text-xs font-bold text-ink"
            >
              {voiceOn
                ? `🔊 Voice on: ${[announceKm > 0 && `km every ${announceKm} km`, announcePlaceKm > 0 && `place every ${announcePlaceKm} km`]
                    .filter(Boolean)
                    .join(", ")}`
                : "🔇 Voice off"}
            </button>
          )}
          {locationDenied && !tracking && (
            <p className="mt-3 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              📍 GPS is off. Turn it on to see yourself on the map.
            </p>
          )}
          {locating && !tracking && (
            <p className="mt-3 text-center text-xs font-bold text-muted">📡 Finding your location…</p>
          )}
          {squad.rows && (
            <NearbyRiders
              riders={squadMates}
              me={myFix}
              offline={squad.offline}
              updatedAt={squad.updatedAt}
              hidden={hiddenStates}
              onToggle={toggleHidden}
              onPick={focusRider}
            />
          )}

          {manuallyPaused && (
            <p className="mt-4 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              ⏸ Paused. Time and distance are on hold. Tap Resume when you ride again.
            </p>
          )}
          {autoPaused && (
            <p className="mt-4 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              ⏸ Auto-paused — you haven't moved for {AUTO_PAUSE_SECONDS}s. The timer restarts when you
              start moving.
            </p>
          )}
          {tracking && !manuallyPaused && weakGpsM != null && (
            <p className="mt-4 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              📡 GPS signal too weak to track (±{weakGpsM} m). Waiting for a more precise fix: go outdoors
              with a clear view of the sky. Laptops usually can't track rides, so use your phone.
            </p>
          )}
          {tracking && !manuallyPaused && isNativeApp() && (
            <p className="mt-4 rounded-2xl bg-emerald-50 p-3 text-center text-xs font-bold text-emerald-700">
              📍 Recording, even with the screen off or no internet. You can lock your phone; the ride syncs when
              you're back online.
            </p>
          )}
          {tracking && !manuallyPaused && wakeLock === "on" && (
            <p className="mt-4 rounded-2xl bg-emerald-50 p-3 text-center text-xs font-bold text-emerald-700">
              🔆 The screen stays on while you ride, so GPS keeps tracking. Keep this page open (turn the
              brightness down to save battery).
            </p>
          )}
          {tracking && !manuallyPaused && wakeLock === "unsupported" && (
            <p className="mt-4 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              ⚠️ This phone can switch the screen off, and GPS stops when it does. Before riding, set Settings →
              Display → Screen timeout to 10 minutes or more, and keep this page open.
            </p>
          )}
          {tracking && gpsGap && (
            <p className="mt-4 rounded-2xl bg-amber-100 p-3 text-center text-sm font-bold text-amber-700">
              📵 GPS was off for about {gpsGap.minutes} min (screen off or another app open). The road you rode in
              that time is filled in when you finish the ride. Keep this page on screen to track every metre.
            </p>
          )}
          {tracking && points.length === 0 && weakGpsM == null && !geoError && !manuallyPaused && (
            <p className="mt-4 rounded-2xl bg-surface p-3 text-center text-sm font-bold text-muted">
              📡 Finding your GPS position…
            </p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-surface p-3">
              <StatBlock label="Distance" value={distanceKm.toFixed(2)} unit="km" />
            </div>
            <div className={`rounded-2xl p-3 ${autoPaused || manuallyPaused ? "bg-amber-50" : "bg-surface"}`}>
              <StatBlock
                label={autoPaused || manuallyPaused ? "Duration · paused" : "Duration"}
                value={formatDuration(elapsedSeconds)}
              />
            </div>
            <div className="rounded-2xl bg-surface p-3">
              <StatBlock label="Speed" value={tracking ? currentSpeed.toFixed(1) : "--"} unit="km/h" />
            </div>
            <div className="rounded-2xl bg-surface p-3">
              <StatBlock label="Avg Speed" value={liveAvgSpeed.toFixed(1)} unit="km/h" />
            </div>
          </div>

          {geoError && (
            <p
              className={`mt-4 rounded-2xl p-3 text-sm font-bold ${
                tracking ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-600"
              }`}
            >
              {geoError}
              {openGeoSettings && (
                <button type="button" onClick={openGeoSettings} className="mt-2 block w-full rounded-xl bg-white/70 py-2">
                  ⚙️ Open settings
                </button>
              )}
            </p>
          )}

          <div data-tour="tracker-start" className="mt-4">
            {!tracking ? (
              <button onClick={startRide} className="btn-primary w-full py-3 text-lg">
                ▶️ Start Ride
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {manuallyPaused ? (
                  <button onClick={resumeRide} disabled={saving} className="btn-primary py-3 text-lg">
                    ▶️ Resume
                  </button>
                ) : (
                  <button
                    onClick={pauseRide}
                    disabled={saving}
                    className="rounded-2xl bg-amber-400 px-5 py-3 font-display text-lg font-bold text-ink shadow-softSm transition active:scale-[0.98] disabled:opacity-60"
                  >
                    ⏸ Pause
                  </button>
                )}
                <button
                  onClick={stopRide}
                  disabled={saving}
                  className="rounded-2xl bg-red-500 px-5 py-3 font-display text-lg font-bold text-white shadow-softSm transition active:scale-[0.98] disabled:opacity-60"
                >
                  {saving ? "Saving…" : "⏹ End Ride"}
                </button>
              </div>
            )}
          </div>

          {(tracking || points.length > 1) && (
            <div data-tour="tracker-laps" className="mt-5">
              <Splits path={points} live={tracking} />
            </div>
          )}

          <p className="mt-3 text-center text-xs text-muted">
            Keep this page open while riding. GPS keeps working with no signal — your ride and
            location updates just queue up and sync automatically once you're back in range.
          </p>
        </div>

        {justSaved && (
          <div className="card p-5 text-center">
            <p className="text-3xl">{justSaved.queued ? "📡" : "🎉"}</p>
            <p className="mt-1 font-display font-bold text-ink">
              {justSaved.queued ? "Ride finished — will sync when back online" : "Ride saved!"}
            </p>
            <p className="text-sm text-muted">
              {justSaved.distanceKm.toFixed(2)} km at {justSaved.avgSpeedKmh.toFixed(1)} km/h avg
            </p>
            {justSaved.filledGaps > 0 && (
              <p className="mt-2 text-xs text-muted">
                📵 GPS was lost {justSaved.filledGaps === 1 ? "once" : `${justSaved.filledGaps} times`} (screen off),
                so the road between was filled in. It shows as a dotted line on the map.
              </p>
            )}
          </div>
        )}


        {rider?.status === "approved" ? (
          <div data-tour="tracker-squad">
            <SquadLive riderId={riderId} squad={squadForMap} ranks={ranks} onPick={focusRider} />
          </div>
        ) : rider ? (
          <div className="card p-5 text-center text-sm text-muted">
            🛰️ Once you're approved, you'll see your squad mates here and on the map.
          </div>
        ) : null}

        <MyPerformance rides={rides} />

        <MyRideHistory rides={rides} riderId={riderId} />
      </div>
    </div>
  );
}
