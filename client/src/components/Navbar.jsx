import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTour } from "./Tour.jsx";
import { tourForPath } from "../lib/tours.js";
import { getMyRiderId } from "../lib/myRider.js";

const LINKS = [
  { to: "/", label: "Join", icon: "📝" },
  { to: "/board", label: "Board", icon: "🏁" },
  { to: "/rides", label: "My Rides", icon: "📍" },
  { to: "/feed", label: "Squad Rides", icon: "👏" },
  { to: "/admin", label: "Admin", icon: "🔐" },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const { startTour } = useTour();
  const { pathname } = useLocation();
  const myRiderId = getMyRiderId();
  const links = LINKS.map((l) => (l.to === "/rides" && myRiderId ? { ...l, to: `/rides/${myRiderId}` } : l));

  return (
    <div className="safe-top-pad sticky top-0 z-20 bg-surface/80 px-4 pb-2 backdrop-blur">
      <div className="mx-auto max-w-3xl">
        <div className="card flex items-center justify-between gap-3 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-3">
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-black shadow-softSm">
              <img src={`${import.meta.env.BASE_URL}logo-icon.png`} alt="FC RIDE SQUAD" className="h-full w-full object-cover" />
            </span>
            <span className="leading-tight">
              <span className="block font-display text-base font-extrabold text-ink">
                FC RIDE SQUAD
              </span>
              <span className="flex items-center gap-1 text-xs text-muted">
                <span>📍</span> 450km Group Ride
              </span>
            </span>
          </NavLink>

          <div className="flex flex-shrink-0 items-center gap-2">
            <button
              data-tour="navbar-help"
              onClick={() => {
                setOpen(false);
                startTour(tourForPath(pathname));
              }}
              aria-label="Take the app tour"
              title="Take the app tour"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 font-display text-lg font-extrabold text-primary transition active:scale-95"
            >
              ?
            </button>
            <button
              onClick={() => setOpen((o) => !o)}
              aria-label="Menu"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface text-ink transition active:scale-95"
            >
              {open ? "✕" : "☰"}
            </button>
          </div>
        </div>

        {open && (
          <div className="card mt-2 flex flex-col gap-1 p-2">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-2xl px-4 py-3 font-display font-bold transition ${
                    isActive ? "bg-primary text-white" : "text-ink hover:bg-surface"
                  }`
                }
              >
                <span>{link.icon}</span>
                {link.label}
              </NavLink>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
