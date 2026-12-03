import type { PriceGroup, Quote } from "@/lib/pricing/pricing";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The short line under a group's name, like "20 parts" or "2 sockets · 1 track". */
export function groupSummary(g: PriceGroup): string {
  const all = [...g.lines, ...g.quoted];
  const quoted = g.quoted.length ? ` · ${g.quoted.length} to be quoted` : "";
  switch (g.id) {
    case "wallcore": {
      const parts = all.reduce((n, l) => n + l.qty, 0);
      return parts ? `${plural(parts, "part")}${quoted}` : "No new walls";
    }
    case "cladding": {
      const parts = all
        .filter((l) => !l.name.includes("middle core"))
        .reduce((n, l) => n + l.qty, 0);
      return parts
        ? `${plural(parts, "panel")} behind finishes on existing walls${quoted}`
        : "None";
    }
    case "skins": {
      const sqm = all.reduce((n, l) => n + l.qty, 0);
      return sqm ? `${sqm.toFixed(1)} sqm${quoted}` : "No finishes yet";
    }
    case "power": {
      const tracks = all.find((l) => l.name.startsWith("Power track"))?.qty;
      const sockets = all
        .filter((l) => l.name.startsWith("Socket"))
        .reduce((n, l) => n + l.qty, 0);
      return sockets
        ? `${plural(sockets, "socket")} · ${plural(tracks ?? 0, "600mm track")}${quoted}`
        : "None yet";
    }
    case "accessories":
      return all.length ? `${plural(all.length, "item")}${quoted}` : "None";
  }
}

/** Names of the parts left out of the total, as a phrase: "glazed panels, a T-joint and Acoustic Fabric 02". */
export function quotedNames(quote: Quote) {
  const names = [
    ...new Set(
      quote.quoted.map((l) =>
        l.name === "Glazed panel" ? "glazed panels" : l.name,
      ),
    ),
  ];
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
