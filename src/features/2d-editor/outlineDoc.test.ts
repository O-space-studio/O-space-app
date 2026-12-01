// Run from the repo root:
// npm test -- outlineDoc
//
// The gate for keeping today's saved format: every plan has to survive being
// turned into outlines and back, with the same walls, corners and openings.
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { computeFaces } from "./faces";
import { AXIS_EPS, nodeMap } from "./geometry";
import { addOpening, addWall } from "./ops";
import {
  JOIN_ONLY,
  addCap,
  addJointWall,
  blocksIn,
  blocksOf,
  openSides,
  deletePiece,
  docShapes,
  drawWall,
  moveShapeFace,
  rebuild,
  slideBy,
  slideRun,
} from "./outlineDoc";
import { POINT_ONLY, type Rect } from "./outline";
import { countPanels } from "./panels";
import { docFromLayout, docToLayout } from "./state";
import { emptyDoc, type Doc } from "./types";
import default2 from "./templates/default-2room.json";
import default3 from "./templates/default-3room.json";
import default4 from "./templates/default-4room.json";
import default5 from "./templates/default-5room.json";
import white3 from "./templates/white-3room.json";
import white4 from "./templates/white-4room.json";

const underlay = { src: "/plan.png", width: 1000, height: 1000, opacity: 0.4 };

/** The material of a doc, per group: its outline corners, as sorted strings. */
const material = (doc: Doc) =>
  docShapes(doc)
    .map(
      (s) =>
        `${s.group} ${s.corners
          .map(
            (c) =>
              `${c.p.x.toFixed(3)},${c.p.y.toFixed(3)}${c.reflex ? "r" : ""}`,
          )
          .sort()
          .join(" ")}`,
    )
    .sort();

/** Where each opening is on the drawing: its two ends, whichever wall holds it. */
const openingSpots = (doc: Doc) => {
  const nodes = nodeMap(doc);
  return new Map(
    doc.openings.map((o) => {
      const w = doc.walls.find((x) => x.id === o.wallId)!;
      const a = nodes.get(w.from)!;
      const b = nodes.get(w.to)!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const at = (t: number) => ({
        x: a.x + ((b.x - a.x) * t) / len,
        y: a.y + ((b.y - a.y) * t) / len,
      });
      const ends = [at(o.offset), at(o.offset + o.width)].sort(
        (p, q) => p.x - q.x || p.y - q.y,
      );
      return [o.id, ends] as const;
    }),
  );
};

/**
 * Openings stay put. Faces a plan drew a fraction apart (under AXIS_EPS)
 * become one face, which can nudge a wall's centreline by a fraction too.
 */
function sameSpots(after: Doc, before: Doc, name: string) {
  const a = openingSpots(after);
  for (const [id, ends] of openingSpots(before)) {
    const moved = a.get(id);
    assert.ok(moved, `${name}: ${id} kept`);
    ends.forEach((p, i) => {
      const d = Math.hypot(p.x - moved[i].x, p.y - moved[i].y);
      assert.ok(d <= AXIS_EPS, `${name}: ${id} moved ${d}`);
    });
  }
}

/** Rebuild every shape of a doc from its own pieces. */
function roundTrip(doc: Doc): Doc {
  let next = doc;
  for (const shape of docShapes(doc)) {
    const op = rebuild(next, shape.wallIds, shape.group, shape.pieces);
    assert.ok(op.ok, op.ok ? "" : op.error);
    next = op.doc;
  }
  return next;
}

const plans: Record<string, unknown> = {
  default2,
  default3,
  default4,
  default5,
  white3,
  white4,
  sample,
};
for (const [name, json] of Object.entries(plans)) {
  const doc = docFromLayout(Layout.parse({ ...(json as object), underlay }));
  const after = roundTrip(doc);
  assert.deepEqual(material(after), material(doc), `${name}: material`);
  sameSpots(after, doc, name);
  assert.equal(after.openings.length, doc.openings.length, `${name}: count`);
  // Every wall still renders, and the result is still a valid layout.
  assert.equal(computeFaces(after).size, after.walls.length, `${name}: faces`);
  docToLayout(after);
  // A second trip changes nothing at all.
  const again = roundTrip(after);
  assert.deepEqual(again.walls, after.walls, `${name}: stable walls`);
  assert.deepEqual(again.nodes, after.nodes, `${name}: stable nodes`);
}

