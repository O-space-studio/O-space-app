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
> = {};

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
 * A copy of `model` stretched to fill `target` (its box, in the piece's
 * own frame) and standing on its floor. Each side scales on its own, so a
 * resized piece's model resizes the same way.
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
  fitted.scale.set(size.x / ownSize.x, size.y / ownSize.y, size.z / ownSize.z);
  // Move its box's centre to the target's.
  const from = own.getCenter(new THREE.Vector3()).multiply(fitted.scale);
  fitted.position.copy(target.getCenter(new THREE.Vector3())).sub(from);
  return fitted;
}
