import { Route, Routes, useLocation } from "react-router-dom";
import Navbar from "./components/Navbar.jsx";
import AlertCenter from "./components/AlertCenter.jsx";
import Register from "./pages/Register.jsx";
import Board from "./pages/Board.jsx";
import AdminLogin from "./pages/AdminLogin.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import AdminRiderDetail from "./pages/AdminRiderDetail.jsx";
import AdminAddRider from "./pages/AdminAddRider.jsx";
import AdminLiveMap from "./pages/AdminLiveMap.jsx";
import AdminRideRules from "./pages/AdminRideRules.jsx";
import AdminFlaggedRides from "./pages/AdminFlaggedRides.jsx";
import AdminHelpDesk from "./pages/AdminHelpDesk.jsx";
import AdminMessages from "./pages/AdminMessages.jsx";
import AdminAuditLog from "./pages/AdminAuditLog.jsx";
import TrackRide from "./pages/TrackRide.jsx";
import FindMyLink from "./pages/FindMyLink.jsx";
import SquadRides from "./pages/SquadRides.jsx";
import AdminViewers from "./pages/AdminViewers.jsx";
import Watch from "./pages/Watch.jsx";
import AdminDestination from "./pages/AdminDestination.jsx";
import { TourProvider } from "./components/Tour.jsx";
import PerformanceBar from "./components/PerformanceBar.jsx";

export default function App() {
  // A viewer's link shows the map and nothing else of the app.
  if (useLocation().pathname.startsWith("/watch/")) {
    return (
      <Routes>
        <Route path="/watch/:code" element={<Watch />} />
      </Routes>
    );
  }
  return (
    <TourProvider>
      <Navbar />
      <AlertCenter />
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
        <Route path="/admin/viewers" element={<AdminViewers />} />
        <Route path="/feed" element={<SquadRides />} />
        <Route path="/admin/rules" element={<AdminRideRules />} />
        <Route path="/rides" element={<FindMyLink />} />
        <Route path="/rides/:riderId" element={<TrackRide />} />
      </Routes>
      {/* Room so the performance bar never covers the end of a page. */}
      <div aria-hidden className="h-24" style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }} />
      <PerformanceBar />
    </TourProvider>
  );
}
