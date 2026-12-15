import express from "express";
import { asyncHandler } from "../lib/asyncHandler.js";
import { moreRoutes, planRoutes, routeNow } from "../lib/directions.js";

// Cycling routes between two positions: { from: [lat, lng], to: [lat, lng], want }.
//   want "plan" - routes to choose from, best first
//   want "more" - others besides those (slower)
//   want "now"  - just the one to follow, through `via` ([lat, lng]) if given
const router = express.Router();

const isPosition = (p) =>
  Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

router.post("/", asyncHandler(async (req, res) => {
  const { from, to, want = "plan", via = null } = req.body || {};
  if (!isPosition(from) || !isPosition(to) || (via && !isPosition(via))) {
    return res.status(400).json({ error: "Two positions are required." });
  }
  // No routes when none can be had; the app then shows a straight line.
  const routes =
    want === "now" ? await routeNow(from, to, via) : want === "more" ? await moreRoutes(from, to) : await planRoutes(from, to);
  res.json({ routes });
}));

export default router;
