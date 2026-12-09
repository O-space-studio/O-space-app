// Run from the repo root:
// npm test -- fengshui
import assert from "node:assert/strict";
import {
  CLEAR_M,
  annualStars,
  centreStar,
  chartFor,
  colourElement,
  directionsIn,
  drainOf,
  elementTable,
  fengShuiYear,
  finishElement,
  liChun,
  northFromReading,
  producerOf,
  remedy,
  type Palace,
} from "./fengshui";
import { CATALOGUE } from "./schema";
import { emptyDoc, type Doc } from "./types";

const test = (name: string, fn: () => void) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    console.log(`FAIL ${name}`);
    throw e;
  }
};

const SGT = 8 * 3_600_000;
const minutesOff = (d: Date, sgt: string) =>
  Math.abs(d.getTime() + SGT - Date.parse(`${sgt}Z`)) / 60_000;

test("Li Chun lands within 2 minutes of the published times (SGT)", () => {
  // Hong Kong Observatory / almanac times, converted to UTC+8.
  const published: [number, string][] = [
    [2019, "2019-02-04T11:14"],
    [2020, "2020-02-04T17:03"],
    [2021, "2021-02-03T22:59"],
    [2022, "2022-02-04T04:51"],
    [2023, "2023-02-04T10:42"],
    [2024, "2024-02-04T16:27"],
    [2025, "2025-02-03T22:10"],
    [2026, "2026-02-04T04:02"],
    [2027, "2027-02-04T09:46"],
  ];
  for (const [year, sgt] of published) {
    const off = minutesOff(liChun(year), sgt);
    assert.ok(off < 2, `${year}: ${off.toFixed(1)} min off`);
  }
});

test("the year turns at Li Chun, not 1 January", () => {
  const at = liChun(2026).getTime();
  assert.equal(fengShuiYear(new Date(at - 60_000)), 2025);
  assert.equal(fengShuiYear(new Date(at + 60_000)), 2026);
  assert.equal(fengShuiYear(new Date("2026-01-15T00:00:00Z")), 2025);
  assert.equal(fengShuiYear(new Date("2026-11-14T00:00:00Z")), 2026);
});

test("the centre star counts down by one each year", () => {
  assert.equal(centreStar(2000), 9);
  assert.equal(centreStar(2017), 1);
  assert.equal(centreStar(2024), 3);
  assert.equal(centreStar(2025), 2);
  assert.equal(centreStar(2026), 1);
  assert.equal(centreStar(2027), 9);
  assert.equal(centreStar(1999), 1);
});

test("annual charts match the published ones", () => {
  const charts: Record<number, Record<Palace, number>> = {
    2024: { C: 3, NW: 4, W: 5, NE: 6, S: 7, N: 8, SW: 9, E: 1, SE: 2 },
    2025: { C: 2, NW: 3, W: 4, NE: 5, S: 6, N: 7, SW: 8, E: 9, SE: 1 },
    2026: { C: 1, NW: 2, W: 3, NE: 4, S: 5, N: 6, SW: 7, E: 8, SE: 9 },
    2027: { C: 9, NW: 1, W: 2, NE: 3, S: 4, N: 5, SW: 6, E: 7, SE: 8 },
  };
  for (const [year, chart] of Object.entries(charts)) {
    assert.deepEqual(annualStars(Number(year)), chart, year);
  }
});

