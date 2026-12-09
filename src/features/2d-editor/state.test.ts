// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/state.test.ts
//
// Correcting the flat's own walls after the plan is confirmed.
import assert from "node:assert/strict";
import type { Surface } from "@/lib/schema";
import draft from "@/lib/schema/samples/draft-2room-flexi.json";
import layout from "@/lib/schema/samples/layout-2room-flexi.json";
import { FloorplanDraft, Layout } from "@/lib/schema";
import { doorSwing, hitTest } from "./geometry";
import { openingsMode } from "./openings";
import { docToLayout, initialState, reducer, type EditorState } from "./state";

const run = (state: EditorState, ...actions: Parameters<typeof reducer>[1][]) =>
  actions.reduce(reducer, state);

let s = run(initialState, {
  type: "load-layout",
  layout: Layout.parse({ ...layout, ceilingHeightM: 2.6 }),
});
assert.equal(s.phase, "edit");

// A panel wall of the user's own, across the living room.
s = run(s, {
  type: "add-wall",
  origin: "user",
  from: { x: 437, y: 600 },
  to: { x: 590, y: 600 },
  thickness: 8,
});
assert.equal(s.error, null);
const panel = s.doc.walls.find((w) => w.origin === "user")!;
assert.ok(panel, "panel wall added");

// Confirmed: the flat's walls are frozen.
const frozen = run(s, { type: "slide-wall", id: "w2", shift: 5 });
assert.ok(frozen.error, "imported wall can't move while confirmed");

// What a wall is built as (whether it can be hacked) is part of the plan:
// it can't be changed while the plan is confirmed...
assert.ok(
  run(s, { type: "set-wall-kind", id: "w2", kind: "non-structural" }).error,
);

// Reopened: they can be corrected; the panel wall stays a panel wall.
s = run(s, { type: "reopen" });
assert.equal(s.phase, "review");

// ...but can while fixing the flat's walls.
s = run(s, { type: "set-wall-kind", id: "w2", kind: "non-structural" });
assert.equal(s.error, null);
assert.equal(s.doc.walls.find((w) => w.id === "w2")?.kind, "non-structural");
s = run(s, { type: "slide-wall", id: "w2", shift: 5 });
assert.equal(s.error, null, "imported wall moves while fixing");
const before = s.doc.walls.length;
s = run(s, {
  type: "add-wall",
  origin: "imported",
  from: { x: 284, y: 560 },
  to: { x: 380, y: 560 },
  thickness: 14,
});
assert.equal(s.error, null);
const added = s.doc.walls.slice(before).find((w) => w.thickness === 14);
assert.equal(
  added?.origin,
  "imported",
  "walls drawn while fixing are the flat's",
);

// Done: frozen again, with the height and the panel wall kept.
s = run(s, { type: "confirm" });
assert.equal(s.phase, "edit");
assert.equal(s.reopened, false);
assert.equal(s.doc.ceilingHeightM, 2.6);
assert.equal(
  s.doc.walls.find((w) => w.id === panel.id)?.origin,
  "user",
  "panel wall is still the user's",
);
assert.equal(s.past.length, 0, "can't undo back into fixing");
// w2 is non-structural now, which may be changed in a confirmed plan; the
// rest of the flat's walls, and what any of them is built as, may not.
assert.ok(run(s, { type: "slide-wall", id: "w1", shift: 5 }).error);
assert.ok(
  run(s, { type: "set-wall-kind", id: "w2", kind: "structural" }).error,
);

// A flat wall's thickness can only change while checking the plan...
assert.ok(
  run(s, { type: "set-wall-thickness", id: "w2", thickness: 12 }).error,
  "thickness locked once confirmed",
);
// ...and going back to check it unlocks it again. Partitions keep theirs.
const thick = run(
  s,
  { type: "reopen" },
  { type: "set-wall-thickness", id: "w2", thickness: 12 },
  { type: "set-wall-thickness", id: panel.id, thickness: 12 },
);
assert.equal(thick.error, null);
assert.equal(thick.doc.walls.find((w) => w.id === "w2")?.thickness, 12);
assert.equal(
  thick.doc.walls.find((w) => w.id === panel.id)?.thickness,
  panel.thickness,
  "partition thickness is set",
);

