import { useState } from "react";
import { api } from "../api.js";

// Admin or rider, for one rider. Any admin can switch it. A rider admin logs
// in with their mobile number and date of birth.
export default function AdminRoleCard({ rider, me, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canChange = !!me; // every logged-in admin, main or rider admin
  const first = rider.name.split(" ")[0];

  async function setAdmin(makeAdmin) {
    const self = me?.riderId === rider.id;
    const question = self
      ? "Change yourself back to a rider? You'll lose admin access and be logged out straight away."
      : `Change ${rider.name} back to a rider? They'll be logged out of the admin pages straight away.`;
    if (!makeAdmin && !window.confirm(question)) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = makeAdmin ? await api.adminGrantAdmin(rider.id) : await api.adminRevokeAdmin(rider.id);
      onChange({ isAdmin: result.isAdmin, adminSince: result.adminSince || null });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-tour="admin-role" className="card mt-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold text-ink">Role</h2>
        <span className={`pill px-3 py-1 ${rider.isAdmin ? "bg-amber-100 text-amber-700" : "bg-surface text-muted"}`}>
          {rider.isAdmin ? "👑 Admin" : "🚴 Rider"}
        </span>
      </div>

      <p className="mt-2 text-sm text-muted">
        {rider.isAdmin
          ? `${first} can use every admin page${rider.adminSince ? ` (admin since ${new Date(rider.adminSince).toLocaleDateString()})` : ""}. They log in as "Rider admin" with their mobile number and date of birth.`
          : `${first} is a rider.${rider.status === "approved" ? "" : " Only approved riders can be made admins."}`}
      </p>

      {error && <p className="mt-3 rounded-2xl bg-red-100 p-2 text-sm font-bold text-red-600">{error}</p>}

      {canChange ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {rider.isAdmin ? (
            <button onClick={() => setAdmin(false)} disabled={busy} className="pill bg-amber-100 px-3 py-1.5 text-amber-700 disabled:opacity-60">
              {busy ? "Saving…" : "🚴 Change to rider"}
            </button>
          ) : (
            rider.status === "approved" && (
              <button onClick={() => setAdmin(true)} disabled={busy} className="pill bg-amber-100 px-3 py-1.5 text-amber-700 disabled:opacity-60">
                {busy ? "Saving…" : "👑 Make admin"}
              </button>
            )
          )}
        </div>
      ) : null}
    </div>
  );
}
