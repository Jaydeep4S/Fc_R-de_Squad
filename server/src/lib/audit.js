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

export function adminActor(req) {
  const username = req.admin?.username || "admin";
  return { actorType: "admin", actorId: username, actorName: username };
}

export function riderLabel(rider) {
  return rider.bibNumber ? `${rider.name} #${rider.bibNumber}` : rider.name;
}
