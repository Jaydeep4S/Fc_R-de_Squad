import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getAdminToken, setAdminToken } from "../api.js";
import Avatar from "../components/Avatar.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import AdminCallButtons from "../components/AdminCallButtons.jsx";
import { getAdminRiderId } from "../lib/myRider.js";
import { useAdminMe } from "../lib/useAdminMe.js";
import { publicPageUrl } from "../lib/platform.js";

const TABS = [
  { key: "all", label: "All riders", icon: "📋" },
  { key: "pending", label: "Pending", icon: "⏳" },
  { key: "approved", label: "Approved", icon: "✅" },
  { key: "rejected", label: "Rejected", icon: "❌" },
  { key: "removed", label: "Removed", icon: "🗑️" },
];

const TOOL_LINKS = [
  { to: "/admin/live", label: "Live Map", short: "Live", icon: "🛰️", tone: "bg-night text-white hover:opacity-90" },
  { to: "/admin/race", label: "Race Control", short: "Race", icon: "🏁", tone: "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" },
  { to: "/admin/destination", label: "Destination", short: "Destination", icon: "📍", tone: "bg-amber-100 text-amber-800 hover:bg-amber-200" },
  { to: "/admin/help", label: "Help Desk", short: "Help", icon: "🆘", tone: "bg-red-600 text-white hover:opacity-90" },
  { to: "/admin/messages", label: "Bulk Message", short: "Message", icon: "📢", tone: "bg-primary/10 text-primary hover:bg-primary/20" },
  { to: "/admin/audit", label: "Audit Log", short: "Audit", icon: "📜", tone: "bg-surface text-ink hover:bg-black/5" },
  { to: "/admin/flagged", label: "Flagged Rides", short: "Flagged", icon: "🚩", tone: "bg-red-50 text-red-600 hover:bg-red-100" },
  { to: "/admin/viewers", label: "Viewers", short: "Viewers", icon: "👁️", tone: "bg-primary/10 text-primary hover:bg-primary/20" },
  { to: "/admin/rules", label: "Ride Rules", short: "Rules", icon: "⚙️", tone: "bg-surface text-ink hover:bg-black/5" },
];

// Matches a rider by name, mobile or emergency number, bib or city. Digits in
// the query are compared ignoring spaces and dashes, so "98765 43210" works.
function matchesSearch(r, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  const words = q.replace(/^#/, "");
  if (words === "admin" || words === "admins") return !!r.isAdmin;
  if (r.name.toLowerCase().includes(words) || r.city?.toLowerCase().includes(words)) return true;
  if (r.bibNumber != null && String(r.bibNumber) === words) return true;
  return (
    digits.length >= 3 &&
    digits.length === q.replace(/[\s\-+()]/g, "").length &&
    [r.mobileNumber, r.emergencyMobileNumber].some((n) => n?.includes(digits))
  );
}

function calcAge(birthDate) {
  const dob = new Date(birthDate);
  const diff = Date.now() - dob.getTime();
  return Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000));
}

