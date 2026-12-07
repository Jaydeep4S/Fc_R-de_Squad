import { useEffect, useState } from "react";
import { api, getAdminToken } from "../api.js";

// Who is logged in to the admin pages: { role: "owner" | "rider", name, riderId }.
// "owner" is the main admin; "rider" is a rider the main admin made an admin.
// Fetched once per login and shared by every page.
let cache = { token: null, promise: null };

function loadMe() {
  const token = getAdminToken();
  if (!token) return Promise.resolve(null);
  if (cache.token !== token) cache = { token, promise: api.adminMe().catch(() => null) };
  return cache.promise;
}

export function useAdminMe() {
  const [me, setMe] = useState(null);
  useEffect(() => {
    let alive = true;
    loadMe().then((m) => alive && setMe(m));
    return () => {
      alive = false;
    };
  }, []);
  return me;
}