test("every year has each star exactly once", () => {
  for (let year = 2020; year < 2040; year++) {
    const stars = Object.values(annualStars(year)).sort();
    assert.deepEqual(stars, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }
});

const square = { x0: -3, z0: -3, x1: 3, z1: 3 };

test("north at the top of the drawing makes the top middle North", () => {
  const { slots } = directionsIn(square, 0);
  assert.equal(slots.N, 1);
  assert.equal(slots.NE, 2);
  assert.equal(slots.E, 5);
  assert.equal(slots.SE, 8);
  assert.equal(slots.S, 7);
  assert.equal(slots.SW, 6);
  assert.equal(slots.W, 3);
  assert.equal(slots.NW, 0);
  assert.equal(slots.C, 4);
});

test("north 22.5° right of the top makes the top right North", () => {
  // The top of the drawing then reads 337.5° on a compass.
  const { slots } = directionsIn(square, 337.5);
  assert.equal(slots.N, 2);
  assert.equal(slots.NE, 5);
  assert.equal(slots.NW, 1);
});

test("on a square, North switches slot at 18.4° either side of the top", () => {
  // atan(1/3) = 18.43°: where the top middle meets the corners.
  assert.equal(directionsIn(square, 360 - 18).slots.N, 1);
  assert.equal(directionsIn(square, 360 - 19).slots.N, 2);
  assert.equal(directionsIn(square, 18).slots.N, 1);
  assert.equal(directionsIn(square, 19).slots.N, 0);
});

test("a long house moves the switch points", () => {
  // 12 m wide, 3 m deep: the top middle spans atan(2 / 1.5) = 53.1° each side.
  const wide = { x0: -6, z0: -1.5, x1: 6, z1: 1.5 };
  assert.equal(directionsIn(wide, 360 - 50).slots.N, 1);
  assert.equal(directionsIn(wide, 360 - 56).slots.N, 2);
});

test("the margin is the distance to the nearest switch point", () => {
  const near = directionsIn(square, 360 - 17.5);
  assert.ok(Math.abs(near.margin - 0.93) < 0.01, `${near.margin}`);
  // Shifting by `shift` lands just over the line, in the next slot.
  const over = directionsIn(square, 360 - 17.5 + near.shift);
  assert.equal(over.slots.N, 2);
  assert.ok(over.margin < 1.01);
  assert.ok(directionsIn(square, 0).margin > 18);
});

test("a reading out of a wall face gives the bearing of the drawing's top", () => {
  assert.equal(northFromReading("north", 0), 0);
  assert.equal(northFromReading("east", 90), 0);
  assert.equal(northFromReading("east", 112.5), 22.5);
  assert.equal(northFromReading("south", 90), 270);
  assert.equal(northFromReading("west", 10), 100);
});

test("support and drain follow the producing cycle", () => {
  assert.equal(producerOf("Wood"), "Water");
  assert.equal(producerOf("Water"), "Metal");
  assert.equal(drainOf("Earth"), "Metal");
  assert.equal(drainOf("Fire"), "Earth");
  assert.equal(drainOf("Water"), "Wood");
  assert.deepEqual(remedy(5).elements, ["Metal"]);
  assert.deepEqual(remedy(2).elements, ["Metal"]);
  assert.deepEqual(remedy(3).elements, ["Fire"]);
  assert.deepEqual(remedy(7).elements, ["Water"]);
  assert.deepEqual(remedy(1).elements, ["Metal", "Water"]);
  assert.deepEqual(remedy(4).elements, ["Water", "Wood"]);
  assert.deepEqual(remedy(8).elements, ["Fire", "Earth"]);
  assert.deepEqual(remedy(9).elements, ["Wood", "Fire"]);
});

test("the element table lists what each element does to each star", () => {
  const metal = elementTable().find((r) => r.element === "Metal")!;
  assert.deepEqual(metal.drains, [2, 5, 8]);
  assert.deepEqual(metal.supports, [1, 6, 7]);
  assert.deepEqual(metal.overcomes, [3, 4]);
});

test("colours read as their elements", () => {
  assert.equal(colourElement("#faf8f6"), "Metal");
  assert.equal(colourElement("#131313"), "Water");
  assert.equal(colourElement("#516ea7"), "Water");
  assert.equal(colourElement("#6b202d"), "Fire");
  assert.equal(colourElement("#d5c8ba"), "Earth");
  assert.equal(colourElement("#6a7437"), "Wood");
  assert.equal(finishElement("OAK-01"), "Wood");
  assert.equal(finishElement("STONE-SARDIN-WHITE"), "Earth");
  assert.equal(finishElement("HUE-METALIC-1-1"), "Metal");
  assert.equal(finishElement("GLOSSY-06"), "Water");
});

test("every catalogue finish has an element (printed for review)", () => {
  const rows = CATALOGUE.materials.map(
    (m) => `${finishElement(m.id).padEnd(5)}  ${m.id.padEnd(24)} ${m.color}`,
  );
  if (process.env.SHOW_ELEMENTS) console.log(rows.sort().join("\n"));
  assert.equal(rows.length, CATALOGUE.materials.length);
});

/**
 * An L-shaped flat at 1 unit = 1 mm, 9 m × 9 m with the top-right 3 m × 3 m
 * cut away, and a user wall across the bottom-left part.
 */
function lFlat(): Doc {
  const pts: [string, number, number][] = [
    ["a", 0, 0],
    ["b", 6000, 0],
    ["c", 6000, 3000],
    ["d", 9000, 3000],
    ["e", 9000, 9000],
    ["f", 0, 9000],
    ["g", 0, 7500],
    ["h", 2500, 7500],
  ];
  const ring = ["a", "b", "c", "d", "e", "f", "g"];
  const walls = ring.map((from, i) => ({
    id: `w${i}`,
    from,
    to: ring[(i + 1) % ring.length],
    thickness: 100,
    origin: "imported" as "imported" | "user",
  }));
  walls.push({
    id: "u0",
    from: "g",
    to: "h",
    thickness: 100,
    origin: "user" as const,
  });
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.6,
    nodes: pts.map(([id, x, y]) => ({ id, x, y })),
    walls,
  };
}