function StatCard({ icon, label, value, tone }) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl text-lg ${tone}`}>
        {icon}
      </span>
      <div>
        <p className="font-display text-xl font-extrabold text-ink">{value}</p>
        <p className="text-xs font-bold uppercase tracking-wide text-muted">{label}</p>
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const [tab, setTab] = useState("all");
  const [riders, setRiders] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [search, setSearch] = useState("");
  const me = useAdminMe();
  const navigate = useNavigate();
  const adminRiderId = getAdminRiderId();
  const myRideTo = adminRiderId ? `/rides/${adminRiderId}` : "/admin/riders/new?me=1";

  const bounceToLogin = useCallback(
    (message) => {
      if (message.includes("Invalid or expired") || message.includes("Missing admin")) {
        setAdminToken(null);
        navigate("/admin");
        return true;
      }
      return false;
    },
    [navigate]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [riderData, statData] = await Promise.all([
        api.adminListRiders(tab),
        api.adminStats(),
      ]);
      setRiders(riderData);
      setStats(statData);
    } catch (err) {
      if (!bounceToLogin(err.message)) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [tab, bounceToLogin]);

  useEffect(() => {
    if (!getAdminToken()) {
      navigate("/admin");
      return;
    }
    load();
  }, [load, navigate]);

  async function review(id, status) {
    let reviewNote;
    if (status === "rejected") {
      reviewNote = window.prompt("Optional note for this rejection (shown only to admins):") || "";
    }
    setBusyId(id);
    try {
      await api.adminReview(id, status, reviewNote);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRider(r) {
    if (!window.confirm(`Permanently delete ${r.name}? This also removes their rides, GPS history and alerts. It cannot be undone.`)) {
      return;
    }
    setBusyId(r.id);
    try {
      await api.adminDeleteRider(r.id);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function copyTrackingLink(id) {
    const url = publicPageUrl(`rides/${id}`);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      window.prompt("Copy this tracking link:", url);
    }
  }

  const shown = riders.filter((r) => matchesSearch(r, search));

  function logout() {
    setAdminToken(null);
    navigate("/admin");
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="lg:flex lg:items-start lg:gap-6">
        <aside className="mb-4 lg:sticky lg:top-24 lg:mb-0 lg:w-56 lg:flex-shrink-0">
          <div className="card hidden p-3 lg:block">
            <div className="mb-2 flex items-center gap-2 px-2 py-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primaryDark text-base">
                🛠️
              </span>
              <div className="min-w-0">
                <p className="font-display font-extrabold text-ink">Admin</p>
                {me && (
                  <p className="truncate text-xs text-muted">
                    {me.role === "owner" ? "Main admin" : `👑 ${me.name}`}
                  </p>
                )}
              </div>
            </div>
            <nav data-tour="admin-tabs" className="flex flex-col gap-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-display text-sm font-bold transition ${
                    tab === t.key ? "bg-primary text-white" : "text-ink hover:bg-surface"
                  }`}
                >
                  <span>{t.icon}</span>
                  {t.label}
                </button>
              ))}
            </nav>
            <Link
              data-tour="admin-my-ride"
              to={myRideTo}
              className="mt-2 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-primary to-primaryDark px-3 py-2.5 text-left font-display text-sm font-bold text-white shadow-softSm transition hover:opacity-90"
            >
              🚴 My Ride
            </Link>
            <Link
              data-tour="admin-add"
              to="/admin/riders/new"
              className="mt-2 flex items-center gap-3 rounded-2xl bg-primary px-3 py-2.5 text-left font-display text-sm font-bold text-white transition hover:opacity-90"
            >
              ➕ Add rider
            </Link>
            {TOOL_LINKS.map((l) => (
              <Link
                key={l.to}
                data-tour={`admin-tool-${l.short.toLowerCase()}`}
                to={l.to}
                className={`mt-2 flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-display text-sm font-bold transition ${l.tone}`}
              >
                {l.icon} {l.label}
              </Link>
            ))}
            <button
              onClick={logout}
              className="mt-2 flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-display text-sm font-bold text-muted hover:bg-surface"
            >
              🚪 Log out
            </button>
          </div>

          <div className="lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="font-display text-2xl font-extrabold text-ink">Admin 🛠️</h1>
                {me && (
                  <p className="truncate text-xs text-muted">
                    Logged in as {me.role === "owner" ? "main admin" : `👑 ${me.name}`}
                  </p>
                )}
              </div>
              <button onClick={logout} className="btn-ghost px-4 py-2 text-sm">
                Log out
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link data-tour="admin-my-ride" to={myRideTo} className="pill bg-gradient-to-r from-primary to-primaryDark px-3 py-2 text-white">
                🚴 My Ride
              </Link>
              <Link data-tour="admin-add" to="/admin/riders/new" className="pill bg-primary px-3 py-2 text-white">
                ➕ Add
              </Link>
              {TOOL_LINKS.map((l) => (
                <Link key={l.to} data-tour={`admin-tool-${l.short.toLowerCase()}`} to={l.to} className={`pill px-3 py-2 ${l.tone}`}>
                  {l.icon} {l.short}
                </Link>
              ))}
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {stats && (
            <div data-tour="admin-stats" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <StatCard icon="📋" label="Total" value={stats.total} tone="bg-primary/10 text-primary" />
              <StatCard icon="⏳" label="Pending" value={stats.pending} tone="bg-amber-100 text-amber-600" />
              <StatCard icon="✅" label="Approved" value={stats.approved} tone="bg-emerald-100 text-emerald-600" />
              <StatCard icon="❌" label="Rejected" value={stats.rejected} tone="bg-red-100 text-red-500" />
              <Link to="/admin/flagged" className="block">
                <StatCard icon="🚩" label="Flagged Rides" value={stats.flaggedRides} tone="bg-red-100 text-red-500" />
              </Link>
            </div>
          )}

          <div data-tour="admin-tabs" className="mb-5 flex gap-2 overflow-x-auto lg:hidden">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`pill whitespace-nowrap px-4 py-2 text-sm transition ${
                  tab === t.key ? "bg-primary text-white" : "bg-white text-ink shadow-card"
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          <div data-tour="admin-search" className="mb-4">
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">🔍</span>
              <input
                type="search"
                className="input !pl-11"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, phone, bib or city"
                aria-label="Search riders"
              />
            </div>
            {search.trim() && (
              <p className="mt-2 flex flex-wrap items-center gap-2 px-1 text-xs text-muted">
                {shown.length} of {riders.length} {tab === "all" ? "riders" : `${tab} riders`} match
                {tab !== "all" && (
                  <button onClick={() => setTab("all")} className="font-bold text-primary">
                    Search all riders →
                  </button>
                )}
              </p>
            )}
          </div>

          {loading && <p className="text-center text-muted">Loading…</p>}
          {error && (
            <p className="mb-4 rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>
          )}

          {!loading && shown.length === 0 && (
            <div className="card p-8 text-center">
              <p className="font-display font-bold text-ink">
                {riders.length > 0 ? `No riders match "${search.trim()}".` : "No riders here."}
              </p>
            </div>
          )}

          <div className="space-y-4">
            {shown.map((r) => (
              <div key={r.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <Link to={`/admin/riders/${r.id}`} className="flex items-center gap-3">
                    <Avatar src={api.adminPhotoUrl(r.id)} name={r.name} size={14} />
                    <div>
                      <p className="font-display text-lg font-bold text-ink hover:underline">
                        {r.name} {r.bibNumber ? <span className="text-muted">#{r.bibNumber}</span> : null}
                      </p>
                      {r.isAdmin && (
                        <span className="pill mt-1 inline-block bg-amber-100 px-2 py-0.5 text-xs text-amber-700">👑 Admin</span>
                      )}
                      <p className="text-sm text-muted">
                        Submitted {new Date(r.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </Link>
                  <StatusBadge status={r.status} />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 text-sm text-ink sm:grid-cols-2">
                  <p><span className="font-bold">Mobile:</span> {r.mobileNumber}</p>
                  <p><span className="font-bold">Emergency:</span> {r.emergencyMobileNumber}</p>
                  <p><span className="font-bold">Blood group:</span> {r.bloodGroup}</p>
                  <p><span className="font-bold">T-shirt:</span> {r.tshirtSize}</p>
                  <p><span className="font-bold">Age:</span> {calcAge(r.birthDate)} yrs</p>
                  <p><span className="font-bold">City:</span> {r.city}</p>
                  <p className="sm:col-span-2"><span className="font-bold">Address:</span> {r.address}</p>
                  {r.reviewNote && (
                    <p className="sm:col-span-2 text-muted"><span className="font-bold">Note:</span> {r.reviewNote}</p>
                  )}
                </div>

                <div data-tour="admin-rider-actions" className="mt-4 flex flex-wrap gap-2">
                  <AdminCallButtons
                    riderId={r.id}
                    mobileNumber={r.mobileNumber}
                    emergencyMobileNumber={r.emergencyMobileNumber}
                  />
                  <Link to={`/admin/riders/${r.id}`} className="pill bg-primary/10 px-3 py-1.5 text-primary">
                    📊 View details & rides
                  </Link>
                  <button
                    onClick={() => copyTrackingLink(r.id)}
                    className="pill bg-surface px-3 py-1.5 text-ink"
                  >
                    {copiedId === r.id ? "✅ Copied!" : "🔗 Copy tracking link"}
                  </button>
                  {r.status !== "approved" && (
                    <button
                      onClick={() => review(r.id, "approved")}
                      disabled={busyId === r.id}
                      className="pill bg-emerald-100 px-3 py-1.5 text-emerald-600 disabled:opacity-60"
                    >
                      ✅ Approve
                    </button>
                  )}
                  {r.status !== "rejected" && (
                    <button
                      onClick={() => review(r.id, "rejected")}
                      disabled={busyId === r.id}
                      className="pill bg-red-100 px-3 py-1.5 text-red-500 disabled:opacity-60"
                    >
                      ❌ Reject
                    </button>
                  )}
                  {r.status === "approved" && (
                    <button
                      onClick={() => review(r.id, "removed")}
                      disabled={busyId === r.id}
                      className="pill bg-amber-100 px-3 py-1.5 text-amber-700 disabled:opacity-60"
                    >
                      🗑 Remove from board
                    </button>
                  )}
                  <button
                    onClick={() => deleteRider(r)}
                    disabled={busyId === r.id}
                    className="pill bg-red-600 px-3 py-1.5 text-white disabled:opacity-60"
                  >
                    Delete permanently
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
