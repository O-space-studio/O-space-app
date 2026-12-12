// Run from the repo root:
// npm test -- airflow
import assert from "node:assert/strict";
import type { Appliance } from "@/lib/schema";
import {
  AIRCON_C,
  OUTDOOR_C,
  baseDoc,
  openness,
  type AirField,
  type Wind,
} from "./airflow";
import { AirSim, STILL_MS, WIND_MS, combineWinds } from "./fluid";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A 4 × 4 m plan room at 1 unit = 1 mm, split into nodes so a partition can
 * run e–f across the middle. Windows sit mid-way along the north (w0) and
 * south (w3) walls.
 */
function room(
  windows: boolean,
  partition?: { door: boolean },
  gapInSouthWall = 0, // width in mm
): Doc {
  const imported = "imported" as const;
  const walls: [string, string][] = [
    ["a", "b"],
    ["b", "f"],
    ["f", "c"],
    ["c", "d"],
    ["d", "e"],
    ["e", "a"],
  ];
  // A stretch of the south wall left out, in place of its window.
  if (gapInSouthWall) walls.splice(3, 1, ["c", "g"], ["h", "d"]);
  const openings: Omit<EditorOpening, "id">[] = windows
    ? [
        {
          wallId: "w0",
          type: "window",
          offset: 1500,
          width: 1000,
          origin: imported,
        },
        ...(gapInSouthWall
          ? []
          : [
              {
                wallId: "w3",
                type: "window" as const,
                offset: 1500,
                width: 1000,
                origin: imported,
              },
            ]),
      ]
    : [];
  if (partition?.door) {
    openings.push({
      wallId: "w9",
      type: "door",
      offset: 300,
      width: 900,
      origin: "user",
    });
  }
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [4000, 0],
      c: [4000, 4000],
      d: [0, 4000],
      e: [0, 2000],
      f: [4000, 2000],
      g: [2000 + gapInSouthWall / 2, 4000],
      h: [2000 - gapInSouthWall / 2, 4000],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: [
      ...walls.map(([from, to], i) => ({
        id: `w${i}`,
        from,
        to,
        thickness: 100,
        origin: imported,
      })),
      ...(partition
        ? [
            {
              id: "w9",
              from: "e",
              to: "f",
              thickness: 100,
              origin: "user" as const,
            },
          ]
        : []),
    ],
    openings: openings.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

/** Run the air in `doc` until it settles. */
const settle = (doc: Doc, wind: Wind = "N") => new AirSim(doc, wind).settle();

const open = settle(room(true));
assert.ok(open.ach > 1, `air comes through two opposite windows: ${open.ach}`);
assert.ok(open.breezeMs > 0.2, `a breeze indoors: ${open.breezeMs} m/s`);
assert.ok(open.stillShare < 0.7, `much of the room moves (${open.stillShare})`);

// Wind along the window walls drives much less through than wind straight at them.
const along = settle(room(true), "E");
assert.ok(along.ach < open.ach / 2);

// Over both winds: each cell's speed and the numbers are the mean, and the
// still share is counted from the mean speed.
const both = combineWinds([open, along]);
assert.ok(Math.abs(both.ach - (open.ach + along.ach) / 2) < 1e-6);
const mid = open.speed.findIndex((_, k) => open.inside[k] === 1);
assert.ok(
  Math.abs(both.speed[mid] - (open.speed[mid] + along.speed[mid]) / 2) < 1e-6,
);
assert.equal(both.vx, open.vx, "the first wind's arrows");
const indoorCells = both.inside.reduce((a, b) => a + b, 0);
const stillCells = both.speed.filter(
  (s, k) => both.inside[k] && s < STILL_MS,
).length;
assert.ok(Math.abs(both.stillShare - stillCells / indoorCells) < 1e-9);

// No openings: no fresh air.
const shut = settle(room(false));
assert.ok(shut.ach < 0.05 * open.ach, `shut: ${shut.ach}`);

// A solid user wall across the middle stops it; a door in it lets some through.
const blocked = settle(room(true, { door: false }));
assert.ok(blocked.ach < 0.2 * open.ach, `blocked: ${blocked.ach}`);
const withDoor = settle(room(true, { door: true }));
assert.ok(
  withDoor.ach > blocked.ach && withDoor.ach < open.ach,
  `door: ${withDoor.ach}`,
);
assert.equal(baseDoc(room(true, { door: true })).openings.length, 2);

// A missing stretch of wall works like an opening, however wide: the whole
// room still counts as indoors.
const indoor = (f: { inside: Uint8Array }) =>
  f.inside.reduce((a, b) => a + b, 0);
const gap = settle(room(true, undefined, 1000));
assert.ok(gap.ach > open.ach * 0.5, `gap: ${gap.ach} vs ${open.ach}`);
for (const width of [1000, 2500, 3600]) {
  const wide = settle(room(true, undefined, width));
  const cells = `${indoor(wide)} vs ${indoor(open)} cells indoors`;
  assert.ok(indoor(wide) > 0.95 * indoor(open), `${width} mm gap: ${cells}`);
}

// Windows open part way let part of the air through.
const opened = (d: Doc, open: number): Doc => ({
  ...d,
  openings: d.openings.map((o) => ({ ...o, open })),
});
const achs = [0, 0.5, 1].map((v) => settle(opened(room(true), v)).ach);
assert.ok(achs[0] < 0.05 * achs[2], `shut windows: ${achs}`);
assert.ok(achs[0] < achs[1] && achs[1] < achs[2], `partly open: ${achs}`);

const withAppliance = (d: Doc, a: Omit<Appliance, "id">): Doc => ({
  ...d,
  appliances: [
    ...(d.appliances ?? []),
    { ...a, id: `a${d.appliances?.length ?? 0}` },
  ],
});
// On the north wall's inside face (y = 50), blowing south into the room.
const aircon = { type: "aircon", x: 700, y: 50, facing: "south" } as const;

// An aircon shuts its room's openings by default; set ones stay as set. The
// partition splits the room: the aircon's half closes its window and the
// door, the other half keeps its window open.
const split = withAppliance(room(true, { door: true }), aircon);
assert.deepEqual(Object.fromEntries(openness(split)), { o0: 0, o1: 1, o2: 0 });
const forced = {
  ...split,
  openings: split.openings.map((o) => (o.id === "o0" ? { ...o, open: 1 } : o)),
};
assert.equal(openness(forced).get("o0"), 1);
assert.deepEqual(Object.fromEntries(openness(room(true))), { o0: 1, o1: 1 });

/** A field at a 3D floor point; the test room is centred on the origin. */
const sample = (f: AirField, values: Float32Array, x: number, z: number) =>
  values[
    Math.floor((z - f.z0) / f.cell) * f.nx + Math.floor((x - f.x0) / f.cell)
  ];

// The aircon cools the room toward its set point, warmest far from it.
const cooled = settle(withAppliance(room(true), aircon));
const temp = cooled.temp!;
assert.ok(
  Math.abs(sample(cooled, temp, -1.3, -1.65) - AIRCON_C) < 0.01,
  "outlet at set point",
);
for (let k = 0; k < temp.length; k++) {
  if (!cooled.inside[k]) continue;
  assert.ok(
    temp[k] >= AIRCON_C - 1e-3 && temp[k] <= OUTDOOR_C + 1e-3,
    `cell ${k}: ${temp[k]}`,
  );
}
assert.ok(cooled.meanTempC! < 27, `mean ${cooled.meanTempC}`);
assert.ok(
  sample(cooled, temp, 1.7, 1.7) > sample(cooled, temp, -1.3, -1.3),
  "far corner warmer",
);
// It keeps cooling after the air settles, on a clock, until the temperature settles.
assert.ok(cooled.tempSettled, "temperature settled");
assert.ok(
  cooled.elapsedMin! > 1 && cooled.elapsedMin! <= 60,
  `${cooled.elapsedMin} min`,
);
// Two rooms, the aircon in the north one: its door shuts, so only it cools.
const twoRooms = settle(withAppliance(room(true, { door: true }), aircon));
const north = sample(twoRooms, twoRooms.temp!, 0, -1);
const south = sample(twoRooms, twoRooms.temp!, 0, 1);
assert.ok(north < 27.5, `aircon room ${north}`);
assert.ok(south > 30, `other room ${south}`);
// Opening its windows lets warm air in.
const draughty = settle(opened(withAppliance(room(true), aircon), 1));
assert.ok(
  draughty.meanTempC! > cooled.meanTempC!,
  `${draughty.meanTempC} vs ${cooled.meanTempC}`,
);
// A fan in the aircon's room stirs the cool round it: the room ends up more
// even, and a standing fan no warmer. (Walls once warmed air moved past them,
// and a ceiling fan's downdraft stayed at 32 °C, so fans heated the room.)
const spreadOf = (f: AirField) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < f.temp!.length; k++) {
    if (!f.inside[k]) continue;
    lo = Math.min(lo, f.temp![k]);
    hi = Math.max(hi, f.temp![k]);
  }
  return hi - lo;
};
const closedAircon = withAppliance(room(false), aircon);
const unstirred = settle(closedAircon);
const floorStirred = settle(
  withAppliance(closedAircon, {
    type: "floor-fan",
    x: 2000,
    y: 2500,
    facing: "south",
    turnDeg: 180,
  }),
);
const ceilingStirred = settle(
  withAppliance(closedAircon, {
    type: "ceiling-fan",
    x: 2000,
    y: 2500,
    facing: "south",
  }),
);
assert.ok(
  floorStirred.meanTempC! <= unstirred.meanTempC! + 0.05,
  `standing fan: ${floorStirred.meanTempC} vs ${unstirred.meanTempC}`,
);
assert.ok(
  ceilingStirred.meanTempC! < unstirred.meanTempC! + 0.5,
  `ceiling fan: ${ceilingStirred.meanTempC} vs ${unstirred.meanTempC}`,
);
for (const [name, f] of [
  ["standing fan", floorStirred],
  ["ceiling fan", ceilingStirred],
] as const) {
  assert.ok(
    spreadOf(f) < spreadOf(unstirred),
    `${name} evens it out: ${spreadOf(f)} vs ${spreadOf(unstirred)}`,
  );
}
assert.equal(open.temp, null, "no aircon, no temperature");
assert.equal(open.elapsedMin, null, "no aircon, no clock");

