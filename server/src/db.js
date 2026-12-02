import { createClient } from "@supabase/supabase-js";

if (!process.env.SUPABASE_URL) {
  throw new Error("Missing required environment variable SUPABASE_URL.");
}

const supabaseSecretKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseSecretKey) {
  throw new Error("Set SUPABASE_SECRET_KEY in server/.env.");
}

export const supabase = createClient(
  process.env.SUPABASE_URL,
  supabaseSecretKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

function throwOnError({ data, error }) {
  if (error) throw error;
  return data;
}

export async function run(query) {
  return throwOnError(await query);
}

export async function readPages(buildQuery) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await run(buildQuery(offset, offset + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export async function readTable(table) {
  return readPages((from, to) =>
    supabase.from(table).select("*").order("id").range(from, to)
  );
}

export async function getRow(table, column, value) {
  if (value === undefined || value === null) return null;
  return run(supabase.from(table).select("*").eq(column, value).maybeSingle());
}

export async function insertRow(table, row) {
  return run(supabase.from(table).insert(row).select().single());
}

export async function updateRow(table, id, updates) {
  return run(supabase.from(table).update(updates).eq("id", id).select().maybeSingle());
}

export async function deleteRow(table, id) {
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) throw error;
}

export async function nextBibNumber() {
  return run(supabase.rpc("next_bib_number"));
}
