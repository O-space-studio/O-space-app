// Run from the repo root:
// npm test -- wallDraft
import assert from "node:assert/strict";
import type { Face } from "./outline";
import {
  boxSide,
  landing,
  lineEnd,
  separated,
  sideToward,
  startAcrossWall,
  startPastWall,
} from "./wallDraft";

const face = (axis: "x" | "y", at: number, from: number, to: number): Face => ({
  a: axis === "x" ? { x: at, y: from } : { x: from, y: at },
  b: axis === "x" ? { x: at, y: to } : { x: to, y: at },
  axis,
  at,
  from,
  to,
  out: axis === "x" ? { x: -1, y: 0 } : { x: 0, y: -1 },
});

const from = { x: 0, y: 0 };
// A wall's face across x = 1000, from y = -500 to 500, with a corner at its top.
const wallFace = face("x", 1000, -500, 500);
const base = { corners: [], faces: [wallFace], snapR: 20, step: 10 };

// Along whichever axis the cursor is further; whole steps when nothing is near.
let line = lineEnd(from, { x: 403, y: 50 }, base);
assert.equal(line.along, "x");
assert.equal(line.dir, 1);
assert.equal(line.length, 400);
assert.equal(line.snap, "none");
assert.deepEqual(line.end, { x: 400, y: 0 });
line = lineEnd(from, { x: 30, y: -604 }, base);
assert.equal(line.along, "y");
assert.equal(line.dir, -1);
assert.equal(line.length, 600);
assert.deepEqual(line.end, { x: 0, y: -600 });

// Near a face it runs into: to the face, not the step.
line = lineEnd(from, { x: 987, y: 4 }, base);
assert.equal(line.snap, "face");
assert.equal(line.length, 1000);
// Out of reach: plain rounding.
assert.equal(lineEnd(from, { x: 975, y: 0 }, base).snap, "none");
// A face it doesn't run into (the line passes beside it) doesn't pull.
assert.equal(
  lineEnd(
    from,
    { x: 995, y: 0 },
    { ...base, faces: [face("x", 1000, 100, 500)] },
  ).snap,
  "none",
);

// A corner with no wall in the way is snapped to as it is.
line = lineEnd(
  from,
  { x: 400, y: 0 },
  { ...base, faces: [], corners: [{ x: 412, y: 5 }] },
);
assert.equal(line.snap, "corner");
assert.equal(line.length, 412);

// A wall 100 thick, from x = 1000 to 1100: its near face, its far face and
// either far corner all end the line at the near face, so it joins there.
const thick = [
  { ...face("x", 1000, -500, 500) },
  { ...face("x", 1100, -500, 500), out: { x: 1, y: 0 } },
];
const farCorners = [
  { x: 1100, y: 500 },
  { x: 1100, y: -500 },
];
const wall = { ...base, faces: thick, corners: farCorners };
for (const x of [985, 1005, 1095, 1105]) {
  line = lineEnd(from, { x, y: 4 }, wall);
  assert.equal(line.length, 1000, `cursor at ${x}`);
  assert.equal(line.snap, "face");
}
// The far corner, snapped to from the side, still comes back to the near face.
line = lineEnd(from, { x: 1100, y: 480 }, wall);
assert.equal(line.length, 1000);
// Inside the body, away from both faces: still the near face.
line = lineEnd(from, { x: 1050, y: 0 }, { ...wall, snapR: 20 });
assert.equal(line.length, 1000);
// Past the wall and out of reach, or short of it: no snap, no clamp.
line = lineEnd(from, { x: 1203, y: 0 }, wall);
assert.equal(line.snap, "none");
assert.equal(line.length, 1200);
assert.equal(lineEnd(from, { x: 903, y: 0 }, wall).length, 900);
// Heading away from the wall: it's behind the start, so nothing to meet.
assert.equal(lineEnd(from, { x: -400, y: 0 }, wall).length, 400);
// Typed lengths stay exact, toward the cursor.
line = lineEnd(from, { x: -999, y: 0 }, { ...base, typed: 1234 });
assert.equal(line.length, 1234);
assert.equal(line.snap, "none");
assert.deepEqual(line.end, { x: -1234, y: 0 });

