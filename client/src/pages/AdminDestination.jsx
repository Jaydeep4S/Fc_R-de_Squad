import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, getAdminToken, isSessionError, setAdminToken } from "../api.js";
import { addDestinationPin } from "../lib/mapPins.js";
import { navigateUrl } from "../lib/useDestination.js";

// Pulls "lat, lng" out of typed coordinates or a pasted Google Maps link
// (".../@21.1702,72.8311,15z" or "...?q=21.1702,72.8311").
function parseCoordinates(text) {
  const match = String(text).match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// Tap or click the map to drop the pin; drag it to fine-tune.
function PinPicker({ pin, onPick, current }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const pinRef = useRef(null);
  const currentLayerRef = useRef(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    const map = L.map(containerRef.current, { attributionControl: false });
    map.setView([20.5937, 78.9629], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    currentLayerRef.current = L.layerGroup().addTo(map);
    map.on("click", (e) => onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    return () => map.remove();
  }, []);

  // The saved destination, as a flag, for reference while choosing a new one.
  useEffect(() => {
    const layer = currentLayerRef.current;
    layer.clearLayers();
    if (current) addDestinationPin(layer, current);
  }, [current]);

  useEffect(() => {
    const map = mapRef.current;
    if (!pin) {
      pinRef.current?.remove();
      pinRef.current = null;
      return;
    }
    if (!pinRef.current) {
      pinRef.current = L.marker([pin.lat, pin.lng], {
        draggable: true,
        zIndexOffset: 3000,
        icon: L.divIcon({ className: "", iconSize: [36, 36], iconAnchor: [18, 34], html: '<div class="new-pin">📍</div>' }),
      }).addTo(map);
      pinRef.current.on("dragend", (e) => {
        const { lat, lng } = e.target.getLatLng();
        onPickRef.current({ lat, lng });
      });
    } else {
      pinRef.current.setLatLng([pin.lat, pin.lng]);
    }
    if (!map.getBounds().contains([pin.lat, pin.lng])) map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 14));
  }, [pin]);

  // Centre on the saved destination when it first loads.
  useEffect(() => {
    if (current && !pin) mapRef.current.setView([current.lat, current.lng], 14);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  return <div ref={containerRef} style={{ height: 380 }} className="w-full cursor-crosshair rounded-2xl" />;
}

export default function AdminDestination() {
  const navigate = useNavigate();
  const [current, setCurrent] = useState(null);
  const [pin, setPin] = useState(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [coordsText, setCoordsText] = useState("");
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!getAdminToken()) {
      navigate("/admin");
      return;
    }
    api
      .getDestination()
      .then(({ destination }) => {
        setCurrent(destination);
        if (destination) {
          setName(destination.name);
          setNote(destination.note || "");
        }
      })
      .catch((err) => setError(err.message));
  }, [navigate]);

  function pick(p) {
    setPin(p);
    setCoordsText(`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`);
    setNotice("");
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setError("This browser can't read your location.");
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        pick({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setError("Couldn't read your location. Allow location access, or tap the map instead.");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  function handleSessionError(err) {
    if (isSessionError(err)) {
      setAdminToken(null);
      navigate("/admin");
      return true;
    }
    return false;
  }

  async function save(e) {
    e.preventDefault();
    const target = pin || current;
    if (!target) return setError("Tap the map to drop a pin first.");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { destination } = await api.adminSetDestination({ name, note, lat: target.lat, lng: target.lng });
      setCurrent(destination);
      setPin(null);
      setCoordsText("");
      setNotice("✅ Saved. Every rider now sees this destination on their map.");
    } catch (err) {
      if (!handleSessionError(err)) setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!window.confirm("Remove the destination? Riders will stop seeing it.")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.adminClearDestination();
      setCurrent(null);
      setPin(null);
      setName("");
      setNote("");
      setCoordsText("");
      setNotice("Destination removed.");
    } catch (err) {
      if (!handleSessionError(err)) setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const changed = pin || (current && (name !== current.name || note !== (current.note || "")));

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink">Destination 📍</h1>
          <p className="text-sm text-muted">
            Pin where the squad is heading. Every rider sees it on their map with a button for
            turn-by-turn directions.
          </p>
        </div>
        <Link to="/admin/dashboard" className="btn-ghost px-4 py-2 text-sm">
          ← Dashboard
        </Link>
      </div>

      {current && (
        <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
          <span className="text-2xl">🏁</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">Riders currently see</p>
            <p className="font-display font-bold text-ink">{current.name}</p>
            <p className="text-xs text-muted">
              {current.lat.toFixed(5)}, {current.lng.toFixed(5)}
              {current.setBy && ` · set by ${current.setBy}`}
            </p>
          </div>
          <a href={navigateUrl(current)} target="_blank" rel="noreferrer" className="pill bg-surface px-3 py-2 text-ink">
            🧭 Open in Maps
          </a>
        </div>
      )}

      <form onSubmit={save} className="card space-y-4 p-5">
        <div>
          <PinPicker pin={pin} onPick={pick} current={current} />
          <p className="mt-2 text-center text-xs text-muted">
            {pin ? "📍 New pin placed. Drag it to fine-tune." : current ? "🏁 is the current destination. Tap the map to move it." : "Tap the map where the squad should go."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
          <input
            className="input"
            value={coordsText}
            onChange={(e) => {
              setCoordsText(e.target.value);
              const parsed = parseCoordinates(e.target.value);
              if (parsed) setPin(parsed);
            }}
            placeholder="Or paste coordinates / a Google Maps link"
            aria-label="Coordinates"
          />
          <button type="button" onClick={useMyLocation} disabled={locating} className="btn-ghost whitespace-nowrap disabled:opacity-60">
            {locating ? "Locating…" : "📡 Use my location"}
          </button>
        </div>

        <label className="block">
          <span className="mb-1.5 block font-display text-sm font-bold text-ink">Name</span>
          <input
            className="input"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Finish line — Statue of Unity"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block font-display text-sm font-bold text-ink">Note for riders (optional)</span>
          <textarea
            className="input"
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Regroup at the main gate. Water and snacks available."
          />
        </label>

        {error && <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}
        {notice && <p className="rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">{notice}</p>}

        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || (!pin && !current) || (current && !changed)} className="btn-primary flex-1 py-3 disabled:opacity-50">
            {busy ? "Saving…" : current ? "Update destination" : "Set destination"}
          </button>
          {current && (
            <button type="button" onClick={clear} disabled={busy} className="btn-ghost text-red-600 disabled:opacity-60">
              Remove
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