// An aircon that's off does nothing: no temperature, and its room stays open.
const offAircon = withAppliance(room(true), { ...aircon, on: false });
assert.equal(settle(offAircon).temp, null);
assert.deepEqual(Object.fromEntries(openness(offAircon)), { o0: 1, o1: 1 });

// A standing fan blows the way it's turned, as hard as it's set.
const fan = (turnDeg: number, speed?: number) =>
  settle(
    withAppliance(room(false), {
      type: "floor-fan",
      x: 2000,
      y: 2000,
      facing: "north",
      turnDeg,
      speed,
    }),
  );
const east = fan(90);
assert.ok(
  sample(east, east.vx, 0.5, 0) > 0.5,
  `east: ${sample(east, east.vx, 0.5, 0)}`,
);
const west = fan(270);
assert.ok(sample(west, west.vx, -0.5, 0) < -0.5);
assert.ok(fan(90, 0).breezeMs < 0.01, "speed 0 is still");
const half = fan(90, 0.5);
assert.ok(sample(half, half.speed, 0.5, 0) < sample(east, east.speed, 0.5, 0));

// A ceiling fan pushes air out all round.
const ceiling = settle(
  withAppliance(room(false), {
    type: "ceiling-fan",
    x: 2000,
    y: 2000,
    facing: "north",
  }),
);
assert.ok(sample(ceiling, ceiling.vz, 0, 0.5) > 0.2);
assert.ok(sample(ceiling, ceiling.vx, -0.5, 0) < -0.2);

