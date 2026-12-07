import crypto from "node:crypto";
import { supabase } from "../db.js";

// Record one event. Never throws — a failed audit write must not fail the
// request it's describing.
export async function logAudit({ riderId = null, actorType, actorId = null, actorName = null, action, details = null }) {
  try {
    const { error } = await supabase.from("audit_logs").insert({
      id: crypto.randomUUID(),
      riderId,
      actorType,
      actorId,
      actorName,
      action,
      details,
      createdAt: new Date().toISOString(),
    });
    if (error) console.error("Audit log write failed:", error);
  } catch (error) {
    console.error("Audit log write failed:", error);
  }
}

export function riderActor(rider) {
  return { actorType: "rider", actorId: rider.id, actorName: riderLabel(rider) };
}

// The main admin is recorded by username; a rider admin by rider id and name.
export function adminActor(req) {
  const admin = req.admin || {};
  const id = admin.riderId || admin.username || "admin";
  return { actorType: "admin", actorId: id, actorName: admin.name || id };
}

export function riderLabel(rider) {
  return rider.bibNumber ? `${rider.name} #${rider.bibNumber}` : rider.name;
}