// A door flips which end it hangs from, and which side it swings into,
// even one from the plan, and the flips are saved with the layout.
const door = s.doc.openings.find((o) => o.type === "door")!;
const flipped = run(
  s,
  { type: "flip-door", id: door.id, flip: "hinge" },
  { type: "flip-door", id: door.id, flip: "swing" },
);
assert.equal(flipped.error, null);
const after = flipped.doc.openings.find((o) => o.id === door.id)!;
assert.equal(after.hinge, door.hinge === "end" ? "start" : "end");
assert.equal(after.swing, door.swing === "back" ? "front" : "back");
assert.equal(
  run(flipped, {
    type: "flip-door",
    id: door.id,
    flip: "hinge",
  }).doc.openings.find((o) => o.id === door.id)?.hinge,
  door.hinge === "end" ? "end" : "start",
  "flipping twice puts it back",
);

// A door is clickable over the whole quarter circle it sweeps, on the side
// it opens into, and the other side once it's flipped.
{
  const swing = doorSwing(s.doc, door)!;
  const into = (side: number) => ({
    x:
      swing.hinge.x +
      ((swing.free.x - swing.hinge.x) / swing.width) * swing.width * 0.4 +
      side * swing.n.x * swing.width * 0.4,
    y:
      swing.hinge.y +
      ((swing.free.y - swing.hinge.y) / swing.width) * swing.width * 0.4 +
      side * swing.n.y * swing.width * 0.4,
  });
  assert.deepEqual(hitTest(s.doc, into(1), 1), {
    kind: "opening",
    id: door.id,
  });
  assert.notDeepEqual(
    hitTest(s.doc, into(-1), 1),
    { kind: "opening", id: door.id },
    "not on the side it doesn't open into",
  );
  const other = run(s, { type: "flip-door", id: door.id, flip: "swing" });
  assert.deepEqual(hitTest(other.doc, into(-1), 1), {
    kind: "opening",
    id: door.id,
  });
}

// A window stretches between two points along its wall, from either end.
{
  const win = s.doc.openings.find((o) => o.type === "window")!;
  const open = run(s, { type: "reopen" });
  const narrower = run(open, {
    type: "resize-opening",
    id: win.id,
    from: win.offset + win.width,
    to: win.offset + win.width / 2,
  });
  assert.equal(narrower.error, null);
  const after = narrower.doc.openings.find((o) => o.id === win.id)!;
  assert.ok(Math.abs(after.width - win.width / 2) < 1e-6, "half as wide");
  assert.ok(
    Math.abs(after.offset + after.width - (win.offset + win.width)) < 1e-6,
    "the end not dragged stays put",
  );
}

// A blank plan walks every part: its sizes first, then its own walls drawn
// on Walls, which lock like a read plan's once confirmed.
{
  const blank = run(initialState, { type: "new-blank" });
  assert.equal(blank.phase, "review");
  assert.ok(blank.blank && blank.checkSizes, "sizes to look over first");
  const walled = run(
    blank,
    { type: "set-height", metres: 2.6 },
    { type: "sizes-checked" },
    {
      type: "add-wall",
      origin: "imported",
      from: { x: 0, y: 0 },
      to: { x: 400, y: 0 },
      thickness: 8,
    },
  );
  assert.equal(walled.error, null);
  assert.equal(walled.doc.walls[0].origin, "imported", "the flat's own wall");
  assert.equal(run(walled, { type: "confirm" }).phase, "edit");
}

// A template measured again can go back to its own size.
{
  const picked = run(initialState, {
    type: "load-layout",
    layout: Layout.parse({ ...layout, ceilingHeightM: 2.6 }),
    template: true,
  });
  const own = picked.doc.scale;
  assert.ok(picked.standardScale, "keeps the template's size");
  const measured = run(picked, {
    type: "set-scale",
    scale: { metresPerUnit: 0.02, source: "user" },
  });
  assert.notEqual(measured.doc.scale, own);
  assert.deepEqual(
    run(measured, { type: "use-standard-scale" }).doc.scale,
    own,
  );
}

// Reopen does nothing before a plan is confirmed.
assert.equal(run(initialState, { type: "reopen" }).phase, "empty");

// Removing all finishes is one undo step, and does nothing without any.
{
  const finished = {
    ...initialState,
    doc: {
      ...initialState.doc,
      surfaces: [{ id: "s1" }, { id: "s2" }] as unknown as Surface[],
    },
  };
  const cleared = run(finished, { type: "clear-finishes" });
  assert.deepEqual(cleared.doc.surfaces, []);
  assert.equal(run(cleared, { type: "undo" }).doc.surfaces.length, 2);
  assert.equal(run(cleared, { type: "clear-finishes" }), cleared);
}

