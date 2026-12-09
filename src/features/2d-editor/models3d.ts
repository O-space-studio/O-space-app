import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { FurnitureType } from "@/lib/schema";
import {
  deskChair,
  diningSeats,
  diningTop,
  type Part,
  type Seat,
} from "./furniture3d";

/**
 * Poly Haven models (CC0, see public/models/README.md), each served from
 * /models/<id>/<id>.gltf. `tint` names the material a piece's colour goes on,
 * and `base` is that material's texture's average colour (in linear light),
 * divided out so the piece comes out in the colour picked.
 */
const MODELS: Record<string, { tint: string; base: string }> = {
  Sofa_01: { tint: "Sofa_01", base: "#80766d" },
  modern_coffee_table_01: { tint: "modern_coffee_table_01", base: "#8b6b4c" },
  potted_plant_02: { tint: "potted_plant_02_pot", base: "#a86c49" },
  // The frame: the cushion's texture is near black, too dark to tint.
  modern_arm_chair_01: { tint: "modern_arm_chair_01_legs", base: "#7e5b3c" },
  modern_wooden_cabinet: { tint: "modern_wooden_cabinet", base: "#4a3620" },
  vintage_wooden_drawer_01: {
    tint: "vintage_wooden_drawer_01",
    base: "#7d5b34",
  },
  wooden_display_shelves_01: {
    tint: "wooden_display_shelves_01",
    base: "#c19a7d",
  },
  side_table_01: { tint: "side_table_01", base: "#8c613c" },
  drawer_cabinet: { tint: "drawer_cabinet", base: "#926f4f" },
  wooden_table_02: { tint: "wooden_table_02", base: "#8b502c" },
  painted_wooden_chair_01: { tint: "painted_wooden_chair_01", base: "#bdb9b5" },
  bar_chair_round_01: { tint: "Bar Chair", base: "#543d2b" },
};

/** Kinds drawn as one model stretched over the box model's footprint and height. */
const ONE: Partial<Record<FurnitureType, string>> = {
  sofa: "Sofa_01",
  "coffee-table": "modern_coffee_table_01",
  plant: "potted_plant_02",
  armchair: "modern_arm_chair_01",
  "tv-console": "modern_wooden_cabinet",
  sideboard: "vintage_wooden_drawer_01",
  bookshelf: "wooden_display_shelves_01",
  "bedside-table": "side_table_01",
  dresser: "drawer_cabinet",
};

/**
 * One model in a piece: where its middle stands (metres, before the piece is
 * turned), stretched to `fit` or else at its own size, and whether the
 * piece's colour goes on it.
 */
export interface Place {
  id: string;
  at: [number, number];
  /** Turned half round, to face -z. */
  back?: boolean;
  fit?: { w: number; d: number; h: number };
  tint: boolean;
}

const TABLE = "wooden_table_02";
const CHAIR = "painted_wooden_chair_01";
// Models face +z, so a chair with its back at +z is turned to face -z.
const chair = (s: Seat, tint: boolean): Place => ({
  id: CHAIR,
  at: [s.x, s.z],
  back: s.back > 0,
  tint,
});

/**
 * How a piece is drawn with models: the models, and which of its box parts
 * (by index in `furnitureParts`) still show. Undefined for kinds that are
 * only boxes.
 */
export function layout(
  type: FurnitureType,
  size: { w: number; d: number },
  parts: Part[],
): { places: Place[]; keep: number[] } | undefined {
  const { w, d } = size;
  const one = ONE[type];
  if (one) {
    const h = Math.max(
      ...parts.map((p) =>
        p.shape === "box" ? p.at[1] + p.size[1] / 2 : p.at[1] + p.radius,
      ),
    );
    return {
      places: [{ id: one, at: [0, 0], fit: { w, d, h }, tint: true }],
      keep: [],
    };
  }
  switch (type) {
    case "desk":
      return {
        places: [
          { id: TABLE, at: [0, 0], fit: { w, d, h: 0.77 }, tint: true },
          chair(deskChair(size), false),
        ],
        // The box model's monitor and its stand.
        keep: [3, 4],
      };
    case "dining-table":
      return {
        places: [
          {
            id: TABLE,
            at: [0, 0],
            fit: { w, d: diningTop(d), h: 0.76 },
            tint: true,
          },
          ...diningSeats(size).map((s) => chair(s, true)),
        ],
        keep: [],
      };
    case "bar-stools":
      return {
        places: [-w / 4, w / 4].map((x) => ({
          id: "bar_chair_round_01",
          at: [x, 0] as [number, number],
          tint: true,
        })),
        keep: [],
      };
  }
}

export interface Model {
  /** Sits on the floor with its middle at the origin. */
  scene: THREE.Object3D;
  /** Own size in metres: across (x), high (y) and deep (z). */
  size: THREE.Vector3;
  tint: string;
  base: THREE.Color;
}

const loaded = new Map<string, Model>();
const loading = new Map<string, Promise<void>>();

/** Loads a model once; pieces that use it show as boxes until it has. */
export function loadModel(id: string) {
  let p = loading.get(id);
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`/models/${id}/${id}.gltf`)
      .then((gltf) => {
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const centre = box.getCenter(new THREE.Vector3());
        gltf.scene.position.set(-centre.x, -box.min.y, -centre.z);
        loaded.set(id, {
          scene: new THREE.Group().add(gltf.scene),
          size: box.getSize(new THREE.Vector3()),
          tint: MODELS[id].tint,
          base: new THREE.Color(MODELS[id].base),
        });
      })
      // Pieces stay boxes; once logged, it isn't tried again.
      .catch((e) => console.error(`Furniture model ${id} didn't load`, e));
    loading.set(id, p);
  }
  return p;
}

export function modelFor(id: string) {
  return loaded.get(id);
}
