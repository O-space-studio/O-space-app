// Run from the repo root:
// npm test -- walkPhotos
import assert from "node:assert/strict";
import {
  compareWith,
  pickVersion,
  realFiles,
  versionFile,
  versionMaking,
  versionsOf,
  type WalkPhoto,
} from "./useWalkPhotos";

const jpeg = (s: string) => `data:image/jpeg;base64,${s}`;
const photo: WalkPhoto = {
  id: 1,
  shot: jpeg("shot"),
  finishes: [],
  pose: { position: [0, 1.6, 0], quaternion: [0, 0, 0, 1] },
  lighting: "day",
  looks: [
    {
      lookId: "warm-oak",
      name: "Warm Oak",
      shot: jpeg("a"),
      finishes: [],
      real: jpeg("A"),
    },
    {
      lookId: "sage",
      name: "Sage & Stone",
      shot: jpeg("b"),
      finishes: [],
      making: true,
    },
  ],
};

// The 3D shot first, then each look: realistic if made, else its 3D shot.
assert.deepEqual(
  versionsOf(photo).map((v) => [v.key, v.label, v.url]),
  [
    ["3d", "3D view", jpeg("shot")],
    ["warm-oak", "Warm Oak", jpeg("A")],
    ["sage", "Sage & Stone (3D)", jpeg("b")],
  ],
);

// No realistic version yet: "real" falls back to the 3D shot; once made, it's picked.
assert.equal(pickVersion(photo, "real").key, "3d");
assert.equal(pickVersion({ ...photo, real: jpeg("R") }, "real").key, "real");
assert.equal(pickVersion(photo, "sage").key, "sage");
assert.equal(pickVersion(photo, "gone").key, "3d");

assert.equal(versionMaking(photo, "sage"), true);
assert.equal(versionMaking(photo, "warm-oak"), false);
assert.equal(versionMaking({ ...photo, making: true }, "3d"), true);

// File names say which photo and which version.
assert.equal(versionFile(versionsOf(photo)[0], 2).name, "o-space-photo-2.jpg");
assert.equal(
  versionFile(versionsOf(photo)[1], 2).name,
  "o-space-photo-2-warm-oak.jpg",
);

// Download all: every realistic image, not 3D shots or looks still making.
assert.deepEqual(
  realFiles([{ ...photo, real: jpeg("R") }]).map((f) => f.name),
  ["o-space-photo-1-realistic.jpg", "o-space-photo-1-warm-oak.jpg"],
);

// Comparing: with another version that's there; not with itself or a gone one.
const [shot3d] = versionsOf(photo);
assert.equal(compareWith(photo, shot3d, "sage")?.key, "sage");
assert.equal(compareWith(photo, shot3d, "3d"), null);
assert.equal(compareWith(photo, shot3d, "gone"), null);
assert.equal(compareWith(photo, shot3d, null), null);

console.log("walkPhotos: all checks passed");
