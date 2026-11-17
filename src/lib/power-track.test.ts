// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/lib/power-track.test.ts
import assert from "node:assert/strict";
import type { Socket } from "@/lib/schema";
import { packTracks } from "./power-track";

// 1 unit = 1 mm.
const m = 0.001;
const s = (
  id: string,
  x: number,
  y: number,
  facing: Socket["facing"] = "south",
  heightM = 0.3,
  type: Socket["type"] = "3-pin",
): Socket => ({ id, type, x, y, facing, heightM });

assert.deepEqual(packTracks([], m), []);

// Two sockets 400 mm apart on one face share a track, centred between them.
let t = packTracks([s("a", 1000, 0), s("b", 1400, 0)], m);
assert.equal(t.length, 1);
assert.deepEqual(t[0].socketIds, ["a", "b"]);
assert.equal(t[0].from, 900);
assert.equal(t[0].to, 1500);

// 700 mm apart: too far for one 600 mm track.
t = packTracks([s("a", 1000, 0), s("b", 1700, 0)], m);
assert.equal(t.length, 2);

// Three in a row: the first two share, the third starts a new track.
t = packTracks([s("c", 1900, 0), s("a", 1000, 0), s("b", 1500, 0)], m);
assert.deepEqual(
  t.map((x) => x.socketIds),
  [["a", "b"], ["c"]],
);

// Same spot but different faces, heights or walls: separate tracks.
assert.equal(
  packTracks([s("a", 1000, 0, "south"), s("b", 1000, 0, "north")], m).length,
  2,
);
assert.equal(
  packTracks([s("a", 1000, 0, "south", 0.3), s("b", 1100, 0, "south", 1.1)], m)
    .length,
  2,
);
assert.equal(packTracks([s("a", 1000, 0), s("b", 1100, 3000)], m).length, 2);

// East/west faces run along y.
t = packTracks([s("a", 500, 1000, "east"), s("b", 500, 1300, "east")], m);
assert.equal(t.length, 1);
assert.equal(t[0].at, 500);

console.log("power-track ok");
