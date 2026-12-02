// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/buy/pricing.test.ts
import assert from "node:assert/strict";
import type { Surface } from "@/lib/schema";
import { PRICE_LIST } from "./priceList";
import { CheckoutInput } from "./schema";
import {
  finishAreas,
  formatSgd,
  middleCoreFor,
  priceDesign,
  type PriceInput,
} from "./pricing";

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

// Nothing to build costs nothing and needs no quote.
let q = priceDesign(empty, PRICE_LIST);
assert.equal(q.totalCents, 0);
assert.equal(q.quoted.length, 0);

// Core panels at the list prices: 2 × 900 + 1 × 600 + 1 × 150 + 1 starter.
q = priceDesign(
  { ...empty, panels: { 900: 2, 600: 1, 150: 1 }, starters: 1 },
  PRICE_LIST,
);
assert.equal(q.totalCents, (2 * 780 + 580 + 380 + 140) * 100);

// Middle core: none up to 2.4 m, 300 mm up to 2.7 m, 600 mm up to 3.0 m, then quoted.
assert.equal(middleCoreFor(2.4), 0);
assert.equal(middleCoreFor(2.6), 300);
assert.equal(middleCoreFor(2.7), 300);
assert.equal(middleCoreFor(2.75), 600);
assert.equal(middleCoreFor(3.0), 600);
assert.equal(middleCoreFor(3.2), null);

// The price list's own example: a 900 × 2400 core plus a 900 × 600 middle core.
q = priceDesign({ ...empty, panels: { 900: 1 }, heightM: 3.0 }, PRICE_LIST);
assert.equal(q.totalCents, (780 + 135) * 100);

// A 2.6 m ceiling adds 300 mm middle cores; starters have none, so they're quoted.
q = priceDesign(
  { ...empty, panels: { 600: 2 }, starters: 1, heightM: 2.6 },
  PRICE_LIST,
);
assert.equal(q.totalCents, (2 * 580 + 140 + 2 * 85) * 100);
assert.deepEqual(
  q.quoted.map((l) => l.name),
  ["Starter middle core (300mm high)"],
);

// Too tall to price: one quoted line for all panels.
q = priceDesign({ ...empty, panels: { 900: 3 }, heightM: 3.3 }, PRICE_LIST);
assert.equal(q.totalCents, 3 * 780 * 100);
assert.equal(q.quoted[0].qty, 3);

// Power: tracks and outlets are each priced; the track count comes in.
q = priceDesign(
  { ...empty, tracks: 2, outlets: { threePin: 3, usb: 1 } },
  PRICE_LIST,
);
assert.equal(q.totalCents, (2 * 180 + 3 * 40 + 60) * 100);

// Accessories: doors and every kind of joint are priced (each joint as the
// 95 SGD adaptor for now); glazed panels are quoted and left out of the total.
q = priceDesign(
  {
    ...empty,
    doors: 1,
    glass: 2,
    adaptors: 3,
    tJoints: 1,
    crosses: 1,
    caps: 2,
  },
  PRICE_LIST,
);
assert.equal(q.totalCents, (980 + (3 + 1 + 1 + 2) * 95) * 100);
assert.deepEqual(
  q.quoted.map((l) => l.name),
  ["Glazed panel"],
);

// Skins by the sqm, from the catalogue: HUE is SGD 45, Classic is on request.
q = priceDesign(
  {
    ...empty,
    finishes: [
      { material: "HUE-1-1", areaSqm: 10.5 },
      { material: "OAK-06", areaSqm: 2 },
    ],
  },
  PRICE_LIST,
  (id) => `name:${id}`,
);
const skins = q.groups.find((g) => g.id === "skins")!;
assert.equal(skins.totalCents, Math.round(10.5 * 45 * 100));
assert.equal(skins.lines[0].name, "name:HUE-1-1");
assert.equal(PRICE_LIST.skinPerSqm["OAK-06"], null);
assert.equal(skins.quoted.length, 1);

// Finish area adds up per material and rounds up to 0.1 sqm.
const surface = (
  finishes: { material: string; from: number; to: number; top: number }[],
): Surface =>
  ({
    finishes: finishes.map((f) => ({ ...f, bottom: 0 })),
  }) as unknown as Surface;
assert.deepEqual(
  finishAreas([
    surface([{ material: "A", from: 0, to: 1, top: 2.4 }]),
    surface([
      { material: "A", from: 0, to: 0.5, top: 2.4 },
      { material: "B", from: 0, to: 1.01, top: 1 },
    ]),
  ]),
  [
    { material: "A", areaSqm: 3.6 },
    { material: "B", areaSqm: 1.1 },
  ],
);

assert.equal(formatSgd(1304400), "SGD 13,044.00");
assert.equal(formatSgd(5), "SGD 0.05");

// Cladding behind finishes on the plan's own walls: a third of the ö.Wall
// it stands in for, core and middle core, in its own group.
q = priceDesign({ ...empty, cladding: { 900: 3, 300: 1 } }, PRICE_LIST);
const clad = q.groups.find((g) => g.id === "cladding")!;
assert.ok(clad, "a cladding group");
assert.equal(
  clad.totalCents,
  Math.round(3 * (780 / 3) * 100) + Math.round((580 / 3) * 100),
);
q = priceDesign({ ...empty, cladding: { 900: 3 }, heightM: 2.6 }, PRICE_LIST);
assert.equal(
  q.groups.find((g) => g.id === "cladding")!.totalCents,
  Math.round(3 * (780 / 3) * 100) + Math.round(3 * (110 / 3) * 100),
);
// No cladding, no group.
assert.equal(
  priceDesign(empty, PRICE_LIST).groups.some((g) => g.id === "cladding"),
  false,
);

// Checkout details: Singapore phone and postal code, both agreements required.
const ok = {
  name: "Tan Mei Ling",
  email: "mei@example.com",
  phone: "9123 4567",
  postal: "560123",
  street: "Blk 123 Ang Mo Kio Ave 3",
  unit: "#05-123",
  pdpa: true,
  terms: true,
};
assert.equal(CheckoutInput.parse(ok).phone, "91234567");
assert.equal(CheckoutInput.parse(ok).marketing, false);
for (const bad of [
  { phone: "1234 5678" },
  { phone: "9123456" },
  { postal: "56012" },
  { email: "nope" },
  { pdpa: false },
  { terms: false },
]) {
  assert.equal(CheckoutInput.safeParse({ ...ok, ...bad }).success, false);
}

console.log("pricing ok");
