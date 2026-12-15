import { lazy, Suspense } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import Navbar from "./components/Navbar.jsx";
import AlertCenter from "./components/AlertCenter.jsx";
import Register from "./pages/Register.jsx";
import TrackRide from "./pages/TrackRide.jsx";
import { TourProvider } from "./components/Tour.jsx";
import PerformanceBar from "./components/PerformanceBar.jsx";
import GpsGuard from "./components/GpsGuard.jsx";

// Pages other than the tracker and the sign-up load when first opened, so the
// app starts faster.
const Board = lazy(() => import("./pages/Board.jsx"));
const AdminLogin = lazy(() => import("./pages/AdminLogin.jsx"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard.jsx"));
const AdminRiderDetail = lazy(() => import("./pages/AdminRiderDetail.jsx"));
const AdminAddRider = lazy(() => import("./pages/AdminAddRider.jsx"));
const AdminLiveMap = lazy(() => import("./pages/AdminLiveMap.jsx"));
const AdminRideRules = lazy(() => import("./pages/AdminRideRules.jsx"));
const AdminFlaggedRides = lazy(() => import("./pages/AdminFlaggedRides.jsx"));
const AdminHelpDesk = lazy(() => import("./pages/AdminHelpDesk.jsx"));
const AdminMessages = lazy(() => import("./pages/AdminMessages.jsx"));
const AdminAuditLog = lazy(() => import("./pages/AdminAuditLog.jsx"));
const FindMyLink = lazy(() => import("./pages/FindMyLink.jsx"));
const SquadRides = lazy(() => import("./pages/SquadRides.jsx"));
const AdminViewers = lazy(() => import("./pages/AdminViewers.jsx"));
const Watch = lazy(() => import("./pages/Watch.jsx"));
const AdminDestination = lazy(() => import("./pages/AdminDestination.jsx"));
const AdminRace = lazy(() => import("./pages/AdminRace.jsx"));

const pageLoading = <p className="py-16 text-center text-sm text-muted">Loading…</p>;

export default function App() {
  // A viewer's link shows the map and nothing else of the app.
  if (useLocation().pathname.startsWith("/watch/")) {
    return (
      <Suspense fallback={pageLoading}>
        <Routes>
          <Route path="/watch/:code" element={<Watch />} />
        </Routes>
      </Suspense>
    );
  }
  return (
    <TourProvider>
      <Navbar />
      <AlertCenter />
      <Suspense fallback={pageLoading}>
      <Routes>
        <Route path="/" element={<Register />} />
        <Route path="/board" element={<Board />} />
        <Route path="/admin" element={<AdminLogin />} />
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/admin/riders/new" element={<AdminAddRider />} />
        <Route path="/admin/riders/:id" element={<AdminRiderDetail />} />
        <Route path="/admin/live" element={<AdminLiveMap />} />
        <Route path="/admin/flagged" element={<AdminFlaggedRides />} />
        <Route path="/admin/help" element={<AdminHelpDesk />} />
        <Route path="/admin/messages" element={<AdminMessages />} />
        <Route path="/admin/audit" element={<AdminAuditLog />} />
        <Route path="/admin/destination" element={<AdminDestination />} />
        <Route path="/admin/race" element={<AdminRace />} />
        <Route path="/admin/viewers" element={<AdminViewers />} />
        <Route path="/feed" element={<SquadRides />} />
        <Route path="/admin/rules" element={<AdminRideRules />} />
        <Route path="/rides" element={<FindMyLink />} />
        <Route path="/rides/:riderId" element={<TrackRide />} />
      </Routes>
      </Suspense>
      {/* Room so the ranking button never covers the end of a page. */}
      <div aria-hidden className="h-16" style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }} />
      <PerformanceBar />
      <GpsGuard />
    </TourProvider>
  );
}
