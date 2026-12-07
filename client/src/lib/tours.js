import { matchPath } from "react-router-dom";
import { getAdminToken } from "../api.js";

// Each step highlights the element marked data-tour="<target>". A step with no
// target shows as a centred card. `route` moves the user to that page first
// (steps without one stay on the current page). `optional` steps are skipped
// when their element isn't on screen, e.g. a card that only shows with data.
export const TOURS = {
  rider: {
    steps: [
      {
        route: "/",
        title: "Welcome to FC RIDE SQUAD 👋",
        body: "This quick tour shows you how to join the 450 km ride, meet the squad and track your practice rides. It takes about a minute.",
      },
      {
        route: "/",
        target: "register-photo",
        title: "Add your photo 📷",
        body: "Tap the circle to take a selfie or pick a photo. The organisers use it to recognise you, and it appears next to your name on the Board.",
      },
      {
        route: "/",
        target: "register-private",
        title: "Your details stay private 🔒",
        body: "Only the organisers can see your mobile number, emergency contact and address. The public Board shows just your name, city, blood group and T-shirt size.",
      },
      {
        route: "/",
        target: "register-submit",
        title: "Submit and wait for approval ✅",
        body: "An admin reviews every registration. After you submit, you get a link to your personal ride tracker. Bookmark it!",
      },
      {
        route: "/board",
        target: "hero-stats",
        title: "The Squad board 🏁",
        body: "Once you're approved, you get a bib number and appear here. These counters show how many riders are confirmed and how many practice kilometres the squad has covered.",
      },
      {
        route: "/board",
        target: "board-list",
        title: "Leaderboard 🥇",
        body: "Riders are ranked by practice distance, and the top three get medals. Once you've opened your tracker on this phone, a 📞 button lets you call squad mates straight from here.",
      },
      {
        route: "/board",
        target: "performance-bar",
        title: "Best performers 🏆",
        body: "This bar stays at the bottom of every page, showing today's best performer and the overall leader. Tap it to pick a date range (a day, last 7 days, this month or all time) and see its records and full ranking.",
      },
      {
        route: "/rides",
        target: "findlink-form",
        title: "Lost your tracker link? 🔎",
        body: "Enter the mobile number you registered with and you'll go straight back to your personal tracker.",
      },
      {
        route: "/rides",
        title: "What your tracker does 📍",
        body: "Your personal tracker page lets you:",
        bullets: [
          { icon: "▶️", text: "Record practice rides with GPS: distance, speed, time and route" },
          { icon: "⏱️", text: "See your speed for every km, plus your overall km and average speed. The timer auto-pauses when you stop" },
          { icon: "🛰️", text: "See where squad mates are on a map, ranked by km covered on this ride" },
          { icon: "📡", text: "Keep recording with no signal. Everything syncs when you're back in range" },
          { icon: "🆘", text: "Send a help alert saying what's wrong. It sounds an alarm for the whole group and marks the spot on the map" },
          { icon: "📢", text: "Read announcements from the organisers" },
        ],
      },
      {
        target: "navbar-help",
        title: "Replay any time ❓",
        body: "Tap ? to see this tour again, or ☰ to switch between Join, Board, My Rides and Admin. Enjoy the ride! 🚴",
      },
    ],
  },

  tracker: {
    steps: [
      {
        title: "Your personal tracker 🚴",
        body: "This page belongs to you, so bookmark it. Here's a quick look at what it can do.",
      },
      {
        target: "tracker-messages",
        optional: true,
        title: "Messages from the organisers 📢",
        body: "Announcements from the admins appear here. The page checks for new ones every minute, even while you're riding.",
      },
      {
        target: "tracker-sos",
        title: "Emergency help 🆘",
        body: "If you're in trouble, tap this and pick what's wrong: puncture, road closed, crash, medical, lost and more. An alarm sounds on every rider's and admin's screen with your problem and location. Your spot is marked 🆘 on everyone's map, so even riders who missed the alarm see it, and anyone who rides within 300 m of it gets a warning saying what happened there. Tap \"I'm safe now\" when you're OK.",
      },
      {
        target: "tracker-nav",
        title: "Navigation view 🧭",
        body: "Starting a ride opens a full-screen navigation map that follows you. It warns about traffic signals, speed breakers and railway crossings ahead, shows hospitals, medical stores, police stations, hotels, water and fuel nearby (tap one for directions), and keeps the screen on. Tap ✕ Exit to come back here.",
      },
      {
        target: "tracker-destination",
        optional: true,
        title: "Destination 🏁",
        body: "Where the squad is heading, set by the organisers, and how far it is from you. Tap Navigate for turn-by-turn directions in Google Maps. The 🏁 flag also shows on your maps.",
      },
      {
        target: "tracker-map",
        title: "Live map and stats 🗺️",
        body: "As you ride, see your route, distance, duration, current speed and average speed. Stop for 45 seconds and the timer auto-pauses until you move again. Your speed for every km (or every {lap} km lap) appears underneath.",
      },
      {
        target: "tracker-start",
        title: "Start, pause and end a ride ▶️",
        body: "Tap Start Ride and keep this page open. Tap Pause for a break (time and distance stop until you Resume). With no signal, GPS keeps recording and everything syncs automatically later. If the app closes mid-ride, it picks up where you left off.",
      },
      {
        target: "tracker-squad",
        optional: true,
        title: "Squad live 🛰️",
        body: "See where your squad mates are. Riders on the road are ranked by km covered on their current ride. Tap 🧭 for directions to someone or 📞 to call them. Use it to meet up or get help.",
      },
      {
        target: "tracker-performance",
        title: "My performance 📊",
        body: "Your total km, overall average speed, number of rides and longest ride, across everything you've saved.",
      },
      {
        target: "tracker-history",
        title: "Ride history 📈",
        body: "Every saved ride is listed here, and you can filter by date. Open a ride to see its route and {lap} km lap times. Rides faster than {flag} km/h are flagged for the organisers to check.",
      },
      {
        target: "performance-bar",
        title: "Best performers 🏆",
        body: "Always at the bottom of the screen: today's best performer and the overall leader. Tap it to pick a date range and see its records and full ranking.",
      },
      {
        target: "navbar-help",
        title: "Replay any time ❓",
        body: "Tap ? on any page to see its tour again. Ride safe! 🚴",
      },
    ],
  },

  admin: {
    steps: [
      {
        route: "/admin/dashboard",
        title: "Admin dashboard 🛠️",
        body: "Here you manage registrations and keep the squad safe on the road. Let's go through the tools.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-stats",
        title: "At a glance 📊",
        body: "Total, pending, approved and rejected riders, plus rides flagged for suspicious speed. Tap Flagged Rides to review them.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tabs",
        title: "Filter riders 📋",
        body: "Switch between all, pending, approved, rejected and removed riders. New registrations land in Pending.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-search",
        title: "Find a rider 🔍",
        body: "Search by name, mobile or emergency number, bib or city. Handy when someone calls in and you need their details fast.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-rider-actions",
        optional: true,
        title: "Review each rider ✅",
        body: "From each rider's card you can:",
        bullets: [
          { icon: "📞", text: "Call the rider or their emergency contact" },
          { icon: "📊", text: "Open their details and ride history" },
          { icon: "🔗", text: "Copy their personal tracking link to send them" },
          { icon: "✅", text: "Approve them, which assigns a bib number and puts them on the Board" },
          { icon: "❌", text: "Reject them, or remove an approved rider from the Board" },
        ],
      },
      {
        route: "/admin/dashboard",
        target: "admin-my-ride",
        title: "My Ride 🚴",
        body: "Ride with the squad yourself. The first time, create your rider profile (or open your name and tap \"This is me\"). After that this opens your tracker, with every rider feature: rides, {lap} km laps, squad live map, SOS and messages.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-add",
        title: "Add a rider ➕",
        body: "Register a rider yourself, for example someone who can't fill in the form.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-live",
        title: "Live Map 🛰️",
        body: "See where each approved rider is, ranked by km covered on their current ride. The map refreshes every 15 seconds.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-destination",
        title: "Destination 📍",
        body: "Pin where the squad should go: tap the map, use your location, or paste coordinates. Every rider sees it with a Navigate button for turn-by-turn directions.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-help",
        title: "Help Desk 🆘",
        body: "Lists every SOS a rider has raised. Call the rider or their emergency contact, then mark the alert resolved.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-message",
        title: "Bulk Message 📢",
        body: "Send an announcement that appears on every rider's tracker page.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-flagged",
        title: "Flagged Rides 🚩",
        body: "Rides over the {flag} km/h speed limit: an average above {flag} km/h, or a full minute above it. Check them before trusting the distance.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-rules",
        title: "Ride Rules ⚙️",
        body: "Change the flag speed (now {flag} km/h) and the lap distance (now {lap} km) for everyone. When you change the speed you can re-check every saved ride, so flags and best performers follow the new rule.",
      },
      {
        route: "/admin/dashboard",
        target: "admin-tool-audit",
        title: "Audit Log 📜",
        body: "A record of everything that happens: registrations, approvals, rides, SOS alerts, calls and messages.",
      },
      {
        route: "/admin/dashboard",
        target: "performance-bar",
        title: "Best performers 🏆",
        body: "On every page: today's best performer and the overall leader. Tap it to check records and rankings for any date range.",
      },
      {
        route: "/admin/dashboard",
        title: "Share admin duties 👑",
        body: "The main admin can mark any approved rider as an admin: open their details and tap \"Make admin\". They log in here as \"Rider admin\" with their mobile number and date of birth, and get every admin page. Admins are marked 👑 (search \"admin\" to list them). Tap \"Change to rider\" to take it back. They're logged out at once.",
      },
      {
        route: "/admin/dashboard",
        title: "When someone needs help 🚨",
        body: "If a rider raises an SOS, a red alarm banner appears at the top of every page. Tap Silence to stop the sound on this device, and Mark resolved once the rider is safe. The spot stays on the live map as a red 🆘 pin (grey once resolved, for 12 hours).",
      },
    ],
  },
};

function isTrackerPage(pathname) {
  return !!matchPath("/rides/:riderId", pathname);
}

// The tour that explains the page the user is on (used by the ? button).
export function tourForPath(pathname) {
  if (isTrackerPage(pathname)) return "tracker";
  if (pathname.startsWith("/admin") && getAdminToken()) return "admin";
  return "rider";
}

// The tour to show automatically on someone's first visit to this page, if any.
export function autoTourForPath(pathname) {
  if (isTrackerPage(pathname)) return "tracker";
  if (pathname === "/admin/dashboard" && getAdminToken()) return "admin";
  if (["/", "/board", "/rides"].includes(pathname)) return "rider";
  return null;
}