// Air goes through the door, not the wall. A fan in the north half blows
// south at the partition's door (x 300–1200 mm). Just past the wall away from
// the door, nothing crosses it; through the door, air comes south.
const doorway = settle(
  withAppliance(room(false, { door: true }), {
    type: "floor-fan",
    x: 750,
    y: 1200,
    facing: "north",
    turnDeg: 180,
  }),
);
const inDoor = sample(doorway, doorway.vz, -1.25, 0);
const pastWall = Math.abs(sample(doorway, doorway.vz, 1.0, 0.12));
assert.ok(inDoor > 0.3, `through the door: ${inDoor}`);
assert.ok(pastWall < 0.25 * inDoor, `through the wall: ${pastWall}`);

// Units: well away from the building, the wind blows at WIND_MS.
const far = Math.hypot(
  sample(shut, shut.vx, -2.9, -2.9),
  sample(shut, shut.vz, -2.9, -2.9),
);
assert.ok(Math.abs(far - WIND_MS) < 0.6, `outside: ${far} m/s`);

// One step on a big plan stays cheap.
const big = new AirSim(withAppliance(room(true), aircon), "N");
const t0 = performance.now();
for (let s = 0; s < 50; s++) big.step();
const perStep = (performance.now() - t0) / 50;

console.log("airflow ok", {
  ach: open.ach.toFixed(1),
  door: withDoor.ach.toFixed(1),
  mean: cooled.meanTempC!.toFixed(1),
  coolMin: cooled.elapsedMin!.toFixed(1),
  split: `${north.toFixed(1)} | ${south.toFixed(1)}`,
  draughty: draughty.meanTempC!.toFixed(1),
  msPerStep: perStep.toFixed(2),
});
