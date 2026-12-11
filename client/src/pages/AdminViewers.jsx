import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getAdminToken, isSessionError, setAdminToken } from "../api.js";
import { publicPageUrl } from "../lib/platform.js";

const watchLink = (v) => publicPageUrl(`watch/${v.code}`);

// People who may only watch the riders on a map: each gets a secret link.
export default function AdminViewers() {
  const navigate = useNavigate();
  const [viewers, setViewers] = useState(null);
  const [riders, setRiders] = useState([]);
  const [name, setName] = useState("");
  const [riderId, setRiderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);

  const fail = useCallback(
    (err) => {
      if (isSessionError(err)) {
        setAdminToken(null);
        navigate("/admin");
        return;
      }
      setError(err.message);
    },
    [navigate]
  );

  useEffect(() => {
    if (!getAdminToken()) {
      navigate("/admin");
      return;
    }
    api.adminListViewers().then(setViewers).catch(fail);
    api.adminListRiders("approved").then(setRiders).catch(fail);
  }, [fail, navigate]);

  async function add(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const viewer = await api.adminAddViewer(name.trim(), riderId || null);
      setViewers((cur) => [viewer, ...(cur || [])]);
      setName("");
      setRiderId("");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(v) {
    if (!window.confirm(`Remove ${v.name}? Their link stops working straight away.`)) return;
    setError("");
    try {
      await api.adminRemoveViewer(v.id);
      setViewers((cur) => cur.filter((x) => x.id !== v.id));
    } catch (err) {
      fail(err);
    }
  }

  async function copy(v) {
    try {
      await navigator.clipboard.writeText(watchLink(v));
      setCopiedId(v.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      window.prompt("Copy this link:", watchLink(v));
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink">Viewers 👁️</h1>
          <p className="text-sm text-muted">They can only see where riders are. Send each person their own link.</p>
        </div>
        <Link to="/admin/dashboard" className="btn-ghost px-4 py-2 text-sm">
          ← Dashboard
        </Link>
      </div>

      <form onSubmit={add} className="card space-y-3 p-5">
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">Viewer's name</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rider's family" required />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">Who can they see?</span>
          <select className="input" value={riderId} onChange={(e) => setRiderId(e.target.value)}>
            <option value="">All riders</option>
            {riders.map((r) => (
              <option key={r.id} value={r.id}>
                Only {r.name} {r.bibNumber ? `#${r.bibNumber}` : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy ? "Adding…" : "➕ Add viewer"}
        </button>
        <p className="text-xs text-muted">
          Riders show on the map only while they're on a ride. Anyone who has the link can open it.
        </p>
      </form>

      {error && <p className="mt-4 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>}

      <div className="mt-4 space-y-3">
        {viewers?.map((v) => (
          <div key={v.id} className="card p-4">
            <p className="font-display font-bold text-ink">👁️ {v.name}</p>
            <p className="text-xs text-muted">Sees {v.riderId ? v.riderName || "one rider" : "all riders"}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => copy(v)} className="pill bg-primary px-3 py-2 text-white">
                {copiedId === v.id ? "✅ Copied" : "🔗 Copy link"}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Watch the FC Ride Squad live: ${watchLink(v)}`)}`}
                target="_blank"
                rel="noreferrer"
                className="pill bg-emerald-100 px-3 py-2 text-emerald-700"
              >
                💬 WhatsApp
              </a>
              <button type="button" onClick={() => remove(v)} className="pill bg-red-50 px-3 py-2 text-red-600">
                🗑️ Remove
              </button>
            </div>
          </div>
        ))}
        {viewers?.length === 0 && <p className="text-center text-sm text-muted">No viewers yet.</p>}
      </div>
    </div>
  );
}