// Doors and windows all at once: one undo step, and Auto clears hand settings.
{
  const set = (o: EditorState) => o.doc.openings.map((x) => x.open);
  const start = run(initialState, {
    type: "load-layout",
    layout: Layout.parse({ ...layout, ceilingHeightM: 2.6 }),
  });
  const [first] = start.doc.openings;
  const byHand = run(start, {
    type: "set-opening-open",
    id: first.id,
    open: 0,
  });
  assert.equal(openingsMode(start.doc), "auto");
  assert.equal(openingsMode(byHand.doc), "custom");
  const shut = run(byHand, { type: "set-all-openings", open: 0 });
  assert.equal(openingsMode(shut.doc), "closed");
  assert.deepEqual(set(run(shut, { type: "undo" })), set(byHand));
  const opened = run(shut, { type: "set-all-openings", open: 1 });
  assert.equal(openingsMode(opened.doc), "open");
  const auto = run(opened, { type: "set-all-openings", open: null });
  assert.equal(openingsMode(auto.doc), "auto");
  assert.equal(run(auto, { type: "set-all-openings", open: null }), auto);
}

// Ceiling lights: placed, retoned, saved with the plan, replaced all at
// once by auto-placing, each one undo step.
{
  const lit = run(
    s,
    {
      type: "place-light",
      light: { type: "downlight", x: 100, y: 100, tone: "warm" },
    },
    {
      type: "place-light",
      light: { type: "pendant", x: 200, y: 100, tone: "warm" },
    },
  );
  assert.deepEqual(
    lit.doc.lights?.map((l) => l.id),
    ["l1", "l2"],
  );
  const cool = run(lit, {
    type: "set-light",
    id: "l2",
    change: { tone: "cool" },
  });
  assert.equal(cool.doc.lights?.[1].tone, "cool");
  const saved = Layout.parse(JSON.parse(JSON.stringify(docToLayout(cool.doc))));
  assert.deepEqual(saved.lights, cool.doc.lights, "saved with the plan");
  const auto = run(cool, {
    type: "set-lights",
    lights: [{ type: "downlight", x: 5, y: 5, tone: "warm-white" }],
  });
  assert.equal(auto.doc.lights?.length, 1);
  assert.equal(run(auto, { type: "undo" }).doc.lights?.length, 2);
  const gone = run(cool, { type: "delete-light", id: "l1" });
  assert.deepEqual(
    gone.doc.lights?.map((l) => l.id),
    ["l2"],
  );
  // Plans saved before lights load with none.
  assert.deepEqual(Layout.parse({ ...layout }).lights, []);
}

// ö.Walls drawn while the flat's walls are checked stay ö.Walls, with their
// doors, when the plan is first confirmed.
{
  const checking = run(
    initialState,
    { type: "load-draft", draft: FloorplanDraft.parse(draft) },
    { type: "set-height", metres: 2.6 },
    { type: "sizes-checked" },
    {
      type: "add-wall",
      origin: "user",
      from: { x: 437, y: 600 },
      to: { x: 590, y: 600 },
      thickness: 8,
    },
  );
  assert.equal(checking.error, null);
  assert.equal(checking.phase, "review");
  const mine = checking.doc.walls.find((w) => w.origin === "user")!;
  const withDoor = run(checking, {
    type: "add-opening",
    wallId: mine.id,
    openingType: "door",
    centre: 76,
    width: 40,
  });
  assert.equal(withDoor.error, null);
  const door = withDoor.doc.openings.find((o) => o.wallId === mine.id)!;
  assert.equal(door.origin, "user", "a door in an ö.Wall is the ö.Wall's");
  const confirmed = run(withDoor, { type: "confirm" });
  assert.equal(confirmed.error, null);
  assert.equal(confirmed.phase, "edit");
  const kept = confirmed.doc.walls.find((w) => w.id === mine.id)!;
  assert.equal(kept.origin, "user", "still an ö.Wall");
  assert.equal(kept.confidence, undefined);
  assert.deepEqual(
    confirmed.doc.openings.find((o) => o.id === door.id),
    withDoor.doc.openings.find((o) => o.id === door.id),
  );
  // The flat's own walls are still the flat's, and lose their confidence.
  const flat = confirmed.doc.walls.filter((w) => w.origin === "imported");
  assert.equal(flat.length, checking.doc.walls.length - 1);
  assert.ok(flat.every((w) => w.confidence === undefined));
}

console.log("state ok");
