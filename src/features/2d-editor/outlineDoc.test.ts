// Run from the repo root:
// npm test -- outlineDoc
//
// The gate for keeping today's saved format: every plan has to survive being
// made blocks, with the same material, corners and openings.
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { computeFaces } from "./faces";
import { AXIS_EPS, nodeMap } from "./geometry";
import { addOpening, addWall } from "./ops";
import {
  JOIN_ONLY,
  addCap,
  addCapWall,
  addJointWall,
  blocksIn,
  blocksOf,
  openSides,
  deletePiece,
  docOutlines,
  docShapes,
  drawWall,
  moveShapeFace,
  rebuild,
  separateBlocks,
  slideBy,
  slideRun,
} from "./outlineDoc";
import { POINT_ONLY, type Rect } from "./outline";
import { landing } from "./wallDraft";
import { countPanels } from "./panels";
import { docFromLayout, docToLayout, initialState, reducer } from "./state";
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
  docOutlines(doc)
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
 * A door that reached into the wall across, as walls overlapped before they
 * were blocks, slides back onto its own wall: along it, by less than a wall's
 * thickness.
 */
function sameSpots(after: Doc, before: Doc, name: string) {
  const a = openingSpots(after);
  for (const [id, ends] of openingSpots(before)) {
    const moved = a.get(id);
    assert.ok(moved, `${name}: ${id} kept`);
    const along =
      Math.abs(ends[1].x - ends[0].x) >= Math.abs(ends[1].y - ends[0].y)
        ? "x"
        : "y";
    const across = along === "x" ? "y" : "x";
    const slide = moved[0][along] - ends[0][along];
    ends.forEach((p, i) => {
      const d = Math.abs(p[across] - moved[i][across]);
      assert.ok(d <= AXIS_EPS, `${name}: ${id} moved across ${d}`);
      const s = moved[i][along] - p[along];
      assert.ok(Math.abs(s - slide) <= AXIS_EPS, `${name}: ${id} same width`);
      assert.ok(Math.abs(s) <= 15, `${name}: ${id} slid ${s}`);
    });
  }
}

