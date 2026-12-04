// Run from the repo root:
// npm test -- furnitureModels
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as THREE from "three";
import { FurnitureType } from "@/lib/schema";
import { MODELS, fitModel } from "./furnitureModels";

/** The fitted copy's box, as it would stand. */
const boxOf = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
};
const near = (a: THREE.Vector3, b: THREE.Vector3, what: string) =>
  assert.ok(
    a.distanceTo(b) < 1e-9,
    `${what}: ${a.toArray()} vs ${b.toArray()}`,
  );

// A model off to one side and the wrong size covers the target's floor,
// standing on it, as tall as its footprint's mean stretch makes it.
{
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4));
  mesh.position.set(5, 3, -2);
  const model = new THREE.Group().add(mesh);
  const target = new THREE.Box3(
    new THREE.Vector3(-1.1, 0, -0.45),
    new THREE.Vector3(1.1, 0.8, 0.45),
  );
  const got = boxOf(fitModel(model, target));
  near(got.min, target.min, "min");
  const tall = 1 * Math.sqrt((2.2 / 2) * (0.9 / 4));
  near(got.max, new THREE.Vector3(1.1, tall, 0.45), "max");
  // The model itself is left as it was, for the next copy.
  assert.equal(mesh.position.x, 5);
}

// Turned a quarter, its long side goes along the target's.
{
  const model = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 3));
  model.rotation.y = Math.PI / 2;
  const target = new THREE.Box3(
    new THREE.Vector3(-1.5, 0, -0.5),
    new THREE.Vector3(1.5, 1, 0.5),
  );
  const fitted = fitModel(model, target);
  const got = boxOf(fitted);
  near(got.min, target.min, "turned min");
  near(got.max, target.max, "turned max");
  // Unstretched: it was already that shape once turned.
  near(fitted.scale, new THREE.Vector3(1, 1, 1), "scale");
}

// Every model is for a real furniture type, and its file is there.
for (const [type, entry] of Object.entries(MODELS)) {
  assert.ok(FurnitureType.options.includes(type as FurnitureType), type);
  assert.ok(existsSync(`public${entry.url}`), `public${entry.url}`);
}

console.log("furnitureModels: ok");
