import { run, supabase } from "../db.js";

// Riders the main admin has marked as admins. A rider admin logs in with their
// mobile number and the date of birth on their profile; there is no password.
export const ROLES_TABLE_MISSING =
  "Supabase can't find the admin_roles table. If you've just created it, wait a minute and try again; " +
  "otherwise run server/supabase/schema.sql in the Supabase SQL Editor.";

export function isMissingTable(error) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs a write on admin_roles. Supabase can take a few seconds to notice a
// table that was just created, so a "missing table" answer is retried twice
// before giving up. Resolves to { data, error } like supabase-js.
export async function writeRoles(buildQuery) {
  let result = await buildQuery();
  for (let attempt = 0; attempt < 2 && isMissingTable(result.error); attempt++) {
    await sleep(2000);
    result = await buildQuery();
  }
  return result;
}

// The admin role of one rider, or null. Before the table exists nobody has one.
export async function getAdminRole(riderId) {
  try {
    return await run(supabase.from("admin_roles").select("*").eq("riderId", riderId).maybeSingle());
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

// Ids of every rider who is an admin.
export async function adminRiderIds() {
  try {
    const rows = await run(supabase.from("admin_roles").select("riderId"));
    return new Set(rows.map((r) => r.riderId));
  } catch (error) {
    if (isMissingTable(error)) return new Set();
    throw error;
  }
}

// Accepts 10 digits, or the same with +91 / spaces / dashes.
export function normalizeMobile(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits.length === 10 ? digits : null;
}

// The date part of a birth date, as YYYY-MM-DD, or null.
export function birthDateKey(value) {
  const m = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
