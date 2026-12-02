/**
 * Shares the whole-home quote between rooms. Each line's cents are divided in
 * proportion to how much of it each room has, so the rooms and "Others"
 * always add up to the total exactly.
 */
import type { GroupId, PriceLine, Quote } from "@/lib/pricing/pricing";

export interface RoomQuote {
  name: string;
  /** Priced from the room's share of the design. */
  quote: Quote;
  /** Priced from the part split with another room. */
  shared: Quote;
  unpriced: string[];
}

export interface BillLine {
  name: string;
  qty: number;
  unit: PriceLine["unit"];
  /** Null when there's no price. */
  cents: number | null;
  /** Part of it is split with another room. */
  shared: boolean;
  /** The price list only gives a starting price. */
  from: boolean;
  /** Its group in the price list, or null for what the list doesn't have. */
  group: GroupId | null;
}

export interface RoomBill {
  name: string;
  totalCents: number;
  lines: BillLine[];
  /** Not a room: what no room could be found for. */
  others: boolean;
}

const allLines = (quote: Quote) =>
  quote.groups.flatMap((g) =>
    [...g.lines, ...g.quoted].map((line) => ({
      key: `${g.id}:${line.name}`,
      group: g.id,
      line,
    })),
  );

/** `cents` divided in proportion to `weights`, to the cent, nothing lost. */
function apportion(cents: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (cents * w) / sum);
  const out = exact.map(Math.floor);
  const spare = cents - out.reduce((a, b) => a + b, 0);
  exact
    .map((x, i) => ({ i, rest: x - out[i] }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, spare)
    .forEach(({ i }) => out[i]++);
  return out;
}

export function splitBill(
  home: Quote,
  rooms: RoomQuote[],
  /** Priced from the finishes no room could be found for. */
  others: Quote,
): RoomBill[] {
  const of = rooms.map(
    (r) => new Map(allLines(r.quote).map((x) => [x.key, x.line.qty])),
  );
  const shared = rooms.map(
    (r) => new Set(allLines(r.shared).map((x) => x.key)),
  );
  const unplaced = new Map(allLines(others).map((x) => [x.key, x.line.qty]));
  const bills: RoomBill[] = [...rooms.map((r) => r.name), "Others"].map(
    (name, i) => ({
      name,
      totalCents: 0,
      lines: [],
      others: i === rooms.length,
    }),
  );
  for (const { key, group, line } of allLines(home)) {
    const qtys = of.map((m) => m.get(key) ?? 0);
    const sum = qtys.reduce((a, b) => a + b, 0);
    // Finish areas are rounded up for the whole home. Only what really has no
    // room goes to "Others", so the rounding is shared in proportion.
    let rest = line.unit === "sqm" ? (unplaced.get(key) ?? 0) : line.qty - sum;
    if (rest < 1e-9) rest = 0;
    if (sum + rest <= 0) rest = line.qty;
    const weights = [...qtys, rest];
    const cents =
      line.subtotalCents === null
        ? null
        : apportion(line.subtotalCents, weights);
    const scale = line.unit === "sqm" ? line.qty / (sum + rest) : 1;
    weights.forEach((qty, i) => {
      if (qty <= 0) return;
      bills[i].totalCents += cents?.[i] ?? 0;
      bills[i].lines.push({
        name: line.name,
        qty: qty * scale,
        unit: line.unit,
        cents: cents ? cents[i] : null,
        shared: shared[i]?.has(key) ?? false,
        from: group === "skins" && cents !== null,
        group,
      });
    });
  }
  rooms.forEach((r, i) =>
    r.unpriced.forEach((name) => {
      const same = bills[i].lines.find((l) => l.name === name);
      if (same) same.qty++;
      else {
        bills[i].lines.push({
          name,
          qty: 1,
          unit: "each",
          cents: null,
          shared: false,
          from: false,
          group: null,
        });
      }
    }),
  );
  // "Others" only shows when something is in it.
  return bills.filter((b, i) => i < rooms.length || b.lines.length > 0);
}
