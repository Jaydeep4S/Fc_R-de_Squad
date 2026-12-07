import jwt from "jsonwebtoken";
import { getRow } from "../db.js";
import { getAdminRole } from "../lib/adminRoles.js";
import { riderLabel } from "../lib/audit.js";

const SESSION_ENDED = "Invalid or expired session. Please log in again.";

// Who an admin token belongs to, or null if it isn't valid any more.
// - The main admin (from .env) is role "owner".
// - A rider made admin is role "rider". Their access is checked on every
//   request, so changing them back to a rider or removing them from the squad
//   ends their session straight away.
export async function verifyAdminToken(token) {
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }

  if (payload.role !== "rider") {
    return { role: "owner", username: payload.username, name: payload.username, riderId: null };
  }

  const [role, rider] = await Promise.all([getAdminRole(payload.riderId), getRow("riders", "id", payload.riderId)]);
  if (!role || !rider || rider.status !== "approved" || role.grantedAt !== payload.grantedAt) return null;
  return { role: "rider", username: rider.mobileNumber, name: riderLabel(rider), riderId: rider.id };
}

export function bearerToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

export async function requireAdmin(req, res, next) {
  const token = bearerToken(req);
  if (!token) return res.status(401).json({ error: "Missing admin token." });

  try {
    const admin = await verifyAdminToken(token);
    if (!admin) return res.status(401).json({ error: SESSION_ENDED });
    req.admin = admin;
    next();
  } catch (error) {
    next(error);
  }
}

// Only the main admin may hand out or take back admin roles.
export function requireOwner(req, res, next) {
  if (req.admin?.role === "owner") return next();
  return res.status(403).json({ error: "Only the main admin can change admin roles." });
}
