import * as THREE from "three";
import { S } from "./common";
import {
  type BuildParts,
  type LayerProps,
  MM,
  MergedLayer,
  merge,
} from "./MergedLayer";

/** A wall core panel and its parts, in millimetres. */
const PANEL = 900;
/** The slim post that joins two panels. */
const POST = 50;
/** The frame's upright sides. */
const STILE = 25;
/** The rails along the top and bottom. They stand a little proud of the panel. */
const RAIL = 45;
const RAIL_LIP = 6;
const SLAT = 32;
/** Slats sit about this far apart, centre to centre. */
const SLAT_PITCH = 75;
/**
 * How much of the panel's depth a slat fills. Shallow enough that the light
 * backing shows between slats from the camera's angle, drawing the stripes.
 */
const SLAT_DEPTH = 0.45;
/** The thin sheet behind the slats, through the middle of the panel. */
const BACKING_DEPTH = 0.12;

const LOOK = {
  frame: { color: "#e4e3df", roughness: 0.45, metalness: 0.25 },
  slat: { color: "#8b9099", roughness: 0.6, metalness: 0.15 },
};

/**
 * How many panels fill a wall of this length (in plan units), and how wide
 * each one is drawn so the panels and the posts between them fill it exactly.
 */
export function panelLayout(length: number) {
  const panel = PANEL * MM;
  const post = POST * MM;
  const count = Math.max(1, Math.round((length + post) / (panel + post)));
  return { count, width: (length - (count - 1) * post) / count, post };
}

/** The panels' frames and slats, as two merged meshes. */
const buildCore: BuildParts = ({ length, depth, height }, vertical) => {
  const frame: THREE.BufferGeometry[] = [];
  const slats: THREE.BufferGeometry[] = [];
  /** A block from `from` to `to` along the wall, `bottom` to `top` high, `deep` across it. */
  const block = (
    into: THREE.BufferGeometry[],
    from: number,
    to: number,
    bottom: number,
    top: number,
    deep: number,
  ) => {
    const long = (to - from) * S;
    const tall = (top - bottom) * S;
    const geometry = vertical
      ? new THREE.BoxGeometry(deep * S, tall, long)
      : new THREE.BoxGeometry(long, tall, deep * S);
    const along = ((from + to) / 2 - length / 2) * S;
    const up = ((bottom + top) / 2) * S;
    if (vertical) geometry.translate(0, up, along);
    else geometry.translate(along, up, 0);
    into.push(geometry);
  };

  const { count, width, post } = panelLayout(length);
  const stile = STILE * MM;
  const rail = RAIL * MM;
  const lipped = depth + 2 * RAIL_LIP * MM;
  for (let i = 0; i < count; i++) {
    const start = i * (width + post);
    const end = start + width;
    // The frame: rails top and bottom, uprights between them.
    block(frame, start, end, 0, rail, lipped);
    block(frame, start, end, height - rail, height, lipped);
    block(frame, start, start + stile, rail, height - rail, depth);
    block(frame, end - stile, end, rail, height - rail, depth);
    // A light backing sheet, then the slats spread evenly across it.
    const backing = depth * BACKING_DEPTH;
    block(frame, start + stile, end - stile, rail, height - rail, backing);
    const inner = width - 2 * stile;
    const n = Math.max(1, Math.round(inner / (SLAT_PITCH * MM)));
    const half = (SLAT * MM) / 2;
    for (let j = 0; j < n; j++) {
      const centre = start + stile + ((j + 0.5) * inner) / n;
      const deep = depth * SLAT_DEPTH;
      block(slats, centre - half, centre + half, rail, height - rail, deep);
    }
    // The post joining this panel to the next.
    if (i < count - 1) block(frame, end, end + post, 0, height, lipped);
  }

  return [
    { geometry: merge(frame), look: LOOK.frame },
    { geometry: merge(slats), look: LOOK.slat },
  ];
};

/**
 * The wall core: a row of framed, slatted panels joined by slim posts, as one
 * layer of the opened wall.
 */
export function WallCore(props: LayerProps) {
  return <MergedLayer {...props} build={buildCore} />;
}
