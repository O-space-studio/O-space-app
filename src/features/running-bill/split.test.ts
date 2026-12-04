// Run from the repo root: npm test -- split
import assert from "node:assert/strict";
import { PRICE_LIST } from "@/lib/pricing/priceList";
import { priceDesign, type PriceInput } from "@/lib/pricing/pricing";
import { splitBill } from "./split";

const empty: PriceInput = {
  panels: {},
  starters: 0,
  heightM: 2.4,
  doors: 0,
  glass: 0,
  adaptors: 0,
  tJoints: 0,
  crosses: 0,
  caps: 0,
  finishes: [],
  tracks: 0,
  outlets: { threePin: 0, usb: 0 },
};
const quote = (part: Partial<PriceInput>) =>
  priceDesign({ ...empty, ...part }, PRICE_LIST);
const room = (name: string, part: Partial<PriceInput>) => ({
  name,
  quote: quote(part),
  shared: quote({}),
  unpriced: [] as string[],
});

// A door shared by two rooms, one panel in a third place, glass with no price.
const home = quote({ doors: 1, panels: { 900: 1 }, glass: 1 });
const bills = splitBill(
  home,
  [
    {
      ...room("Living", { doors: 0.5, glass: 1 }),
      shared: quote({ doors: 0.5 }),
    },
    { ...room("Bedroom", { doors: 0.5 }), unpriced: ["Sofa", "Sofa"] },
  ],
  quote({}),
);
assert.deepEqual(
  bills.map((b) => [b.name, b.totalCents]),
  [
    ["Living", 49000],
    ["Bedroom", 49000],
    ["Others", 78000],
  ],
);
assert.equal(
  bills.reduce((n, b) => n + b.totalCents, 0),
  home.totalCents,
);
const living = bills[0].lines;
assert.equal(living.find((l) => l.name === "Door")!.shared, true);
assert.equal(living.find((l) => l.name === "Glazed panel")!.cents, null);
assert.equal(bills[1].lines.find((l) => l.name === "Sofa")!.qty, 2);

// Cents that don't divide evenly still add up, and the rounded-up sliver of
// finish area goes to the rooms rather than "Others".
const painted = quote({ finishes: [{ material: "HUE-1-1", areaSqm: 1.1 }] });
const area = (areaSqm: number) => ({
  finishes: [{ material: "HUE-1-1", areaSqm }],
});
const third = area(0.35);
const rooms = [room("A", third), room("B", third), room("C", third)];
const three = splitBill(painted, rooms, quote({}));
assert.equal(three.length, 3);
assert.equal(
  three.reduce((n, b) => n + b.totalCents, 0),
  painted.totalCents,
);

// With some finish that has no room, "Others" gets its own share only.
const some = splitBill(painted, [room("A", area(0.8))], quote(area(0.25)));
assert.equal(
  some[1].totalCents,
  Math.round((painted.totalCents * 0.25) / 1.05),
);

console.log("split ok");
