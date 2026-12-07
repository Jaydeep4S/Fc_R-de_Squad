import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setAdminToken } from "../api.js";
import { setAdminRiderId } from "../lib/myRider.js";

const MODES = [
  { key: "rider", label: "🚴 Rider admin" },
  { key: "owner", label: "🔐 Main admin" },
];
const MODE_KEY = "fc_admin_login_mode";

function savedMode() {
  try {
    return localStorage.getItem(MODE_KEY) === "owner" ? "owner" : "rider";
  } catch {
    return "rider";
  }
}

// Main admin: username + password. A rider marked as admin: mobile number +
// the date of birth on their profile.
export default function AdminLogin() {
  const [mode, setMode] = useState(savedMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mobile, setMobile] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { token, admin } =
        mode === "rider"
          ? await api.adminRiderLogin(mobile.trim(), birthDate)
          : await api.adminLogin(username.trim(), password);
      setAdminToken(token);
      try {
        localStorage.setItem(MODE_KEY, mode); // open on the same tab next time
      } catch {
        // storage unavailable
      }
      // A rider admin's own tracker is their "My Ride".
      if (admin?.role === "rider" && admin.riderId) setAdminRiderId(admin.riderId);
      navigate("/admin/dashboard");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <form onSubmit={handleSubmit} className="card space-y-4 p-6">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primaryDark text-2xl shadow-softSm">
            🔐
          </span>
          <h1 className="mt-3 font-display text-2xl font-extrabold text-ink">Admin Login</h1>
        </div>

        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={mode === m.key}
              onClick={() => {
                setMode(m.key);
                setError("");
              }}
              className={`rounded-xl px-2 py-2 font-display text-sm font-bold transition ${
                mode === m.key ? "bg-white text-ink shadow-softSm" : "text-muted"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === "rider" ? (
          <>
            <p className="text-sm text-muted">For riders the main admin has made admins.</p>
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">Mobile number</span>
              <input
                className="input"
                type="tel"
                inputMode="numeric"
                placeholder="10-digit mobile number"
                autoComplete="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">Date of birth</span>
              <input
                className="input"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                required
              />
            </label>
          </>
        ) : (
          <>
            <input
              className="input"
              placeholder="Username"
              aria-label="Username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
            <input
              className="input"
              placeholder="Password"
              aria-label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </>
        )}

        {error && (
          <p className="rounded-2xl bg-red-100 p-2 text-sm font-bold text-red-600">{error}</p>
        )}
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? "Logging in…" : "Log in"}
        </button>
      </form>
    </div>
  );
}
