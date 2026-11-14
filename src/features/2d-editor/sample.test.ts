// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/sample.test.ts
//
// The 2-room Flexi sample, as a user meets it from "Try the sample plan".
import assert from "node:assert/strict";
import draft from "@/lib/schema/samples/draft-2room-flexi.json";
import { FloorplanDraft, confirmDraft } from "@/lib/schema";
import { gridFor } from "./airflow";
import {
  dividerCells,
  doorZones,
  rooms,
  walkway,
  windowRooms,
} from "./analysis";
import { AirSim } from "./fluid";
import { nodeMap } from "./geometry";
import { landsOnOpening } from "./homeRules";
import { describeRooms } from "./roomTypes";
import { docFromLayout } from "./state";
import { suggestAll, type SuggestRequest } from "./suggest";
import { toFloor } from "./walls3d";

const doc = docFromLayout({
  ...confirmDraft(FloorplanDraft.parse(draft)),
  ceilingHeightM: 2.6,
});
const g = gridFor(doc)!;

// Wind from the north comes in through both north windows, the bedroom's
// (top left) as well as the living room's.
const air = new AirSim(doc, "N").settle(2000);
const speedAt = (x: number, y: number) => {
  const p = toFloor(doc, { x, y })!;
  return air.speed[g.at(p.x, p.y)];
};
const bedroom = [440, 450, 470].map((y) => speedAt(334, y));
assert.ok(
  bedroom.every((v) => v > 0.1),
  `air inside the bedroom window: ${bedroom.map((v) => v.toFixed(2))} m/s`,
);

// No ledges or slivers among the rooms; the household shelter is a store.
const r0 = rooms(g);
assert.ok(
  r0.areaM2.every((a) => a >= 1.5),
  `${r0.areaM2}`,
);
const infos = describeRooms(g, doc, r0, []);
const shelter = toFloor(doc, { x: 550, y: 765 })!;
assert.equal(infos[r0.id[g.at(shelter.x, shelter.y)]].type, "storage");

// The user marks the kitchen off the living room, and the bedroom corner
// off with an L of two boundaries.
const kitchen = { id: "d1", a: { x: 440, y: 750 }, b: { x: 440, y: 825 } };
const bedroomL = [
  { id: "d2", a: { x: 284, y: 580 }, b: { x: 437, y: 580 } },
  { id: "d3", a: { x: 437, y: 505 }, b: { x: 437, y: 580 } },
];
const marked = rooms(g, dividerCells(g, doc, [kitchen, ...bedroomL]));
assert.equal(marked.count, r0.count + 2, "kitchen and bedroom are rooms");

const ask = (
  goalId: SuggestRequest["goalId"],
  dividers: (typeof kitchen)[],
): SuggestRequest => ({
  doc,
  wind: "N",
  goalId,
  target: null,
  tags: [{ x: 360, y: 820, type: "kitchen" }],
  dividers,
  thickness: 8,
});

/** Whether a new wall runs through the kitchen boundary (not just touching its ends). */
const crossesKitchen = (d: typeof doc, ids: string[]) => {
  const nodes = nodeMap(d);
  return ids.some((id) => {
    const w = d.walls.find((x) => x.id === id)!;
    const a = nodes.get(w.from)!;
    const b = nodes.get(w.to)!;
    const horizontal = Math.abs(a.y - b.y) < 1;
    if (!horizontal) return false;
    const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
    return x0 < 439 && x1 > 441 && a.y > 751 && a.y < 824;
  });
};

// With no room picked, the search finds a room for a nursery: with the
// bedroom corner marked, and without (a corner room). The living room always
// keeps a window, and no new wall runs through the kitchen boundary, the
// walkway to the front door, or the space a door needs to open.
const r1 = rooms(g, dividerCells(g, doc, [kitchen]));
const walk = walkway(g, r1, dividerCells(g, doc, [kitchen]));
const zones = doorZones(g, doc);
const blocked = new Set<number>();
for (let k = 0; k < g.n; k++) if (walk[k]) blocked.add(k);
for (const cells of zones.values()) for (const k of cells) blocked.add(k);
for (const [goalId, dividers] of [
  ["nursery", [kitchen, ...bedroomL]],
  ["nursery", [kitchen]],
  ["wfh", [kitchen]],
] as const) {
  const res = suggestAll(ask(goalId, [...dividers]));
  assert.ok(res.ideas.length > 0, `${goalId}: ${res.message}`);
  for (const idea of res.ideas) {
    for (const v of idea.styles) {
      assert.ok(!crossesKitchen(v.doc, v.newWallIds), `${idea.title}`);
      assert.equal(
        landsOnOpening(doc, v.doc, (x) => x / doc.scale!.metresPerUnit),
        null,
        `${idea.title}: a wall ends on a door or window`,
      );
      if (v.style === "mark") continue;
      const vg = gridFor(v.doc)!;
      const vr = rooms(
        vg,
        dividerCells(vg, v.doc, [...dividers, ...v.dividers]),
      );
      const lit = windowRooms(vg, v.doc, vr);
      const types = describeRooms(vg, v.doc, vr, v.tag ? [v.tag] : []);
      types.forEach((t, i) => {
        if (t.type === "living")
          assert.ok(lit[i], `${idea.title}: living keeps daylight`);
      });
      for (const id of v.newWallIds) {
        const w = v.doc.walls.find((x) => x.id === id)!;
        const nodes = nodeMap(v.doc);
        const a = nodes.get(w.from)!;
        const b = nodes.get(w.to)!;
        for (let t = 0.05; t < 0.95; t += 0.05) {
          const p = toFloor(v.doc, {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
          })!;
          const k = g.at(p.x, p.y);
          const inDoorGap = v.doc.openings.some((o) => o.wallId === id);
          if (!inDoorGap)
            assert.ok(
              !blocked.has(k),
              `${idea.title}: wall in a walkway or door swing`,
            );
        }
      }
    }
  }
  console.log(
    goalId,
    dividers.length,
    res.ideas.map(
      (i) => `${i.title} ${i.room?.areaM2.toFixed(1)} m² (${i.recommended})`,
    ),
  );
}

// Hiding the kitchen builds a wall where the user drew the kitchen's boundary.
const screen = suggestAll(ask("screen", [kitchen]));
assert.ok(
  screen.ideas.some((i) => i.styles.some((v) => v.replacesDivider === "d1")),
  screen.ideas.map((i) => i.title).join("; "),
);

console.log("sample ok", {
  bedroomWindowMs: bedroom.map((v) => v.toFixed(2)),
});
