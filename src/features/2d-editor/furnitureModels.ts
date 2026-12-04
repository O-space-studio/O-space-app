import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { FurnitureType } from "@/lib/schema";

/**
 * Real 3D models for some furniture types (CC0, from Poly Haven: see
 * public/CREDITS.md), in place of the boxes. Types not listed stay boxes.
 * `turn`: quarter turns that make the model's front face +z, as a box
 * piece's does.
 */
export const MODELS: Partial<
  Record<FurnitureType, { url: string; turn?: number }>
> = {
  sofa: { url: "/models/sofa_02.glb" },
  armchair: { url: "/models/modern_arm_chair_01.glb" },
  "coffee-table": { url: "/models/modern_coffee_table_01.glb" },
  plant: { url: "/models/potted_plant_01.glb" },
  "tv-console": { url: "/models/modern_wooden_cabinet.glb" },
  sideboard: { url: "/models/modern_wooden_cabinet.glb" },
  "bedside-table": { url: "/models/side_table_01.glb" },
  desk: { url: "/models/metal_office_desk.glb" },
  // Its front faces +x.
  bookshelf: { url: "/models/wooden_display_shelves_01.glb", turn: 3 },
  stove: { url: "/models/electric_stove.glb" },
};

const models = new Map<string, THREE.Object3D | "loading" | "failed">();
const waiting = new Set<() => void>();

/** Call `then` each time another model has loaded. Returns the unsubscribe. */
export function onModelLoad(then: () => void) {
  waiting.add(then);
  return () => void waiting.delete(then);
}

/**
 * The type's model, to clone. Null when it has none, or it's still loading
 * (`onModelLoad` says when it arrives) or failed to load: draw the box.
 */
export function modelFor(type: FurnitureType): THREE.Object3D | null {
  const entry = MODELS[type];
  if (!entry) return null;
  const got = models.get(entry.url);
  if (got === "failed" || got === "loading") return null;
  if (got) return got;
  models.set(entry.url, "loading");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.loadAsync(entry.url).then(
    (gltf) => {
      const model = gltf.scene;
      model.rotation.y = ((entry.turn ?? 0) * Math.PI) / 2;
      models.set(entry.url, model);
      for (const then of waiting) then();
    },
    () => models.set(entry.url, "failed"),
  );
  return null;
}

/**
 * A copy of `model` stretched to cover `target`'s floor (the piece's box,
 * in its own frame) and standing on it. Its height scales by the mean of
 * the two, keeping the model's own proportions: the box's height can
 * include more (a stove's hood).
 */
export function fitModel(
  model: THREE.Object3D,
  target: THREE.Box3,
): THREE.Object3D {
  const inner = model.clone();
  const fitted = new THREE.Group();
  fitted.add(inner);
  fitted.updateMatrixWorld(true);
  const own = new THREE.Box3().setFromObject(fitted);
  const ownSize = own.getSize(new THREE.Vector3());
  const size = target.getSize(new THREE.Vector3());
  const sx = size.x / ownSize.x;
  const sz = size.z / ownSize.z;
  fitted.scale.set(sx, Math.sqrt(sx * sz), sz);
  // Its box's middle over the target's, its bottom on the target's floor.
  const mid = target.getCenter(new THREE.Vector3());
  const from = own.getCenter(new THREE.Vector3());
  from.y = own.min.y;
  fitted.position
    .set(mid.x, target.min.y, mid.z)
    .sub(from.multiply(fitted.scale));
  return fitted;
}
