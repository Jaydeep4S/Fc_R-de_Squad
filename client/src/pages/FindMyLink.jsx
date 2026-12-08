import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { getMyRiderId } from "../lib/myRider.js";
import Hero from "../components/Hero.jsx";

export default function FindMyLink() {
  const [searchParams] = useSearchParams();
  const [mobileNumber, setMobileNumber] = useState(() => (searchParams.get("mobile") || "").replace(/\D/g, "").slice(0, 10));
  // The rider already using this phone, if any: offer a one-tap way back in.
  const [myId] = useState(getMyRiderId);
  const [myName, setMyName] = useState(null);

  useEffect(() => {
    if (!myId) return;
    api.getStatus(myId).then((s) => setMyName(s.name)).catch(() => {});
  }, [myId]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setFound(null);
    setLoading(true);
    try {
      const result = await api.lookupRider(mobileNumber);
      setFound(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <Hero
        eyebrow="MY RIDES"
        title="Find Your Tracker 🔎"
        subtitle="Lost your personal ride-tracking link? Enter the mobile number you registered with."
      />

      <div className="mx-auto max-w-sm px-4 py-6">
        {myId && (
          <div className="card mb-4 p-5 text-center">
            <p className="text-sm text-muted">This phone is already registered</p>
            <p className="mt-1 font-display text-lg font-extrabold text-ink">
              {myName ? `as ${myName}` : "to a rider"}
            </p>
            <Link to={`/rides/${myId}`} className="btn-primary mt-3 block">
              🚴 Open my tracker →
            </Link>
            <p className="mt-3 text-xs text-muted">Not you? Log in with your own mobile number below.</p>
          </div>
        )}

        <form data-tour="findlink-form" onSubmit={handleSubmit} className="card space-y-4 p-5">
          <label className="block">
            <span className="mb-1.5 block font-display text-sm font-bold text-ink">
              Mobile number
            </span>
            <input
              className="input"
              required
              inputMode="numeric"
              pattern="[0-9]{10}"
              maxLength={10}
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, ""))}
              placeholder="9876543210"
            />
          </label>

          {error && (
            <p className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-600">{error}</p>
          )}

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? "Searching…" : "Find my tracker"}
          </button>
        </form>

        {found && (
          <div className="card mt-4 p-5 text-center">
            <p className="text-3xl">🎉</p>
            <p className="mt-1 font-display font-bold text-ink">Found it, {found.name}!</p>
            <Link to={`/rides/${found.id}`} className="btn-primary mt-4 block">
              Continue to my tracker →
            </Link>
          </div>
        )}

        <p className="mt-4 text-center text-xs text-muted">
          Registered but no rides showing? Make sure you're entering the same number you signed
          up with.
        </p>
        <p className="mt-2 text-center text-xs text-muted">
          New rider?{" "}
          <Link to="/?new=1" className="font-bold text-primary">
            Register here
          </Link>
        </p>
      </div>
    </div>
  );
}