// Thickness: the side the cursor is on, flipping with it.
const run = { along: "x" as const, dir: 1 as const, length: 2000 };
const box = { faces: [], snapR: 20, step: 10, min: 50 };
assert.deepEqual(boxSide(from, run, { x: 500, y: 118 }, box), {
  axis: "y",
  sign: 1,
  thickness: 120,
});
assert.equal(boxSide(from, run, { x: 500, y: -118 }, box).sign, -1);
// Never under the minimum, even on the line.
assert.equal(boxSide(from, run, { x: 500, y: 0 }, box).thickness, 50);
// Lines up with a parallel face beside it, on the cursor's side only.
const beside = { ...box, faces: [face("y", 230, 1500, 3000)] };
assert.equal(boxSide(from, run, { x: 0, y: 221 }, beside).thickness, 230);
assert.equal(boxSide(from, run, { x: 0, y: -221 }, beside).thickness, 220);
// A face past the line's end doesn't count.
const past = { ...box, faces: [face("y", 230, 2500, 3000)] };
assert.equal(boxSide(from, run, { x: 0, y: 221 }, past).thickness, 220);
// A wall alongside, 100 thick from y = 230 to 330: snapping to its far face
// (or from inside it) ends the box at the near face.
const slab = {
  ...box,
  faces: [
    face("y", 230, 0, 2000),
    { ...face("y", 330, 0, 2000), out: { x: 0, y: 1 } },
  ],
};
for (const y of [225, 300, 328, 335]) {
  assert.equal(boxSide(from, run, { x: 500, y }, slab).thickness, 230, `${y}`);
}
// Out of reach of both faces, past the wall: as far as the cursor says.
assert.equal(boxSide(from, run, { x: 500, y: 400 }, slab).thickness, 400);

// Drawing the wrong way: a line down the end of a wall, from its corner, and
// a box turned back over that wall. The start moves to where the wall ends.
{
  const wall = { x0: 0, y0: 0, x1: 2000, y1: 100 };
  const down = { x: 0, y: 1500 };
  const over = { x0: 0, y0: 0, x1: 100, y1: 1500 };
  assert.deepEqual(startPastWall({ x: 0, y: 0 }, down, over, [wall], 50), {
    x: 0,
    y: 100,
  });
  // Up from the bottom corner works the same way round.
  assert.deepEqual(
    startPastWall(
      { x: 0, y: 100 },
      { x: 0, y: -1400 },
      {
        x0: 0,
        y0: -1400,
        x1: 100,
        y1: 100,
      },
      [wall],
      50,
    ),
    { x: 0, y: 0 },
  );
  // The box clear of the wall: nothing to fix.
  const clear = { x0: -100, y0: 0, x1: 0, y1: 1500 };
  assert.equal(startPastWall({ x: 0, y: 0 }, down, clear, [wall], 50), null);
  // A wall in the way further along isn't the one it starts on.
  const ahead = { x0: -500, y0: 800, x1: 500, y1: 900 };
  const start = { x: 0, y: 200 };
  const box = { x0: 0, y0: 200, x1: 100, y1: 1500 };
  assert.equal(startPastWall(start, down, box, [wall, ahead], 50), null);
  // Nothing left of the line past the wall.
  assert.equal(
    startPastWall(
      { x: 0, y: 0 },
      { x: 0, y: 120 },
      {
        x0: 0,
        y0: 0,
        x1: 100,
        y1: 120,
      },
      [wall],
      50,
    ),
    null,
  );
  // An ö.Wall started on the wall's top face, partway along, heading down
  // into it: its box out to the cursor. The start goes to the bottom face.
  assert.deepEqual(
    startPastWall(
      { x: 1000, y: 0 },
      { x: 1000, y: 1500 },
      { x0: 1000, y0: 0, x1: 1075, y1: 1500 },
      [wall],
      50,
    ),
    { x: 1000, y: 100 },
  );
  // Pointed away from the wall, it's drawn as it is.
  assert.equal(
    startPastWall(
      { x: 1000, y: 0 },
      { x: 1000, y: -1500 },
      { x0: 1000, y0: -1500, x1: 1075, y1: 0 },
      [wall],
      50,
    ),
    null,
  );
}