// ---- partitions: drawn the old way, priced the same after a round trip.

/** A room 4000 x 3000 inside 200 mm building walls, 1 unit = 1 mm. */
function room(): Doc {
  const p = (id: string, x: number, y: number) => ({ id, x, y });
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.6,
    nodes: [p("a", 0, 0), p("b", 4000, 0), p("c", 4000, 3000), p("d", 0, 3000)],
    walls: [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "a"],
    ].map(([from, to], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 200,
      origin: "imported" as const,
      kind: "structural" as const,
    })),
  };
}

{
  // An L of partitions from the top wall, the old way: it shares a node with
  // the building wall, splitting it.
  let doc = room();
  for (const [from, to] of [
    [
      { x: 1500, y: 0 },
      { x: 1500, y: 1500 },
    ],
    [
      { x: 1500, y: 1500 },
      { x: 3000, y: 1500 },
    ],
  ]) {
    const op = addWall(doc, "edit", { from, to, thickness: 100 });
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  }
  const before = countPanels(doc);
  const after = roundTrip(doc);
  assert.deepEqual(countPanels(after), before, "partition panels");
  // The partition now stops at the building wall's surface instead.
  const partition = docShapes(after).find((s) => s.group === "user:")!;
  assert.equal(partition.corners.length, 6);
  assert.ok(partition.corners.every((c) => c.p.y >= 100));
}

// ---- ö.Walls as building blocks: runs of panels, and joints.

const PANEL = 150;
/** The ö.Wall shape of a doc, and its runs and joints. */
const partitionOf = (doc: Doc) => {
  const shapes = docShapes(doc);
  const index = shapes.findIndex((s) => s.group === "user:");
  const shape = shapes[index];
  return { index, shape, ...blocksOf(shape?.pieces ?? []) };
};
const sorted = (rects: Rect[]) =>
  [...rects].sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0);
/** The ö.Wall wall whose centreline runs along x (or y) = `at`. */
const wallAlong = (doc: Doc, axis: "x" | "y", at: number) => {
  const nodes = nodeMap(doc);
  return doc.walls.find((w) => {
    const a = nodes.get(w.from)!;
    const b = nodes.get(w.to)!;
    const cross = axis === "x" ? "y" : "x";
    return w.origin === "user" && a[cross] === b[cross] && a[cross] === at;
  })!;
};

