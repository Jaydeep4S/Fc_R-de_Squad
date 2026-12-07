// Remembers which rider uses this phone, set when they open their own
// tracker link. The board uses it to let them call squad mates.
const KEY = "fc_my_rider_id";

export function getMyRiderId() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// The admin's own rider profile on this device, so they can ride too.
const ADMIN_KEY = "fc_admin_rider_id";

export function getAdminRiderId() {
  try {
    return localStorage.getItem(ADMIN_KEY);
  } catch {
    return null;
  }
}

export function setAdminRiderId(id) {
  try {
    localStorage.setItem(ADMIN_KEY, id);
    localStorage.setItem(KEY, id);
  } catch {
    // storage unavailable — the My Ride shortcut just won't remember them
  }
}

export function setMyRiderId(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // storage unavailable — calling from the board just won't be enabled
  }
}
