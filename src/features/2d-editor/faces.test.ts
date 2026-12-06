// Run from the repo root: npm test -- faces
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces, surfaceSnapshot } from "./faces";
import { emptyDoc, type Doc, type EditorWall } from "./types";

// 1 unit = 1 mm. Each wall is its own block: a centreline down its middle,
// with nodes of its own, as the 2D editor saves drawn walls.
function blocks(
  ...rects: [number, number, number, number][]
): Pick<Doc, "nodes" | "walls"> {
  const nodes: Doc["nodes"] = [];
  const walls: EditorWall[] = [];
  rects.forEach(([x0, y0, x1, y1], i) => {
    const alongX = x1 - x0 >= y1 - y0;
    const [a, b] = alongX
      ? [
          { x: x0, y: (y0 + y1) / 2 },
          { x: x1, y: (y0 + y1) / 2 },
        ]
      : [
          { x: (x0 + x1) / 2, y: y0 },
          { x: (x0 + x1) / 2, y: y1 },
        ];
    nodes.push({ id: `a${i}`, ...a }, { id: `b${i}`, ...b });
    walls.push({
      id: `w${i}`,
      from: `a${i}`,
      to: `b${i}`,
      thickness: alongX ? y1 - y0 : x1 - x0,
      origin: "imported",
    });
  });
  return { nodes, walls };
}

const surfacesOf = (layout: Pick<Doc, "nodes" | "walls">) => {
  const doc: Doc = {
    ...emptyDoc,
    ...layout,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.4,
  };
  return computeSurfaces(doc, computeFaces(doc)).map((s) => ({
    facing: s.facing,
    at: s.at,
    from: s.from,
    to: s.to,
    parts: s.parts.map((p) => `${p.wall.id}:${p.side}`).sort(),
  }));
};

const find = (
  list: ReturnType<typeof surfacesOf>,
  facing: string,
  at: number,
) => list.filter((s) => s.facing === facing && Math.abs(s.at - at) < 1e-6);

// A wall standing on its own: both ends are surfaces too.
{
  const list = surfacesOf(blocks([0, 0, 3000, 100]));
  assert.equal(list.length, 4);
  assert.deepEqual(find(list, "west", 0), [
    { facing: "west", at: 0, from: 0, to: 100, parts: ["w0:start"] },
  ]);
  assert.deepEqual(find(list, "east", 3000), [
    { facing: "east", at: 3000, from: 0, to: 100, parts: ["w0:end"] },
  ]);
}

// An L of two blocks, the vertical one under the right end of the other.
// Round the outside, the end of the top block and the side of the other make
// one surface; round the inside, the top block's face stops at the other.
{
  const list = surfacesOf(blocks([0, 0, 3000, 100], [2900, 100, 3000, 2000]));
  assert.deepEqual(find(list, "east", 3000), [
    {
      facing: "east",
      at: 3000,
      from: 0,
      to: 2000,
      parts: ["w0:end", "w1:left"],
    },
  ]);
  assert.deepEqual(
    find(list, "south", 100).map((s) => [s.from, s.to]),
    [[0, 2900]],
  );
  // The vertical block's top end lies against the other: no surface there.
  assert.equal(
    list.some((s) => s.parts.includes("w1:start")),
    false,
  );
  // Six surfaces round an L: north, east, south (bottom end), west (inner),
  // south (inner), west (top block's end).
  assert.equal(list.length, 6);
}

// The same L drawn the other way: the top block stops short, the vertical
// one reaches the top. The outline, so the surfaces, are the same.
{
  const a = surfacesOf(blocks([0, 0, 3000, 100], [2900, 100, 3000, 2000]));
  const b = surfacesOf(blocks([0, 0, 2900, 100], [2900, 0, 3000, 2000]));
  const coords = (list: typeof a) =>
    list
      .map((s) => `${s.facing} ${s.at} ${s.from}-${s.to}`)
      .sort()
      .join("\n");
  assert.equal(coords(a), coords(b));
}

// A T drawn stem first, then a half on each side: the top is one surface
// over all three, and each side of the stem starts below the halves.
{
  const list = surfacesOf(
    blocks([1450, 0, 1550, 2000], [0, 0, 1450, 100], [1550, 0, 3000, 100]),
  );
  assert.deepEqual(
    find(list, "north", 0).map((s) => [s.from, s.to, s.parts.length]),
    [[0, 3000, 3]],
  );
  assert.deepEqual(
    find(list, "west", 1450).map((s) => [s.from, s.to]),
    [[100, 2000]],
  );
  // With the stem gone, the halves stay where they were: a gap between them.
  const halves = surfacesOf(blocks([0, 0, 1450, 100], [1550, 0, 3000, 100]));
  assert.deepEqual(
    find(halves, "north", 0).map((s) => [s.from, s.to]),
    [
      [0, 1450],
      [1550, 3000],
    ],
  );
}

// Two blocks side by side: the faces between them are no surfaces.
{
  const list = surfacesOf(blocks([0, 0, 3000, 100], [0, 100, 3000, 200]));
  assert.equal(find(list, "south", 100).length, 0);
  assert.equal(find(list, "north", 100).length, 0);
  assert.equal(
    find(list, "west", 0)[0].to - find(list, "west", 0)[0].from,
    200,
  );
}

// A wall's end carries none of its doors or windows.
{
  const layout = blocks([0, 0, 3000, 100], [2900, 100, 3000, 2000]);
  const doc: Doc = {
    ...emptyDoc,
    ...layout,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.4,
    openings: [
      {
        id: "o",
        wallId: "w0",
        type: "window",
        offset: 1000,
        width: 900,
        origin: "imported",
      },
    ],
  };
  const outside = computeSurfaces(doc, computeFaces(doc)).find(
    (s) => s.facing === "east",
  )!;
  assert.deepEqual(surfaceSnapshot(doc, outside)?.openings, []);
}

console.log("faces: ok");