{
  let doc = room();
  const step = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  // A partition down from the top wall's surface: 1500 mm of panels.
  step(drawWall(doc, "edit", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
  assert.deepEqual(countPanels(doc)!.panels, { 900: 1, 600: 1 });

  // The + at its free end: a corner joint past the end, then a wall out of
  // it. The first wall keeps every panel.
  let p = partitionOf(doc);
  step(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: p.runs[0], at: 1600, mode: "insert" },
      1,
      1200,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  assert.equal(p.shape.corners.length, 6);
  assert.deepEqual(p.joints, [{ x0: 1450, x1: 1550, y0: 1600, y1: 1700 }]);
  assert.deepEqual(sorted(p.runs), [
    { x0: 1450, x1: 1550, y0: 100, y1: 1600 },
    { x0: 1550, x1: 2750, y0: 1600, y1: 1700 },
  ]);
  let count = countPanels(doc)!;
  assert.deepEqual(count.panels, { 900: 2, 600: 1, 300: 1 });
  assert.equal(count.gapMm, 0, "every run is whole panels");
  assert.equal(count.adaptors, 1);

  // ö.Walls only join through joints; overlaps and lone corners are refused.
  const touching = drawWall(doc, "edit", {
    x0: 1550,
    y0: 500,
    x1: 2000,
    y1: 600,
  });
  assert.ok(!touching.ok && touching.error === JOIN_ONLY);
  assert.equal(
    drawWall(doc, "edit", { x0: 1400, y0: 500, x1: 2000, y1: 600 }).ok,
    false,
  );
  const corner = drawWall(doc, "edit", {
    x0: 2750,
    y0: 1700,
    x1: 2850,
    y1: 2700,
  });
  assert.ok(!corner.ok && corner.error === POINT_ONLY);

  // The first wall is held at both ends, so a T can't go into it.
  p = partitionOf(doc);
  const upright = p.runs.find((r) => r.x0 === 1450)!;
  assert.equal(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: upright, at: 700, mode: "insert" },
      -1,
      900,
      PANEL,
    ).ok,
    false,
  );

  // A T partway along the foot, inserted: the foot's free end moves out by
  // the joint, and both halves stay whole panels.
  const before = doc;
  const foot = p.runs.find((r) => r.y0 === 1600)!;
  step(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: foot, at: 2150, mode: "insert" },
      1,
      900,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  assert.equal(p.joints.length, 2);
  assert.ok(p.runs.some((r) => r.x0 === 2250 && r.x1 === 2850));
  count = countPanels(doc)!;
  assert.equal(count.tJoints, 1);
  assert.equal(count.gapMm, 0);

  // Deleting the stem takes the T joint out and closes the gap again.
  step(deletePiece(doc, "edit", wallAlong(doc, "y", 2200).id));
  assert.deepEqual(
    sorted(partitionOf(doc).runs),
    sorted(partitionOf(before).runs),
  );

  // Swap the foot's end panel for a joint: the wall is 50 mm shorter, and a
  // corner turns up out of it.
  p = partitionOf(doc);
  const foot2 = p.runs.find((r) => r.y0 === 1600)!;
  step(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: foot2, at: 2750, mode: "replace" },
      -1,
      600,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  assert.ok(p.joints.some((j) => j.x0 === 2600 && j.x1 === 2700));
  assert.ok(p.runs.some((r) => r.x0 === 1550 && r.x1 === 2600));
  count = countPanels(doc)!;
  assert.equal(count.adaptors, 2);
  assert.equal(count.gapMm, 0);

  // Drag the new wall's free end 300 further: it grows, whole panels still.
  const shapes = docShapes(doc);
  const top = shapes[p.index].faces.find(
    (f) => f.axis === "y" && f.at === 1000,
  )!;
  step(moveShapeFace(doc, "edit", p.index, top, 300));
  assert.ok(partitionOf(doc).runs.some((r) => r.y0 === 700 && r.y1 === 1600));
  // Building walls can't be reshaped once confirmed.
  const building = docShapes(doc).findIndex(
    (s) => s.group === "imported:structural",
  );
  const face = docShapes(doc)[building].faces[0];
  assert.equal(moveShapeFace(doc, "edit", building, face, 50).ok, false);

  // Delete the foot: both joints are left with one wall, so both go.
  step(deletePiece(doc, "edit", wallAlong(doc, "x", 1650).id));
  const parts = docShapes(doc).filter((s) => s.group === "user:");
  assert.equal(parts.length, 2);
  assert.deepEqual(
    sorted(parts.flatMap((s) => s.pieces)),
    sorted([
      { x0: 1450, x1: 1550, y0: 100, y1: 1600 },
      { x0: 2600, x1: 2700, y0: 700, y1: 1600 },
    ]),
  );
}

// A door in the way of a joint stops it.
{
  let doc = room();
  const op = drawWall(doc, "edit", { x0: 1450, y0: 100, x1: 1550, y1: 1900 });
  assert.ok(op.ok);
  doc = op.doc;
  const wall = doc.walls.find((w) => w.origin === "user")!;
  const from = nodeMap(doc).get(wall.from)!;
  doc = {
    ...doc,
    openings: [
      {
        id: "o1",
        wallId: wall.id,
        type: "door",
        // 400..1300 down the wall, whichever end its offset runs from.
        offset: from.y < 1000 ? 300 : 600,
        width: 900,
        origin: "user",
      },
    ],
  };
  const p = partitionOf(doc);
  const blocked = addJointWall(
    doc,
    { shapeIndex: p.index, run: p.runs[0], at: 850, mode: "insert" },
    1,
    900,
    PANEL,
  );
  assert.ok(!blocked.ok);
}

