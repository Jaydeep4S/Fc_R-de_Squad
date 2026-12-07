import { useEffect, useState } from "react";

// The rider's position: the live one while tracking, otherwise one reading
// taken when the page opens — only if location access is already allowed, so
// this never pops up a permission prompt by itself.
export function useMyPosition(livePosition) {
  const [ownFix, setOwnFix] = useState(null);

  useEffect(() => {
    if (livePosition || ownFix || !navigator.geolocation || !navigator.permissions) return;
    let alive = true;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => {
        if (status.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          (pos) => alive && setOwnFix([pos.coords.latitude, pos.coords.longitude]),
          () => {},
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 }
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [livePosition, ownFix]);

  return livePosition || ownFix;
}
