import { isInstalledApp } from "./lib/platform.js";
const apiOrigin = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const BASE = `${apiOrigin}/api`;

async function handle(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
  return data;
}

export function getAdminToken() {
  return localStorage.getItem("fc_ride_squad_admin_token");
}

export function setAdminToken(token) {
  if (token) localStorage.setItem("fc_ride_squad_admin_token", token);
  else localStorage.removeItem("fc_ride_squad_admin_token");
}

export function isSessionError(err) {
  return err.message.includes("Invalid or expired") || err.message.includes("Missing admin");
}

function authHeaders() {
  const token = getAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const api = {
  async registerRider(formData) {
    const res = await fetch(`${BASE}/riders`, { method: "POST", body: formData });
    return handle(res);
  },

  async getBoard() {
    const res = await fetch(`${BASE}/riders/board`);
    return handle(res);
  },

  // Fire-and-forget: tells the admins' activity log what the rider did
  // (opened their tracker, started/paused/resumed a ride).
  logActivity(riderId, action) {
    const via = isInstalledApp() ? "app" : "browser";
    fetch(`${BASE}/riders/${riderId}/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, via }),
      keepalive: true,
    }).catch(() => {});
  },

  async getStatus(id) {
    const res = await fetch(`${BASE}/riders/${id}/status`);
    return handle(res);
  },

  async lookupRider(mobileNumber) {
    const res = await fetch(`${BASE}/riders/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobileNumber }),
    });
    return handle(res);
  },

  async adminLogin(username, password) {
    const res = await fetch(`${BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    return handle(res);
  },

  // A rider the main admin marked as admin logs in with mobile + date of birth.
  async adminRiderLogin(mobileNumber, birthDate) {
    const res = await fetch(`${BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobileNumber, birthDate }),
    });
    return handle(res);
  },

  async getSettings() {
    const res = await fetch(`${BASE}/settings`);
    return handle(res);
  },

  // Change the flag speed and/or lap distance. `recheck` re-applies the flag
  // speed to every saved ride.
  async adminSaveSettings({ flagSpeedKmh, lapKm, announceKm, announcePlaceKm, recheck }) {
    const res = await fetch(`${BASE}/settings`, {
      method: "PUT",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ flagSpeedKmh, lapKm, announceKm, announcePlaceKm, recheck }),
    });
    return handle(res);
  },

  async adminMe() {
    const res = await fetch(`${BASE}/admin/me`, { headers: authHeaders() });
    return handle(res);
  },

  // Mark a rider as an admin. Main admin only.
  async adminGrantAdmin(riderId) {
    const res = await fetch(`${BASE}/admin/riders/${riderId}/admin`, { method: "PUT", headers: authHeaders() });
    return handle(res);
  },

  async adminRevokeAdmin(riderId) {
    const res = await fetch(`${BASE}/admin/riders/${riderId}/admin`, { method: "DELETE", headers: authHeaders() });
    return handle(res);
  },

  async adminStats() {
    const res = await fetch(`${BASE}/admin/stats`, { headers: authHeaders() });
    return handle(res);
  },

  async adminListRiders(status) {
    const qs = status && status !== "all" ? `?status=${status}` : "";
    const res = await fetch(`${BASE}/admin/riders${qs}`, { headers: authHeaders() });
    return handle(res);
  },

  async adminGetRider(id) {
    const res = await fetch(`${BASE}/admin/riders/${id}`, { headers: authHeaders() });
    return handle(res);
  },

  async adminCreateRider(formData) {
    const res = await fetch(`${BASE}/admin/riders`, { method: "POST", headers: authHeaders(), body: formData });
    return handle(res);
  },

  async adminDeleteRider(id) {
    const res = await fetch(`${BASE}/admin/riders/${id}`, { method: "DELETE", headers: authHeaders() });
    return handle(res);
  },

  async adminReview(id, status, reviewNote) {
    const res = await fetch(`${BASE}/admin/riders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ status, reviewNote }),
    });
    return handle(res);
  },

  async saveRide(payload) {
    const res = await fetch(`${BASE}/rides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return handle(res);
  },

  async getRiderRides(riderId) {
    const res = await fetch(`${BASE}/riders/${riderId}/rides`);
    return handle(res);
  },

  async getRide(rideId) {
    const res = await fetch(`${BASE}/rides/${rideId}`);
    return handle(res);
  },

  async sendLocationPing(riderId, points) {
    const res = await fetch(`${BASE}/locations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ riderId, points }),
    });
    return handle(res);
  },

  async adminGetLiveRiders() {
    const res = await fetch(`${BASE}/admin/live`, { headers: authHeaders() });
    return handle(res);
  },

  async adminGetRiderTrail(riderId) {
    const res = await fetch(`${BASE}/admin/live/${riderId}/trail`, { headers: authHeaders() });
    return handle(res);
  },

  async adminGetRiderRides(riderId) {
    const res = await fetch(`${BASE}/admin/riders/${riderId}/rides`, { headers: authHeaders() });
    return handle(res);
  },

  async adminClearFlag(rideId) {
    const res = await fetch(`${BASE}/admin/rides/${rideId}/clear-flag`, { method: "POST", headers: authHeaders() });
    return handle(res);
  },

  // Viewers: people who may only watch riders on a map.
  async adminListViewers() {
    const res = await fetch(`${BASE}/admin/viewers`, { headers: authHeaders() });
    return handle(res);
  },

  async adminAddViewer(name, riderId) {
    const res = await fetch(`${BASE}/admin/viewers`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ name, riderId }),
    });
    return handle(res);
  },

  async adminRemoveViewer(id) {
    const res = await fetch(`${BASE}/admin/viewers/${id}`, { method: "DELETE", headers: authHeaders() });
    return handle(res);
  },

  async watch(code) {
    const res = await fetch(`${BASE}/watch/${encodeURIComponent(code)}`);
    return handle(res);
  },

  async getRideFeed() {
    const res = await fetch(`${BASE}/rides/feed`);
    return handle(res);
  },

  // Give (on) or take back a "kudos" or "like".
  async reactToRide(rideId, riderId, kind, on) {
    const res = await fetch(`${BASE}/rides/${rideId}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ riderId, kind, on }),
    });
    return handle(res);
  },

  // The name of the area around a position, or null.
  async placeName(lat, lng) {
    const res = await fetch(`${BASE}/places/name`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat, lng }),
    });
    return (await handle(res)).name;
  },

  // Cycling routes between two [lat, lng] positions: [{ km, minutes, line,
  // steps }], empty when there are none to be had right now. `want`: "plan"
  // (to choose from), "more" (others besides) or "now" (one, through `via`).
  async getDirections(from, to, want = "plan", via = null) {
    const res = await fetch(`${BASE}/directions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, want, via }),
    });
    return (await handle(res)).routes || [];
  },

  async adminGetFlaggedRides() {
    const res = await fetch(`${BASE}/admin/flagged-rides`, { headers: authHeaders() });
    return handle(res);
  },

  async createAlert(riderId, lat, lng, message) {
    const res = await fetch(`${BASE}/alerts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ riderId, lat, lng, message }),
    });
    return handle(res);
  },

  // Where SOS alerts were raised: unresolved ones plus recently resolved.
  async getSosSpots() {
    const res = await fetch(`${BASE}/alerts/spots`);
    return handle(res);
  },

  async getActiveAlerts() {
    const res = await fetch(`${BASE}/alerts/active`);
    return handle(res);
  },

  async resolveAlert(id, riderId) {
    const res = await fetch(`${BASE}/alerts/${id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ riderId }),
    });
    return handle(res);
  },

  // Returns { name, mobileNumber } for an approved squad mate; the caller
  // must be an approved rider themselves.
  async callRider(targetId, callerId) {
    const res = await fetch(`${BASE}/riders/${targetId}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callerId }),
    });
    return handle(res);
  },

  // Best performers for the range [from, to) and overall up to `to`. Pass a
  // null `from` for all time.
  async getPerformance(from, to) {
    const qs = new URLSearchParams(from ? { from, to } : { to });
    const res = await fetch(`${BASE}/riders/performance?${qs}`);
    return handle(res);
  },

  // Ranking for one race session (its id), or every race day together ("all"),
  // optionally only the race days that started between `from` and `to`.
  async getRacePerformance(raceId, from = null, to = null) {
    const qs = new URLSearchParams({ race: raceId, ...(from ? { from } : {}), ...(to ? { to } : {}) });
    const res = await fetch(`${BASE}/riders/performance?${qs}`);
    return handle(res);
  },

  async getRaces() {
    const res = await fetch(`${BASE}/race`);
    return handle(res);
  },

  // Start a race now ({ name }), or schedule one ({ name, startsAt, endsAt }).
  async adminCreateRace(body = {}) {
    const res = await fetch(`${BASE}/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    });
    return handle(res);
  },

  async adminEndRace(id) {
    const res = await fetch(`${BASE}/race/${encodeURIComponent(id)}/end`, { method: "POST", headers: authHeaders() });
    return handle(res);
  },

  async adminUpdateRace(id, body) {
    const res = await fetch(`${BASE}/race/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    });
    return handle(res);
  },

  async adminDeleteRace(id) {
    const res = await fetch(`${BASE}/race/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders() });
    return handle(res);
  },

  // Squad mates' live positions; the viewer must be an approved rider.
  async getSquadLive(riderId) {
    const res = await fetch(`${BASE}/riders/${riderId}/squad-live`);
    return handle(res);
  },

  async getMyMessages(riderId) {
    const res = await fetch(`${BASE}/riders/${riderId}/messages`);
    return handle(res);
  },

  // Fire-and-forget: records that the admin dialed this rider. keepalive lets
  // it finish even as the tel: link hands off to the phone app.
  adminLogCall(riderId, which = "mobile") {
    fetch(`${BASE}/admin/riders/${riderId}/call-log`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ which }),
    }).catch(() => {});
  },

  async adminListAlerts(status) {
    const qs = status && status !== "all" ? `?status=${status}` : "";
    const res = await fetch(`${BASE}/admin/alerts${qs}`, { headers: authHeaders() });
    return handle(res);
  },

  async adminSendMessage(body, audience, riderIds) {
    const res = await fetch(`${BASE}/admin/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ body, audience, riderIds }),
    });
    return handle(res);
  },

  async adminListMessages() {
    const res = await fetch(`${BASE}/admin/messages`, { headers: authHeaders() });
    return handle(res);
  },

  async adminAudit({ riderId, action, before, limit } = {}) {
    const qs = new URLSearchParams();
    if (riderId) qs.set("riderId", riderId);
    if (action) qs.set("action", action);
    if (before) qs.set("before", before);
    if (limit) qs.set("limit", String(limit));
    const res = await fetch(`${BASE}/admin/audit?${qs}`, { headers: authHeaders() });
    return handle(res);
  },

  async getDestination() {
    const res = await fetch(`${BASE}/destination`);
    return handle(res);
  },

  async adminSetDestination({ name, note, lat, lng }) {
    const res = await fetch(`${BASE}/destination`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ name, note, lat, lng }),
    });
    return handle(res);
  },

  async adminClearDestination() {
    const res = await fetch(`${BASE}/destination`, { method: "DELETE", headers: authHeaders() });
    return handle(res);
  },

  photoUrl(id) {
    return `${BASE}/riders/${id}/photo`;
  },

  adminPhotoUrl(id) {
    return `${BASE}/admin/riders/${id}/photo`;
  },

  authHeaders,
};
