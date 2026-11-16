// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/sample.test.ts
//
// The 2-room Flexi sample, as a user meets it from "Try the sample plan".
import assert from "node:assert/strict";
import draft from "@/lib/schema/samples/draft-2room-flexi.json";
import { FloorplanDraft, confirmDraft } from "@/lib/schema";
import { gridFor } from "./airflow";
import { dividerCells, doorZones, rooms, windowRooms } from "./analysis";
import { circulation } from "./circulation";
import { AirSim } from "./fluid";
import { dist, nodeMap, projectOnSegment } from "./geometry";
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

/**
 * How much room a new wall leaves by the plan's doors (0.25 m) and windows
 * (4 cm), past its own half thickness, m: negative when it's too close.
 * Worked out here on its own, sampling the wall every 5 cm, so it doesn't
 * lean on the rule it checks. (The sample's windows have no mullions.)
 */
const openingGap = (d: typeof doc, ids: string[]) => {
  const base = nodeMap(doc);
  const nodes = nodeMap(d);
  const per = doc.scale!.metresPerUnit;
  let gap = Infinity;
  for (const id of ids) {
    const w = d.walls.find((x) => x.id === id)!;
    const a = nodes.get(w.from)!;
    const b = nodes.get(w.to)!;
    const len = dist(a, b);
    for (let t = 0; t <= len; t += 0.05 / per) {
      const p = {
        x: a.x + ((b.x - a.x) * t) / len,
        y: a.y + ((b.y - a.y) * t) / len,
      };
      for (const o of doc.openings) {
        const host = doc.walls.find((x) => x.id === o.wallId)!;
        const h0 = base.get(host.from)!;
        const h1 = base.get(host.to)!;
        const hl = dist(h0, h1);
        const at = (s: number) => ({
          x: h0.x + ((h1.x - h0.x) * s) / hl,
          y: h0.y + ((h1.y - h0.y) * s) / hl,
        });
        const near = projectOnSegment(p, at(o.offset), at(o.offset + o.width));
        // Windows may be met at their frame; doors need room for the handle.
        const room = o.type === "window" ? 0.04 : 0.25;
        gap = Math.min(gap, (near.distance - w.thickness / 2) * per - room);
      }
    }
  }
  return gap;
};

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
// keeps a window, and no new wall runs through the kitchen boundary, a
// walking route, or the space in front of a door.
const r1 = rooms(g, dividerCells(g, doc, [kitchen]));
const circ = circulation(g, doc, r1);
const blocked = new Set<number>();
// Routes to doors: a route into the middle of a room is fair game for the
// walls that make that room.
circ.routes.forEach((route, n) => {
  if (!("door" in route.to)) return;
  for (let k = 0; k < g.n; k++) if (circ.clear[n][k]) blocked.add(k);
});
for (const cells of doorZones(g, doc).values()) {
  for (const k of cells) blocked.add(k);
}
for (const [goalId, dividers] of [
  ["nursery", [kitchen, ...bedroomL]],
  ["nursery", [kitchen]],
  ["wfh", [kitchen]],
  // With the bedroom marked, corner offices used to wrap around its corner.
  ["wfh", [kitchen, ...bedroomL]],
] as const) {
  const res = suggestAll(ask(goalId, [...dividers]));
  assert.ok(res.ideas.length > 0, `${goalId}: ${res.message}`);
  for (const idea of res.ideas) {
    for (const v of idea.styles) {
      assert.ok(!crossesKitchen(v.doc, v.newWallIds), `${idea.title}`);
      const gap = openingGap(v.doc, v.newWallIds);
      assert.ok(
        gap >= 0,
        `${idea.title}: a wall comes ${gap.toFixed(2)} m from a door or window`,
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
              `${idea.title}: wall on a walking route or in front of a door`,
            );
        }
      }
    }
    // A room made by splitting stays in one room of the plan and comes out
    // a plain shape: no walls running on through a doorway, no odd corners.
    const before = rooms(g, dividerCells(g, doc, [...dividers]));
    const split = idea.styles.find(
      (v) => v.style !== "mark" && v.replacesDividers.length === 0,
    );
    if (split) {
      const hosts = new Set<number>();
      for (const id of split.newWallIds) {
        const w = split.doc.walls.find((x) => x.id === id)!;
        const nodes = nodeMap(split.doc);
        const a = nodes.get(w.from)!;
        const b = nodes.get(w.to)!;
        for (let t = 0.1; t < 0.9; t += 0.05) {
          const p = toFloor(split.doc, {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
          })!;
          const k = g.at(p.x, p.y);
          if (k >= 0 && before.id[k] >= 0) hosts.add(before.id[k]);
        }
      }
      assert.ok(hosts.size <= 1, `${idea.title}: walls run through two rooms`);
    }
    if (idea.room) {
      const { cells, nx } = idea.room;
      let [i0, i1, j0, j1, n] = [Infinity, -1, Infinity, -1, 0];
      cells.forEach((on, k) => {
        if (!on) return;
        const i = k % nx;
        const j = (k - i) / nx;
        [i0, i1, j0, j1] = [
          Math.min(i0, i),
          Math.max(i1, i),
          Math.min(j0, j),
          Math.max(j1, j),
        ];
        n++;
      });
      assert.ok(
        n >= 0.75 * (i1 - i0 + 1) * (j1 - j0 + 1),
        `${idea.title}: an odd-shaped room`,
      );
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

// The kitchen's boundary runs across the only way into it, beside the
// front door: no wall or screen is built there, and the reason says so. A
// new kitchen is never carved out of the living room.
const screen = suggestAll(ask("screen", [kitchen]));
assert.equal(
  screen.ideas.length,
  0,
  screen.ideas.map((i) => i.title).join("; "),
);
assert.match(screen.message ?? "", /door|way through/);

console.log("sample ok", {
  bedroomWindowMs: bedroom.map((v) => v.toFixed(2)),
});