// The flat's own walls, drawn while checking the plan: deleting the leg of
// an L that holds the corner square leaves the other leg its full length.
{
  let doc: Doc = {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
  };
  const step = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  step(drawWall(doc, "review", { x0: 0, y0: 0, x1: 100, y1: 800 }));
  step(drawWall(doc, "review", { x0: 0, y0: 800, x1: 2050, y1: 900 }));
  const nodes = nodeMap(doc);
  const foot = doc.walls.find((w) => {
    const a = nodes.get(w.from)!;
    const b = nodes.get(w.to)!;
    return a.y === b.y;
  })!;
  step(deletePiece(doc, "review", foot.id));
  assert.deepEqual(docShapes(doc)[0].pieces, [
    { x0: 0, y0: 0, x1: 100, y1: 900 },
  ]);
}

// Runs and joints: an L, a T and a cross each have one joint.
{
  const r = (x0: number, y0: number, x1: number, y1: number): Rect => ({
    x0,
    y0,
    x1,
    y1,
  });
  const l = blocksOf([r(0, 0, 100, 1000), r(100, 900, 800, 1000)]);
  assert.deepEqual(l.joints, [r(0, 900, 100, 1000)]);
  assert.equal(l.runs.length, 2);
  const t = blocksOf([r(0, 0, 1800, 100), r(850, 100, 950, 1000)]);
  assert.deepEqual(t.joints, [r(850, 0, 950, 100)]);
  assert.equal(t.runs.length, 3);
  const cross = blocksOf([
    r(0, 700, 1700, 800),
    r(700, 0, 800, 700),
    r(700, 800, 800, 1600),
  ]);
  assert.deepEqual(cross.joints, [r(700, 700, 800, 800)]);
  assert.equal(cross.runs.length, 4);
}

