import * as THREE from "three";
import { S } from "./common";
import {
  type BuildParts,
  type LayerProps,
  MM,
  MergedLayer,
  merge,
} from "./MergedLayer";
import { panelLayout } from "./WallCore";

/** A connector is a flat, stepped disc: a wide base with a narrower raised top. In millimetres. */
const BASE_RADIUS = 40;
const BASE_THICKNESS = 9;
const TOP_RADIUS = 31;
const TOP_THICKNESS = 6;
/** Sides on each disc: enough to look round at the camera's distance. */
const SIDES = 16;
/** Where the columns sit across each wall core panel, as fractions of its width. */
const COLUMNS = [0.25, 0.75];
const ROWS = 3;

const LOOK = { color: "#2f3033", roughness: 0.55, metalness: 0.1 };

/**
 * The connectors in a dot grid, lined up with the wall core's panels, their
 * faces parallel to the wall and their raised tops facing `facing`.
 */
const buildConnectors =
  (facing: -1 | 1): BuildParts =>
  ({ length, height }, vertical) => {
    const pieces: THREE.BufferGeometry[] = [];
    /** A disc centred at `along` and `up`, its middle `out` across the wall. */
    const disc = (
      radius: number,
      thickness: number,
      along: number,
      up: number,
      out: number,
    ) => {
      const geometry = new THREE.CylinderGeometry(
        radius * MM * S,
        radius * MM * S,
        thickness * MM * S,
        SIDES,
      );
      // Cylinders stand along y; lay them across the wall instead.
      if (vertical) geometry.rotateZ(Math.PI / 2);
      else geometry.rotateX(Math.PI / 2);
      const a = (along - length / 2) * S;
      const o = out * MM * S;
      if (vertical) geometry.translate(o, up * S, a);
      else geometry.translate(a, up * S, o);
      pieces.push(geometry);
    };

    // The whole disc is centred in the layer's depth.
    const total = BASE_THICKNESS + TOP_THICKNESS;
    const baseOut = facing * (BASE_THICKNESS / 2 - total / 2);
    const topOut = facing * (total / 2 - TOP_THICKNESS / 2);
    const { count, width, post } = panelLayout(length);
    for (let i = 0; i < count; i++) {
      const start = i * (width + post);
      for (const column of COLUMNS) {
        const along = start + column * width;
        for (let row = 0; row < ROWS; row++) {
          const up = ((row + 0.5) / ROWS) * height;
          disc(BASE_RADIUS, BASE_THICKNESS, along, up, baseOut);
          disc(TOP_RADIUS, TOP_THICKNESS, along, up, topOut);
        }
      }
    }
    return [{ geometry: merge(pieces), look: LOOK }];
  };

const BUILD = { [-1]: buildConnectors(-1), [1]: buildConnectors(1) };

/**
 * The connectors that hold a finish panel to the wall core, as one layer of
 * the opened wall. `facing` is the side of the wall the finish is on.
 */
export function FinishConnectors({
  facing,
  ...props
}: LayerProps & { facing: -1 | 1 }) {
  return <MergedLayer {...props} build={BUILD[facing]} />;
}