// Pulling across the wall a line starts on: the start goes to the far face.
{
  const wall = { x0: 1000, y0: -500, x1: 1100, y1: 500 };
  const right = { x: 1100, y: 0 };
  // From the right face, the cursor pulled left past the wall.
  assert.deepEqual(startAcrossWall(right, { x: 900, y: 0 }, [wall], 50), {
    x: 1000,
    y: 0,
  });
  // And back: from the left face, pulled right past it.
  assert.deepEqual(
    startAcrossWall({ x: 1000, y: 0 }, { x: 1200, y: 0 }, [wall], 50),
    { x: 1100, y: 0 },
  );
  // Still in the wall, or not 50 clear of it: it stays where it was.
  assert.equal(startAcrossWall(right, { x: 1050, y: 0 }, [wall], 50), null);
  assert.equal(startAcrossWall(right, { x: 960, y: 0 }, [wall], 50), null);
  // Heading away from the wall: it's drawn as it is.
  assert.equal(startAcrossWall(right, { x: 1400, y: 0 }, [wall], 50), null);
  // Along a wall's face, or off its end: not into it.
  assert.equal(
    startAcrossWall({ x: 1100, y: 100 }, { x: 1100, y: 400 }, [wall], 50),
    null,
  );
  assert.equal(
    startAcrossWall({ x: 1050, y: 500 }, { x: 1050, y: 900 }, [wall], 50),
    null,
  );
  // Through a wall made of pieces in a row.
  const next = { x0: 1100, y0: -500, x1: 1200, y1: 500 };
  assert.deepEqual(
    startAcrossWall({ x: 1000, y: 0 }, { x: 1300, y: 0 }, [wall, next], 50),
    { x: 1200, y: 0 },
  );
}

// Markers that would overlap: only the one nearest the cursor is drawn.
{
  const a = { x: 0, y: 0 };
  const b = { x: 8, y: 0 };
  const far = { x: 100, y: 0 };
  assert.deepEqual(separated([a, b, far], null, 12), [a, far]);
  assert.deepEqual(separated([a, b, far], { x: 9, y: 0 }, 12), [b, far]);
  // Clear of each other: all drawn.
  assert.equal(separated([a, far], null, 12).length, 2);
}

// A corner joint open to the right and below: the wall leaves toward the
// cursor, whichever + was clicked.
{
  const joint = { x0: 100, y0: 100, x1: 200, y1: 200 };
  const open = [
    { axis: "x" as const, side: 1 as const },
    { axis: "y" as const, side: 1 as const },
  ];
  // Clicked on the bottom +, then pulled out to the right.
  assert.deepEqual(sideToward(open, joint, { x: 600, y: 160 }), open[0]);
  // Pointing down, and at the bottom + itself.
  assert.deepEqual(sideToward(open, joint, { x: 150, y: 500 }), open[1]);
  assert.deepEqual(sideToward(open, joint, { x: 150, y: 250 }), open[1]);
  // Left or up, where nothing is open: the nearest open side still wins.
  assert.ok(sideToward(open, joint, { x: -400, y: 150 }));
  assert.equal(sideToward([], joint, { x: 0, y: 0 }), undefined);
}

// A drawn wall landing on the side of another ö.Wall's run.
{
  const run = { x0: 0, y0: 1000, x1: 3000, y1: 1100 };
  // From below, across 100 wide: lands on the run's lower face.
  assert.deepEqual(landing({ x0: 1000, y0: 0, x1: 1100, y1: 1000 }, [run]), {
    run,
    at: { x: 1050, y: 1000 },
    side: -1,
  });
  // From above: its upper face.
  assert.deepEqual(landing({ x0: 1000, y0: 1100, x1: 1100, y1: 2000 }, [run]), {
    run,
    at: { x: 1050, y: 1100 },
    side: 1,
  });
  // Partly off the run's end: that's a corner, not a T.
  assert.equal(landing({ x0: 2950, y0: 0, x1: 3050, y1: 1000 }, [run]), null);
  // In line with the run, end to end: not a T.
  assert.equal(
    landing({ x0: 3000, y0: 1000, x1: 4000, y1: 1100 }, [run]),
    null,
  );
  // Short of it, or along it.
  assert.equal(landing({ x0: 1000, y0: 0, x1: 1100, y1: 900 }, [run]), null);
  assert.equal(landing({ x0: 0, y0: 1100, x1: 2000, y1: 1200 }, [run]), null);
}