// End caps: a joint on the end of one run, and every joint's open sides.
{
  let doc = room();
  const step = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  step(drawWall(doc, "edit", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
  const partOf = (d: Doc) => {
    const shapes = docShapes(d);
    const index = shapes.findIndex((x) => x.group === "user:");
    return { shapes, index, shape: shapes[index], ...blocksIn(shapes[index]) };
  };
  let p = partOf(doc);
  // The + past the free end puts a cap there; the run keeps every panel.
  step(
    addCap(
      doc,
      { shapeIndex: p.index, run: p.runs[0], at: 1600, mode: "insert" },
      PANEL,
    ),
  );
  p = partOf(doc);
  // Saved as its own wall, so it's still a cap when read back.
  assert.deepEqual(p.caps, [{ x0: 1450, x1: 1550, y0: 1600, y1: 1700 }]);
  assert.deepEqual(p.runs, [{ x0: 1450, x1: 1550, y0: 100, y1: 1600 }]);
  let count = countPanels(doc)!;
  assert.equal(count.caps, 1);
  assert.equal(count.gapMm, 0);
  assert.deepEqual(count.panels, { 900: 1, 600: 1 });
  // A second cap on the same end is refused.
  assert.equal(
    addCap(
      doc,
      { shapeIndex: p.index, run: p.runs[0], at: 1600, mode: "insert" },
      PANEL,
    ).ok,
    false,
  );
  // A cap's open sides are across its run, not straight on past it.
  const capSides = openSides(p.shapes, p.shape, p.caps[0]);
  assert.deepEqual(capSides.map((o) => `${o.axis}${o.side}`).sort(), [
    "x-1",
    "x1",
  ]);

  // A wall out of the cap's side: the cap becomes a 90° adaptor.
  step(
    addJointWall(
      doc,
      {
        shapeIndex: p.index,
        run: p.caps[0],
        at: 0,
        mode: "existing",
        out: { axis: "x", side: 1 },
      },
      -1,
      1200,
      PANEL,
    ),
  );
  p = partOf(doc);
  assert.equal(p.caps.length, 0);
  assert.deepEqual(p.joints, [{ x0: 1450, x1: 1550, y0: 1600, y1: 1700 }]);
  count = countPanels(doc)!;
  assert.equal(count.caps, 0);
  assert.equal(count.adaptors, 1);
  assert.equal(count.gapMm, 0);

  // The corner joint's other open sides take more walls: a T, then a cross.
  const cornerSides = openSides(p.shapes, p.shape, p.joints[0]);
  assert.deepEqual(cornerSides.map((o) => `${o.axis}${o.side}`).sort(), [
    "x-1",
    "y1",
  ]);
  step(
    addJointWall(
      doc,
      {
        shapeIndex: p.index,
        run: p.joints[0],
        at: 0,
        mode: "existing",
        out: { axis: "y", side: 1 },
      },
      1,
      600,
      PANEL,
    ),
  );
  assert.equal(countPanels(doc)!.tJoints, 1);
  p = partOf(doc);
  step(
    addJointWall(
      doc,
      {
        shapeIndex: p.index,
        run: p.joints[0],
        at: 0,
        mode: "existing",
        out: { axis: "x", side: -1 },
      },
      1,
      450,
      PANEL,
    ),
  );
  count = countPanels(doc)!;
  assert.equal(count.crosses, 1);
  assert.equal(count.tJoints, 0);
  assert.equal(count.gapMm, 0);
}

// A cap moves out with the end it's on, and goes when deleted.
{
  let doc = room();
  const step = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  step(drawWall(doc, "edit", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
  let shapes = docShapes(doc);
  let index = shapes.findIndex((x) => x.group === "user:");
  step(
    addCap(
      doc,
      {
        shapeIndex: index,
        run: blocksIn(shapes[index]).runs[0],
        at: 1600,
        mode: "insert",
      },
      PANEL,
    ),
  );
  shapes = docShapes(doc);
  index = shapes.findIndex((x) => x.group === "user:");
  const end = shapes[index].faces.find((f) => f.axis === "y" && f.at === 1700)!;
  step(moveShapeFace(doc, "edit", index, end, 300));
  shapes = docShapes(doc);
  index = shapes.findIndex((x) => x.group === "user:");
  assert.deepEqual(shapes[index].caps, [
    { x0: 1450, x1: 1550, y0: 1900, y1: 2000 },
  ]);
  assert.equal(countPanels(doc)!.gapMm, 0);
  // A T joint along the capped run pushes the cap out too.
  step(
    addJointWall(
      doc,
      {
        shapeIndex: index,
        run: blocksIn(shapes[index]).runs[0],
        at: 1000,
        mode: "insert",
      },
      1,
      600,
      PANEL,
    ),
  );
  shapes = docShapes(doc);
  index = shapes.findIndex((x) => x.group === "user:");
  assert.deepEqual(shapes[index].caps, [
    { x0: 1450, x1: 1550, y0: 2000, y1: 2100 },
  ]);
  assert.equal(countPanels(doc)!.gapMm, 0);
  // Deleting the cap: the run ends at its last panel again.
  const capWall = doc.walls.find((w) => {
    const n = nodeMap(doc);
    const a = n.get(w.from)!;
    const b = n.get(w.to)!;
    return w.origin === "user" && Math.hypot(b.x - a.x, b.y - a.y) === 100;
  })!;
  step(deletePiece(doc, "edit", capWall.id));
  shapes = docShapes(doc);
  assert.deepEqual(shapes.find((x) => x.group === "user:")!.caps, []);
  assert.equal(countPanels(doc)!.caps, 0);
  assert.equal(countPanels(doc)!.gapMm, 0);
}

console.log("outlineDoc ok");

// An L moves in or out by one side: the run and its joint slide across, and
// the run on the other side of the joint gets shorter or longer.
{
  let doc = room();
  const step = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  step(drawWall(doc, "edit", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
  let p = partitionOf(doc);
  // A lone run has no joint to move with: its sides have no handle.
  assert.equal(slideRun(doc, "edit", p.index, p.runs[0], 300).ok, false);
  step(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: p.runs[0], at: 1600, mode: "insert" },
      1,
      1200,
      PANEL,
    ),
  );
  // A door on the foot moves with it.
  step(
    addOpening(doc, "edit", {
      wallId: wallAlong(doc, "x", 1650).id,
      type: "door",
      centre: 1000,
      width: 900,
    }),
  );
  const door = () => {
    const ends = openingSpots(doc).get(doc.openings[0].id)!;
    return ends.map((e) => e.y);
  };
  assert.deepEqual(door(), [1650, 1650]);

  // Pull the foot up 300: the upright is 300 shorter, the foot as long.
  p = partitionOf(doc);
  const foot = p.runs.find((r) => r.y0 === 1600)!;
  step(slideRun(doc, "edit", p.index, foot, -300));
  p = partitionOf(doc);
  assert.deepEqual(p.joints, [{ x0: 1450, x1: 1550, y0: 1300, y1: 1400 }]);
  assert.deepEqual(sorted(p.runs), [
    { x0: 1450, x1: 1550, y0: 100, y1: 1300 },
    { x0: 1550, x1: 2750, y0: 1300, y1: 1400 },
  ]);
  assert.deepEqual(door(), [1350, 1350]);
  let count = countPanels(doc)!;
  assert.equal(count.gapMm, 0, "every run is whole panels");
  assert.equal(count.adaptors, 1);

  // Not so far that the upright has no panels left.
  const foot2 = p.runs.find((r) => r.y0 === 1300)!;
  assert.equal(slideRun(doc, "edit", p.index, foot2, -1200).ok, false);

  // The upright's top end is on the building wall, so it can take a starter:
  // the foot stops wherever whole panels and a 50–100 mm starter make the
  // upright, not only in 150 mm steps.
  assert.equal(Math.round(slideBy(doc, p.index, foot2, -330)!), -350);
  assert.equal(Math.round(slideBy(doc, p.index, foot2, -260)!), -250);
  const started = slideRun(doc, "edit", p.index, foot2, -250);
  assert.ok(started.ok);
  assert.deepEqual(
    [countPanels(started.doc)!.starters, countPanels(started.doc)!.gapMm],
    [1, 0],
  );
  // 920 mm can't be built from a wall: whole steps or the 50 mm after each.
  assert.equal(slideRun(doc, "edit", p.index, foot2, -280).ok, false);
  // The foot's far end is free, so moving the upright keeps it whole panels.
  const upright0 = p.runs.find((r) => r.x0 === 1450)!;
  assert.equal(Math.round(slideBy(doc, p.index, upright0, 100)!), 150);

  // Move the upright 300 right, its top end sliding along the building
  // wall: the foot is 300 shorter.
  const upright = p.runs.find((r) => r.x0 === 1450)!;
  // The door on the foot is in the way of that until it goes.
  assert.equal(slideRun(doc, "edit", p.index, upright, 300).ok, false);
  doc = { ...doc, openings: [] };
  step(slideRun(doc, "edit", p.index, upright, 300));
  p = partitionOf(doc);
  assert.deepEqual(sorted(p.runs), [
    { x0: 1750, x1: 1850, y0: 100, y1: 1300 },
    { x0: 1850, x1: 2750, y0: 1300, y1: 1400 },
  ]);
  count = countPanels(doc)!;
  assert.equal(count.gapMm, 0);

  // A T: its stem slides along the bar, one half longer, one shorter.
  p = partitionOf(doc);
  const bar = p.runs.find((r) => r.y0 === 1300)!;
  step(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: bar, at: 2300, mode: "insert" },
      1,
      900,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  const stem = p.runs.find((r) => r.y0 === 1400)!;
  assert.ok(stem, "the T's stem");
  const halves = () =>
    sorted(partitionOf(doc).runs.filter((r) => r.y0 === 1300)).map(
      (r) => r.x1 - r.x0,
    );
  const [left, right] = halves();
  step(slideRun(doc, "edit", p.index, stem, 150));
  assert.deepEqual(halves(), [left + 150, right - 150]);
  assert.equal(countPanels(doc)!.tJoints, 1);

  // Half of the T's bar can't move on its own: the other half would have to.
  p = partitionOf(doc);
  const half = p.runs.find((r) => r.y0 === 1300 && r.x0 > 2000)!;
  const across = slideRun(doc, "edit", p.index, half, 150);
  assert.ok(!across.ok && /straight on/.test(across.error));
}