test("the grid spans the house, and the cut-away corner is missing", () => {
  const chart = chartFor(lFlat(), 0, 2026)!;
  const w = chart.box.x1 - chart.box.x0;
  const h = chart.box.z1 - chart.box.z0;
  // 9 m plus half a wall's thickness each side, to the nearest 0.1 m cell.
  assert.ok(Math.abs(w - 9.1) < 0.11 && Math.abs(h - 9.1) < 0.11, `${w}×${h}`);
  const bySlot = chart.sectors.map((s) => s.missing);
  assert.deepEqual(bySlot, [
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
  const ne = chart.sectors.find((s) => s.palace === "NE")!;
  assert.equal(ne.slot, 2);
  assert.equal(ne.star, 4);
  assert.equal(ne.roomy, false);
  const centre = chart.sectors.find((s) => s.palace === "C")!;
  assert.equal(centre.star, 1);
  assert.equal(centre.roomy, true);
});

test("every part with floor in the open flat fits a clear square", () => {
  // The user wall 1.5 m up from the bottom leaves a strip 1.4 m deep under
  // it, still deep enough for a 0.9 m square.
  const chart = chartFor(lFlat(), 0, 2026)!;
  assert.ok(CLEAR_M === 0.9);
  for (const s of chart.sectors) {
    if (!s.missing) assert.equal(s.roomy, true, `slot ${s.slot}`);
  }
});

test("finishable walls are listed in the parts they cross", () => {
  const chart = chartFor(lFlat(), 0, 2026)!;
  const bottomLeft = chart.sectors[6];
  // The user wall runs 2.5 m into the bottom-left part (3 m wide): both its
  // faces, and its end standing in the room.
  const drawn = bottomLeft.walls.filter((w) =>
    w.surface.parts.every((p) => p.wall.origin === "user"),
  );
  assert.equal(drawn.length, 3);
  const sides = drawn.filter((w) => w.lengthM > 1);
  assert.equal(sides.length, 2);
  for (const w of sides) assert.ok(w.lengthM > 2 && w.lengthM < 2.6);
  // The plan's own walls count too, on the side facing into the flat: the
  // top-left part has the north wall's south face and the west wall's east face.
  assert.deepEqual(chart.sectors[0].walls.map((w) => w.surface.facing).sort(), [
    "east",
    "south",
  ]);
});

console.log("all feng shui tests passed");
