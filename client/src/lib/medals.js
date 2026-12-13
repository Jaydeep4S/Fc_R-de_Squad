// Gold, silver and bronze for the top three, shared by lists and map pins.
// Tailwind classes are written out in full so Tailwind keeps them.
export const MEDALS = [
  { emoji: "🥇", name: "Gold", hex: "#F5B301", row: "bg-amber-50 ring-2 ring-amber-400", badge: "bg-amber-400 text-amber-950" },
  { emoji: "🥈", name: "Silver", hex: "#B8C2CF", row: "bg-slate-100 ring-2 ring-slate-400", badge: "bg-slate-300 text-slate-900" },
  { emoji: "🥉", name: "Bronze", hex: "#D9883F", row: "bg-orange-50 ring-2 ring-orange-400", badge: "bg-orange-400 text-orange-950" },
];

// `rank` counts from 1. Null past third place.
export const medalFor = (rank) => (rank >= 1 && rank <= 3 ? MEDALS[rank - 1] : null);