/** Make a doc blocks, then rebuild every shape of it from its own pieces. */
function roundTrip(doc: Doc): Doc {
  let next = separateBlocks(doc);
  for (const shape of docShapes(next)) {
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
  // The flat's walls are blocks now: none share a node, none overlap.
  const flat = after.walls.filter((w) => w.origin === "imported");
  const ends = flat.flatMap((w) => [w.from, w.to]);
  assert.equal(new Set(ends).size, ends.length, `${name}: own nodes`);
  const blocks = docShapes(after).filter((s) => s.group !== "user:");
  assert.equal(blocks.length, flat.length, `${name}: a block per wall`);
  for (const a of blocks) {
    for (const b of blocks) {
      if (a === b) continue;
      const [p, q] = [a.pieces[0], b.pieces[0]];
      const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
      const oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      assert.ok(ox <= AXIS_EPS || oy <= AXIS_EPS, `${name}: no overlap`);
    }
  }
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
    const op = addWall(doc, "user", { from, to, thickness: 100 });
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
  step(drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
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
  const touching = drawWall(doc, "user", {
    x0: 1550,
    y0: 500,
    x1: 2000,
    y1: 600,
  });
  assert.ok(!touching.ok && touching.error === JOIN_ONLY);
  assert.equal(
    drawWall(doc, "user", { x0: 1400, y0: 500, x1: 2000, y1: 600 }).ok,
    false,
  );
  const corner = drawWall(doc, "user", {
    x0: 2750,
    y0: 1700,
    x1: 2850,
    y1: 2700,
  });
  assert.ok(!corner.ok && corner.error === POINT_ONLY);

  // The first wall is held at both ends (the building wall and a corner), so
  // a T is cut in place: the 50-100 mm starter at the building wall takes up
  // the joint's 75 mm, and nothing moves.
  p = partitionOf(doc);
  const upright = p.runs.find((r) => r.x0 === 1450)!;
  const carved = addJointWall(
    doc,
    { shapeIndex: p.index, run: upright, at: 700, mode: "insert" },
    -1,
    900,
    PANEL,
  );
  assert.ok(carved.ok, carved.ok ? "" : carved.error);
  assert.equal(countPanels(carved.doc)!.gapMm, 0, "every run is whole panels");
  const kept = partitionOf(carved.doc).runs.filter((r) => r.x0 === 1450);
  assert.equal(Math.min(...kept.map((r) => r.y0)), upright.y0);
  assert.equal(Math.max(...kept.map((r) => r.y1)), upright.y1);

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
  const op = drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1900 });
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

// The flat's own walls are blocks, exactly as drawn.
{
  const blank: Doc = {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
  };
  const draw = (doc: Doc, ...rects: Rect[]) =>
    rects.reduce((d, rect) => {
      const op = drawWall(d, "imported", rect);
      assert.ok(op.ok, op.ok ? "" : op.error);
      return op.doc;
    }, doc);
  const blocksOfDoc = (doc: Doc) =>
    sorted(docShapes(doc).flatMap((s) => s.pieces));

  // An L, each way round: the corner square belongs to whichever block
  // was drawn over it. Nothing joins or gets cut again.
  const across = { x0: 0, y0: 0, x1: 2000, y1: 100 };
  const down = { x0: 1900, y0: 100, x1: 2000, y1: 1500 };
  const l1 = draw(blank, across, down);
  assert.deepEqual(blocksOfDoc(l1), sorted([across, down]));
  const shortAcross = { x0: 0, y0: 0, x1: 1900, y1: 100 };
  const longDown = { x0: 1900, y0: 0, x1: 2000, y1: 1500 };
  const l2 = draw(blank, longDown, shortAcross);
  assert.deepEqual(blocksOfDoc(l2), sorted([shortAcross, longDown]));
  // Two walls, with nodes of their own; the outline is the same L.
  assert.equal(l1.walls.length, 2);
  assert.equal(l1.nodes.length, 4);
  assert.deepEqual(material(l1), material(l2));

  // A T drawn stem first, then a half on each side: three blocks.
  const stem = { x0: 950, y0: 0, x1: 1050, y1: 1500 };
  const left = { x0: 0, y0: 0, x1: 950, y1: 100 };
  const right = { x0: 1050, y0: 0, x1: 2000, y1: 100 };
  const tee = draw(blank, stem, left, right);
  assert.deepEqual(blocksOfDoc(tee), sorted([stem, left, right]));

  // Deleting a block leaves the others exactly as drawn, gap and all.
  const stemWall = tee.walls.find((w) => {
    const n = nodeMap(tee);
    return n.get(w.from)!.x === n.get(w.to)!.x;
  })!;
  const gone = deletePiece(tee, "review", stemWall.id);
  assert.ok(gone.ok);
  assert.deepEqual(blocksOfDoc(gone.doc), sorted([left, right]));

  // Moving a face moves only that block: the one it touches stays put, and
  // the two still don't join.
  const shapes = docShapes(l1);
  const index = shapes.findIndex((s) => s.pieces[0].y1 === 1500);
  const bottom = shapes[index].faces.find(
    (f) => f.axis === "y" && f.at === 1500,
  )!;
  const longer = moveShapeFace(l1, "review", index, bottom, 300);
  assert.ok(longer.ok);
  assert.deepEqual(
    blocksOfDoc(longer.doc),
    sorted([across, { ...down, y1: 1800 }]),
  );
  // Its far face, against the other block: moving it in leaves a gap.
  const top = shapes[index].faces.find((f) => f.axis === "y" && f.at === 100)!;
  const pulled = moveShapeFace(l1, "review", index, top, -200);
  assert.ok(pulled.ok);
  assert.deepEqual(
    blocksOfDoc(pulled.doc),
    sorted([across, { ...down, y0: 300 }]),
  );

  // Still no overlaps, and no meeting at a lone corner, counting touching
  // blocks of one kind as one wall.
  assert.equal(
    drawWall(l1, "imported", { x0: 1500, y0: 50, x1: 1600, y1: 900 }).ok,
    false,
  );
  const beside = drawWall(l1, "imported", {
    x0: 2000,
    y0: 100,
    x1: 2100,
    y1: 900,
  });
  assert.ok(beside.ok, beside.ok ? "" : beside.error);
  assert.equal(
    drawWall(l1, "imported", { x0: 2000, y0: 1500, x1: 2100, y1: 2000 }).ok,
    false,
  );

  // Touching walls of different kinds stand together too. A structural
  // block, with a non-structural wall standing on its right end: a new wall
  // down that end meets the block along a face, so it may meet the other
  // wall at their shared corner.
  const base = draw(
    blank,
    { x0: 0, y0: 1000, x1: 1000, y1: 1220 },
    { x0: 900, y0: 0, x1: 1000, y1: 1000 },
  );
  const mixed: Doc = {
    ...base,
    walls: base.walls.map((w) => {
      const n = nodeMap(base);
      const upright = n.get(w.from)!.x === n.get(w.to)!.x;
      return upright ? { ...w, kind: "non-structural" as const } : w;
    }),
  };
  const along = drawWall(mixed, "imported", {
    x0: 1000,
    y0: 1000,
    x1: 5000,
    y1: 1220,
  });
  assert.ok(along.ok, along.ok ? "" : along.error);
  // Meeting only the non-structural wall's top corner, it's still refused.
  assert.equal(
    drawWall(mixed, "imported", { x0: 1000, y0: -500, x1: 1500, y1: 0 }).ok,
    false,
  );

  // A plan saved before walls were blocks: an L sharing a node becomes two
  // blocks, as it looked, and making it blocks again changes nothing.
  const old: Doc = {
    ...blank,
    nodes: [
      { id: "a", x: 0, y: 50 },
      { id: "b", x: 1950, y: 50 },
      { id: "c", x: 1950, y: 1500 },
    ],
    walls: [
      { id: "w0", from: "a", to: "b", thickness: 100, origin: "imported" },
      { id: "w1", from: "b", to: "c", thickness: 100, origin: "imported" },
    ],
  };
  const made = separateBlocks(old);
  assert.deepEqual(material(made), material(old));
  assert.equal(docShapes(made).length, 2);
  assert.deepEqual(separateBlocks(made), made);
  assert.deepEqual(separateBlocks(l1), l1);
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
  step(drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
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
  step(drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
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

{
  // A partition from building wall to building wall can take a T anywhere
  // its two halves still build: the starters at both ends stretch.
  let doc = room();
  const wall = drawWall(doc, "user", { x0: 1950, y0: 100, x1: 2050, y1: 2900 });
  assert.ok(wall.ok, wall.ok ? "" : wall.error);
  doc = wall.doc;
  const p = partitionOf(doc);
  const run = p.runs[0];
  const t = addJointWall(
    doc,
    { shapeIndex: p.index, run, at: 1400, mode: "insert" },
    1,
    900,
    PANEL,
  );
  assert.ok(t.ok, t.ok ? "" : t.error);
  assert.equal(countPanels(t.doc)!.gapMm, 0);
  assert.equal(countPanels(t.doc)!.tJoints, 1);
}

{
  // A wall from a T joint on one ö.Wall across to another: both walls take a
  // joint, line up, and become one shape, in one step.
  let doc = room();
  for (const x of [1000, 3050]) {
    const w = drawWall(doc, "user", {
      x0: x - 50,
      y0: 100,
      x1: x + 50,
      y1: 1500,
    });
    assert.ok(w.ok, w.ok ? "" : w.error);
    doc = w.doc;
  }
  const shapes = docShapes(doc).filter((s) => s.group === "user:");
  assert.equal(shapes.length, 2);
  const first = docShapes(doc).findIndex((s) => s.group === "user:");
  const run = blocksIn(docShapes(doc)[first]).runs[0];
  const across = addJointWall(
    doc,
    { shapeIndex: first, run, at: 900, mode: "insert" },
    run.x1 < 2000 ? 1 : -1,
    1950,
    PANEL,
  );
  assert.ok(across.ok, across.ok ? "" : across.error);
  assert.equal(
    docShapes(across.doc).filter((s) => s.group === "user:").length,
    1,
    "the two walls are one shape",
  );
  assert.equal(countPanels(across.doc)!.tJoints, 2);
  assert.equal(countPanels(across.doc)!.gapMm, 0);
  // Stopping short of the far wall is still an ordinary T on the first one.
  const short = addJointWall(
    doc,
    { shapeIndex: first, run, at: 900, mode: "insert" },
    run.x1 < 2000 ? 1 : -1,
    1800,
    PANEL,
  );
  assert.ok(short.ok, short.ok ? "" : short.error);
  assert.equal(countPanels(short.doc)!.tJoints, 1);
}

{
  // A run with other ö.Walls at both ends has no starter to take up a joint.
  let doc = room();
  const take = (op: ReturnType<typeof drawWall>) => {
    assert.ok(op.ok, op.ok ? "" : op.error);
    doc = op.doc;
  };
  take(drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
  let p = partitionOf(doc);
  take(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: p.runs[0], at: 1600, mode: "insert" },
      1,
      1200,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  const foot = p.runs.find((r) => r.y0 === 1600)!;
  take(
    addJointWall(
      doc,
      { shapeIndex: p.index, run: foot, at: foot.x1, mode: "insert" },
      -1,
      900,
      PANEL,
    ),
  );
  p = partitionOf(doc);
  const middle = p.runs.find((r) => r.y0 === 1600)!;
  const refused = addJointWall(
    doc,
    { shapeIndex: p.index, run: middle, at: 2100, mode: "insert" },
    1,
    600,
    PANEL,
  );
  assert.ok(!refused.ok);
  assert.match(refused.error, /bounded by other ö\.Walls/);
}

{
  // On a traced plan a drawing unit is many mm, so the shared tolerance would
  // let a joint sit several mm into a wall. A run stopping 67-74 mm short of
  // a building wall can't take a 75 mm joint or cap past that end.
  const mpu = 0.017285; // the 2-room template's scale
  const u = (mm: number) => mm / 1000 / mpu;
  const traced = (): Doc => {
    const d = room();
    return {
      ...d,
      scale: { metresPerUnit: mpu, source: "user" },
      nodes: d.nodes.map((n) => ({ ...n, x: u(n.x), y: u(n.y) })),
      walls: d.walls.map((w) => ({ ...w, thickness: u(w.thickness) })),
    };
  };
  for (const [shortMm, fits] of [
    [70, false],
    [74, false],
    [76, true],
  ] as const) {
    const y0 = u(100 + shortMm);
    const drawn = drawWall(traced(), "user", {
      x0: u(1500),
      y0,
      x1: u(1575),
      y1: y0 + u(1500),
    });
    assert.ok(drawn.ok, drawn.ok ? "" : drawn.error);
    const p = partitionOf(drawn.doc);
    const spot = {
      shapeIndex: p.index,
      run: p.runs[0],
      at: y0,
      mode: "insert" as const,
    };
    const joint = addJointWall(drawn.doc, spot, 1, u(600), u(PANEL));
    const cap = addCap(drawn.doc, { ...spot, cap: true }, u(PANEL));
    assert.equal(joint.ok, fits, `joint ${shortMm} mm short`);
    assert.equal(cap.ok, fits, `cap ${shortMm} mm short`);
  }
}

{
  // A wall from a joint across to a free-standing ö.Wall: the far wall takes
  // its joint where the wall lands. Off its panel steps, its panels either
  // side wouldn't be whole, so that's refused; lined up, it joins.
  for (const [farTop, joins] of [
    [200, false],
    [250, true],
  ] as const) {
    let doc = room();
    for (const [x, y0, y1] of [
      [1000, 100, 1600],
      [2425, farTop, farTop + 1500],
    ]) {
      const op = drawWall(doc, "user", { x0: x, y0, x1: x + 75, y1 });
      assert.ok(op.ok, op.ok ? "" : op.error);
      doc = op.doc;
    }
    const shapes = docShapes(doc);
    const index = shapes.findIndex(
      (s) => s.group === "user:" && s.pieces.some((r) => r.x0 === 1000),
    );
    const run = blocksOf(shapes[index].pieces).runs[0];
    const op = addJointWall(
      doc,
      { shapeIndex: index, run, at: 400, mode: "insert" },
      1,
      1350,
      PANEL,
    );
    assert.equal(op.ok, joins, `far wall from y ${farTop}`);
    if (op.ok) assert.equal(countPanels(op.doc)!.gapMm, 0);
    else assert.match(op.error, /keep its panels whole/);
  }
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
  step(drawWall(doc, "user", { x0: 1450, y0: 100, x1: 1550, y1: 1600 }));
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

// A wall out of a free end's + brings its end cap with it, as one change.
{
  const doc = room();
  const drawn = drawWall(doc, "user", {
    x0: 1450,
    y0: 100,
    x1: 1550,
    y1: 1600,
  });
  assert.ok(drawn.ok);
  const shapes = docShapes(drawn.doc);
  const index = shapes.findIndex((x) => x.group === "user:");
  const spot = {
    shapeIndex: index,
    run: blocksIn(shapes[index]).runs[0],
    at: 1600,
    mode: "insert" as const,
    cap: true,
  };
  const out = { axis: "x" as const, side: 1 as const };
  const walled = addCapWall(drawn.doc, spot, out, 900, PANEL);
  assert.ok(walled.ok, walled.ok ? "" : walled.error);
  const part = blocksIn(
    docShapes(walled.doc).find((x) => x.group === "user:")!,
  );
  // The cap is now the corner joint, with the new run leaving its side.
  assert.equal(part.runs.length, 2);
  assert.deepEqual(part.joints, [{ x0: 1450, x1: 1550, y0: 1600, y1: 1700 }]);
  assert.equal(countPanels(walled.doc)!.gapMm, 0);
  // In the editor it is one undo step, taking cap and wall back together.
  const placed = reducer(
    { ...initialState, phase: "edit", doc: drawn.doc },
    { type: "cap-wall", spot, out, length: 900 },
  );
  assert.equal(placed.past.length, 1);
  assert.equal(reducer(placed, { type: "undo" }).doc, drawn.doc);
  // Too short a wall: refused, and the doc as it was (no cap left behind).
  const short = addCapWall(drawn.doc, spot, out, 100, PANEL);
  assert.equal(short.ok, false);
  assert.equal(blocksIn(docShapes(drawn.doc)[index]).caps.length, 0);
}

// An ö.Wall drawn from a building wall to end on another ö.Wall's side
// becomes a T joint on that wall: the same joint the + makes.
{
  const base = room();
  const across = drawWall(base, "user", {
    x0: 100,
    y0: 1500,
    x1: 2500,
    y1: 1600,
  });
  assert.ok(across.ok, across.ok ? "" : across.error);
  const shapes = docShapes(across.doc);
  const index = shapes.findIndex((x) => x.group === "user:");
  const runs = blocksIn(shapes[index]).runs;
  // Drawn down from the top wall's face to the run's face.
  const drawn = { x0: 1000, y0: 100, x1: 1100, y1: 1500 };
  // Refused as a plain wall: it would touch another ö.Wall.
  const plain = drawWall(across.doc, "user", drawn);
  assert.ok(!plain.ok && plain.error === JOIN_ONLY);
  const hit = landing(drawn, runs);
  assert.ok(hit && hit.side === -1);
  const spot = {
    shapeIndex: index,
    run: hit.run,
    at: 1000,
    mode: "insert" as const,
  };
  const t = addJointWall(across.doc, spot, hit.side, 1400, PANEL);
  assert.ok(t.ok, t.ok ? "" : t.error);
  const after = blocksIn(docShapes(t.doc).find((x) => x.group === "user:")!);
  assert.equal(after.runs.length, 3);
  assert.deepEqual(after.joints, [{ x0: 1000, x1: 1100, y0: 1500, y1: 1600 }]);
  assert.equal(countPanels(t.doc)!.gapMm, 0);
}
