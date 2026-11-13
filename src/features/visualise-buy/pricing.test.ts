// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/visualise-buy/pricing.test.ts
import assert from "node:assert/strict";
import type { Surface } from "@/lib/schema";
import { CheckoutInput } from "./schema";
import { PRICE_LIST } from "./priceList";
import {
  finishAreas,
  formatSgd,
  priceDesign,
  type PriceInput,
  type PriceList,
} from "./pricing";

const prices: PriceList = {
  panelMm: { 900: 780, 600: 580 },
  adaptor: 95,
  tJoint: null,
  door: 980,
  powerTrack: 180,
  threePinSocket: 40,
  usbSocket: 60,
  skinPerSqm: { "HUE-1-1": 45, "OAK-01": null },
};
const empty: PriceInput = {
  panels: {},
  doors: 0,
  glass: 0,
  adaptors: 0,
  tJoints: 0,
  crosses: 0,
  finishes: [],
  outlets: { threePin: 0, usb: 0 },
};

// An empty design costs nothing and needs nothing quoted.
assert.deepEqual(
  {
    t: priceDesign(empty, prices).totalCents,
    q: priceDesign(empty, prices).quotedCount,
  },
  { t: 0, q: 0 },
);

// Panels are listed widest first and priced per piece.
const walls = priceDesign(
  { ...empty, panels: { 600: 2, 900: 8 }, adaptors: 3 },
  prices,
);
const core = walls.groups[0];
assert.deepEqual(
  core.lines.map((l) => [l.name, l.subtotalCents]),
  [
    ["900mm core panel", 624000],
    ["600mm core panel", 116000],
    ["90° adaptor, corners", 28500],
  ],
);
assert.equal(core.totalCents, 768500);

// Skins are priced per sqm; a finish with no rate is quoted, not free.
const skins = priceDesign(
  {
    ...empty,
    finishes: [
      { material: "HUE-1-1", areaSqm: 63.2 },
      { material: "OAK-01", areaSqm: 10 },
    ],
  },
  prices,
);
assert.equal(skins.groups[1].totalCents, 284400);
assert.deepEqual(
  skins.groups[1].quoted.map((l) => l.name),
  ["OAK-01"],
);
assert.equal(skins.quotedCount, 1);

// Glass, 4-way joints and unpriced T-joints are quoted and left out of the total.
const quoted = priceDesign(
  { ...empty, glass: 2, crosses: 1, tJoints: 1 },
  prices,
);
assert.equal(quoted.totalCents, 0);
assert.equal(quoted.quotedCount, 3);

// One power track covers any number of sockets.
const power = priceDesign(
  { ...empty, outlets: { threePin: 2, usb: 1 } },
  prices,
).groups[2];
assert.equal(power.totalCents, 18000 + 8000 + 6000);
assert.equal(
  priceDesign({ ...empty, outlets: { threePin: 0, usb: 0 } }, prices).groups[2]
    .lines.length,
  0,
);

// Whole cents: 0.1 + 0.2 style float errors can't creep in.
assert.equal(
  priceDesign(
    { ...empty, finishes: [{ material: "HUE-1-1", areaSqm: 0.07 }] },
    prices,
  ).totalCents,
  315,
);

assert.equal(formatSgd(1304400), "SGD 13,044.00");
assert.equal(formatSgd(5), "SGD 0.05");

// Finish areas add up per material across surfaces.
const face = (id: string, material: string, w: number, h: number): Surface => ({
  id,
  runs: "east-west",
  at: 0,
  from: 0,
  to: 10,
  facing: "south",
  finishedAgainst: { lengthM: 10, heightM: 3, openings: [] },
  needsRedo: false,
  finishes: [
    {
      id: `${id}-f`,
      material,
      thicknessMm: 5,
      from: 0,
      to: w,
      bottom: 0,
      top: h,
    },
  ],
});
assert.deepEqual(
  finishAreas([
    face("a", "HUE-1-1", 4, 2.5),
    face("b", "HUE-1-1", 2, 2.5),
    face("c", "REAL-01", 1, 1),
  ]),
  [
    { material: "HUE-1-1", areaSqm: 15 },
    { material: "REAL-01", areaSqm: 1 },
  ],
);

// The real price list prices every catalogue finish: from its series, or null.
for (const [id, rate] of Object.entries(PRICE_LIST.skinPerSqm)) {
  assert.ok(rate === null || rate > 0, `${id} has a bad rate`);
}
assert.equal(PRICE_LIST.skinPerSqm["HUE-1-1"], 45);

// Checkout: the rules the prototype had.
const ok = {
  name: "Reina Tay",
  email: "a@b.co",
  phone: "9123 4567",
  postal: "238858",
  street: "1 Orchard Road",
  unit: "#01-01",
  pdpa: true,
  terms: true,
};
assert.equal(CheckoutInput.parse(ok).phone, "91234567");
for (const bad of [
  { phone: "12345678" },
  { postal: "12345" },
  { email: "nope" },
  { pdpa: false },
  { terms: false },
]) {
  assert.ok(
    !CheckoutInput.safeParse({ ...ok, ...bad }).success,
    JSON.stringify(bad),
  );
}
console.log("visualise-buy: ok");
