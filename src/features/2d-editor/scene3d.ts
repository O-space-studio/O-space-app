import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { TRACK_M, type Track } from "@/lib/power-track";
import type { Appliance, Floor, Furniture, Light, Socket } from "@/lib/schema";
import { blowDir, type AirField } from "./airflow";
import { heatLevel, type Heat } from "./analysis";
import { facingVector, type SurfaceGeo } from "./faces";
import { starInfo, type Chart } from "./fengshui";
import {
  backOnWindow,
  body,
  furnitureParts,
  resizable,
  sizeOf,
} from "./furniture3d";
import { pointOnWall } from "./geometry";
import { LIGHTINGS, type Lighting } from "./lighting";
import { TONES } from "./lights";
import { layout, modelFor, type Model, type Place } from "./models3d";
import { wallPieces } from "./panels";
import { roomAtFloor, type Rooms } from "./rooms";
import { CATALOGUE, materialById } from "./schema";
import type { Doc } from "./types";
import {
  WHITE_PAINT,
  toFloor,
  type Door,
  type Prism,
  type Quad,
  type Scene3D,
  type Window,
  OWALL_TOP_COLOR,
} from "./walls3d";

// Window light is rectangular, which needs these lookup tables loaded once.
RectAreaLightUniformsLib.init();

export const WALL = {
  // Its colour follows the plan's wall paint.
  paint: new THREE.MeshStandardMaterial({
    color: WHITE_PAINT,
    roughness: 0.92,
  }),
  // The top of an O.space wall: the plan editor's partition olive, with a light
  // seam where its panels meet. The legend card uses the same two colours.
  owallTop: new THREE.MeshBasicMaterial({
    color: OWALL_TOP_COLOR,
    toneMapped: false,
  }),
  seam: new THREE.MeshBasicMaterial({ color: "#e4e6d6", toneMapped: false }),
  trim: new THREE.MeshStandardMaterial({ color: "#f7f6f2", roughness: 0.6 }),
  door: new THREE.MeshStandardMaterial({ color: "#f5f4f0", roughness: 0.45 }),
  handle: new THREE.MeshStandardMaterial({
    color: "#b8b8b8",
    roughness: 0.3,
    metalness: 1,
  }),
  glass: new THREE.MeshPhysicalMaterial({
    color: "#bfe3f2",
    roughness: 0.05,
    transparent: true,
    opacity: 0.35,
  }),
  plastic: new THREE.MeshStandardMaterial({ color: "#fbfbf9", roughness: 0.4 }),
  dark: new THREE.MeshStandardMaterial({ color: "#3a3a3a", roughness: 0.5 }),
  outlet: new THREE.MeshStandardMaterial({
    color: "#8a9095",
    roughness: 0.5,
    metalness: 0.1,
  }),
  outletFace: new THREE.MeshStandardMaterial({
    color: "#9ba1a6",
    roughness: 0.55,
  }),
  track: new THREE.MeshStandardMaterial({
    color: "#6c7176",
    roughness: 0.45,
    metalness: 0.1,
  }),
  // The outline round a socket on the Plugs tab: bright yellow, not dulled by tone mapping.
  outline: new THREE.MeshBasicMaterial({ color: "#ffe600", toneMapped: false }),
  highlight: new THREE.MeshBasicMaterial({
    // Bright yellow: no finish looks like it, so a selection can't be mistaken for one.
    color: "#ffe600",
    // Not dulled by the scene's tone mapping, so it stays bright yellow in any light.
    toneMapped: false,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  }),
};

/** Metres one plaster texture spans before it repeats. */
const PLASTER_M = 2;

/**
 * The faint unevenness of rolled paint on plaster, as heights 0.8 to 1, the
 * same on all four edges so it tiles without a seam. Made once. As a bump map
 * it catches light raking along a wall; as a roughness map it breaks up the
 * sheen. Fixed, not random, so walls look the same every time.
 */
let plaster: THREE.DataTexture | null = null;
export function plasterTexture() {
  if (plaster) return plaster;
  const n = 512;
  const height = new Float32Array(n * n);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const ease = (t: number) => t * t * (3 - 2 * t);
  // Layers of smoothed random grids, finer ones fainter: value noise.
  let amp = 1;
  for (const cells of [8, 16, 32, 64, 128]) {
    const grid = Float32Array.from({ length: cells * cells }, rand);
    const at = (x: number, y: number) =>
      grid[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < n; y++) {
      const gy = (y * cells) / n;
      const y0 = Math.floor(gy);
      const ty = ease(gy - y0);
      for (let x = 0; x < n; x++) {
        const gx = (x * cells) / n;
        const x0 = Math.floor(gx);
        const tx = ease(gx - x0);
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
        const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
        height[y * n + x] += amp * (top + (low - top) * ty);
      }
    }
    amp *= 0.55;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of height) [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
  const data = new Uint8Array(n * n * 4);
  height.forEach((h, i) => {
    const v = Math.round(204 + (51 * (h - lo)) / (hi - lo));
    data.set([v, v, v, 255], i * 4);
  });
  plaster = new THREE.DataTexture(data, n, n);
  plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping;
  plaster.repeat.setScalar(1 / PLASTER_M);
  plaster.magFilter = THREE.LinearFilter;
  plaster.minFilter = THREE.LinearMipmapLinearFilter;
  plaster.generateMipmaps = true;
  plaster.needsUpdate = true;
  return plaster;
}

/** Paint over plaster, for walls and ceilings: uneven, with an uneven sheen. */
export function plasterOn(material: THREE.MeshStandardMaterial) {
  const surface = plasterTexture();
  material.bumpMap = surface;
  material.bumpScale = PLASTER_BUMP;
  material.roughnessMap = surface;
  return material;
}
/** How deep the plaster's unevenness looks. */
const PLASTER_BUMP = 1;
plasterOn(WALL.paint);

const textures = new THREE.TextureLoader();
/** Sharpest texture filtering the GPU offers; set once the renderer exists. */
let anisotropy = 1;
export const setAnisotropy = (max: number) => {
  anisotropy = max;
  // Walls are mostly seen at a slant: without this their plaster smears.
  plasterTexture().anisotropy = max;
};
/** Bumped when a texture arrives, so an idle view redraws to show it. */
export let texturesLoaded = 0;
/** Textures asked for; the 3D view is ready once as many have arrived (or failed). */
export let texturesRequested = 0;

/** One three.js material per catalogue entry, with textures tiled every `repeatMeters`. */
const paintMaterials = new Map<string, THREE.Material>();
/** The wall paint in another colour, for a room painted on its own. */
export function paintMaterial(color: string) {
  let material = paintMaterials.get(color);
  if (!material) {
    const paint = WALL.paint.clone();
    paint.color.set(color);
    material = paint;
    paintMaterials.set(color, material);
  }
  return material;
}

const finishMaterials = new Map<string, THREE.Material>();
export function finishMaterial(id: string) {
  const cached = finishMaterials.get(id);
  if (cached) return cached;
  const m = materialById.get(id);
  const series = m && CATALOGUE.series[m.series];
  if (!m || !series) return WALL.door;
  const tile = (path: string, color: boolean) => {
    // One image spans `repeatMeters` across, and as far up as its shape says:
    // the images aren't square, so a square tile would stretch them.
    const across = m.repeatMeters ?? 1;
    const t = textures.load(
      `/${path}`,
      (loaded) => {
        const { width, height } = loaded.image as {
          width: number;
          height: number;
        };
        loaded.repeat.set(1 / across, width / (across * height));
        texturesLoaded++;
      },
      undefined,
      // A missing image still counts, so the loading screen can't stick.
      () => texturesLoaded++,
    );
    texturesRequested++;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(1 / across);
    t.anisotropy = anisotropy;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const params: THREE.MeshPhysicalMaterialParameters = {
    // A texture already carries the colour; tinting it would darken it.
    color: m.map ? "#ffffff" : m.color,
    roughness: series.roughness,
    metalness: series.metalness,
    clearcoat: series.clearcoat ?? 0,
  };
  if (m.map) params.map = tile(m.map, true);
  if (m.normalMap) {
    params.normalMap = tile(m.normalMap, false);
    params.normalScale = new THREE.Vector2().setScalar(series.normalScale ?? 1);
  }
  const material = series.clearcoat
    ? new THREE.MeshPhysicalMaterial(params)
    : new THREE.MeshStandardMaterial(params);
  finishMaterials.set(id, material);
  return material;
}

export function prismMesh(p: Prism) {
  // The shape is drawn on (x, -z) and extruded along +z, then stood up.
  const shape = new THREE.Shape(
    p.outline.map((v) => new THREE.Vector2(v.x, -v.y)),
  );
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: p.top - p.bottom,
    bevelEnabled: false,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, p.bottom, 0);
  const side = p.glass ? WALL.glass : WALL.paint;
  // An extrusion's two materials go on its top and bottom, then its sides.
  const mesh = new THREE.Mesh(
    geometry,
    p.origin === "user" ? [WALL.owallTop, side] : side,
  );
  // Glass lets the sun through.
  mesh.castShadow = !p.glass;
  mesh.receiveShadow = true;
  return mesh;
}

const SEAM_M = 0.012;

/**
 * A line across the top of each O.space wall where one piece (panel, door or
 * glass) meets the next. Not clickable.
 */
export function seamMeshes(doc: Doc) {
  const m = doc.scale?.metresPerUnit;
  const ceiling = doc.ceilingHeightM;
  if (!m || ceiling === null) return [];
  return doc.walls.flatMap((wall) => {
    const pieces = wallPieces(doc, wall) ?? [];
    return pieces.slice(1).flatMap((next, i) => {
      // Pieces with a corner or other break between them don't share a seam.
      // Within 1 mm: panel widths are whole mm, openings needn't be.
      if (Math.abs(next.from - pieces[i].to) * m > 0.001) return [];
      const on = pointOnWall(doc, wall, next.from);
      const at = on && toFloor(doc, on.point);
      if (!on || !at) return [];
      const group = alongWall(
        [at.x, ceiling + 0.002, at.y],
        [on.u.x, 0, on.u.y],
      );
      box(
        [SEAM_M, 0.002, wall.thickness * m],
        [0, 0, 0],
        WALL.seam,
        group,
      ).castShadow = false;
      return [group];
    });
  });
}

const FRAME_M = 0.05;
const LEAF_M = 0.04;
const HANDLE_HEIGHT_M = 1.0;

/** A box whose big faces have UVs in metres, as catalogue textures tile. */
function box(
  size: [number, number, number],
  at: [number, number, number],
  material: THREE.Material,
  parent: THREE.Object3D,
  userData: Record<string, unknown> = {},
) {
  const geometry = new THREE.BoxGeometry(...size);
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * size[0], uv.getY(i) * size[1]);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = material !== WALL.glass && material !== WALL.highlight;
  mesh.receiveShadow = true;
  mesh.userData = userData;
  parent.add(mesh);
  return mesh;
}

/** A group at `at` whose local x runs along `along` and whose local z runs across it. */
function alongWall(
  at: [number, number, number],
  along: [number, number, number],
) {
  const group = new THREE.Group();
  group.position.set(...at);
  group.rotation.y = Math.atan2(-along[2], along[0]);
  return group;
}

/** A frame lining an opening `width` × `height` from its foot, proud of the wall. */
function lining(
  group: THREE.Group,
  width: number,
  height: number,
  depth: number,
  sill: boolean,
  userData: Record<string, unknown>,
) {
  const side = (width - FRAME_M) / 2;
  box(
    [FRAME_M, height, depth],
    [-side, height / 2, 0],
    WALL.trim,
    group,
    userData,
  );
  box(
    [FRAME_M, height, depth],
    [side, height / 2, 0],
    WALL.trim,
    group,
    userData,
  );
  box(
    [width, FRAME_M, depth],
    [0, height - FRAME_M / 2, 0],
    WALL.trim,
    group,
    userData,
  );
  if (sill)
    box(
      [width, FRAME_M, depth],
      [0, FRAME_M / 2, 0],
      WALL.trim,
      group,
      userData,
    );
}

/**
 * A door: a frame lining the opening, and a leaf with its handle swung open
 * on its hinge by `open` (1 = a quarter turn). Every part is clickable and
 * carries the door's id.
 */
export function doorMesh(d: Door, open: number, highlight: boolean) {
  const leafW = d.width - 2 * FRAME_M;
  const leafH = d.height - FRAME_M;
  const leaf = d.finish ? finishMaterial(d.finish) : WALL.door;
  const tag = { pickable: true, openingId: d.id };
  const frame = alongWall(d.base, d.along);
  // proud of the wall, like a real lining
  lining(frame, d.width, d.height, d.thickness + 0.01, false, tag);
  // Hung from the far end, the leaf reaches back along the opening; either
  // flip turns the way it swings, and both together turn it back.
  const reach = d.hinge === "end" ? -1 : 1;
  const turn = reach * (d.swing === "back" ? -1 : 1);
  const hinge = new THREE.Group();
  hinge.position.x = (-reach * leafW) / 2;
  hinge.rotation.y = (-turn * open * Math.PI) / 2;
  frame.add(hinge);
  box(
    [leafW, leafH, LEAF_M],
    [(reach * leafW) / 2, leafH / 2, 0],
    leaf,
    hinge,
    tag,
  );
  box(
    [0.12, 0.02, LEAF_M + 0.12],
    [reach * (leafW - 0.1), HANDLE_HEIGHT_M, 0],
    WALL.handle,
    hinge,
    tag,
  );
  if (highlight) {
    const glow = 0.01;
    box(
      [leafW + glow, leafH + glow, LEAF_M + glow],
      [(reach * leafW) / 2, leafH / 2, 0],
      WALL.highlight,
      hinge,
    );
  }
  return frame;
}

const SASH_M = 0.03;

/**
 * Catches clicks without being drawn: it still takes part in raycasts, but
 * writes neither colour nor depth.
 */
const PICK_ONLY = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
});

/**
 * A plan window: a frame lining it and two half-width glass sashes on two
 * tracks. The inner one slides over the outer one by `open` of its width, so
 * both always stay inside the frame. The whole opening is clickable.
 */
export function windowMesh(w: Window, open: number, highlight: boolean) {
  const tag = { pickable: true, openingId: w.id };
  const foot: [number, number, number] = [
    w.centre[0],
    w.centre[1] - w.height / 2,
    w.centre[2],
  ];
  const group = alongWall(foot, w.along);
  const depth = 2 * w.depth;
  lining(group, w.width, w.height, depth + 0.01, true, tag);
  const innerW = w.width - 2 * FRAME_M;
  const innerH = w.height - 2 * FRAME_M;
  const paneW = innerW / 2;
  const bar = FRAME_M / 2;
  const sash = (x: number, z: number) => {
    const pane = new THREE.Group();
    pane.position.set(x, w.height / 2, z);
    group.add(pane);
    box([paneW, innerH, SASH_M / 2], [0, 0, 0], WALL.glass, pane, tag);
    for (const side of [-1, 1]) {
      box(
        [bar, innerH, SASH_M],
        [(side * (paneW - bar)) / 2, 0, 0],
        WALL.trim,
        pane,
        tag,
      );
      box(
        [paneW, bar, SASH_M],
        [0, (side * (innerH - bar)) / 2, 0],
        WALL.trim,
        pane,
        tag,
      );
    }
  };
  sash(paneW / 2, -SASH_M / 2); // fixed, outer track
  sash(-paneW / 2 + open * paneW, SASH_M / 2); // slides over it
  box(
    [innerW, innerH, depth],
    [0, w.height / 2, 0],
    PICK_ONLY,
    group,
    tag,
  ).castShadow = false;
  if (highlight) {
    box(
      [w.width, w.height, depth + 0.03],
      [0, w.height / 2, 0],
      WALL.highlight,
      group,
    );
  }
  return group;
}

/** An aircon, ceiling fan or standing fan, facing its way. Clickable, with its id. */
export function applianceMesh(
  a: Appliance,
  at: { x: number; y: number },
  ceiling: number,
  highlight: boolean,
) {
  const tag = { pickable: true, applianceId: a.id };
  const group = new THREE.Group();
  group.position.set(at.x, 0, at.y);
  const d = blowDir(a);
  group.rotation.y = Math.atan2(d.x, d.y); // local +z blows the way it faces
  const cylinder = (
    r: number,
    h: number,
    pos: [number, number, number],
    material: THREE.Material,
    tilt = 0,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 24),
      material,
    );
    mesh.position.set(...pos);
    mesh.rotation.x = tilt;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = tag;
    group.add(mesh);
  };
  if (a.type === "aircon") {
    const y = Math.min(2.2, ceiling - 0.25);
    box([0.9, 0.3, 0.25], [0, y, 0.125], WALL.plastic, group, tag);
    box([0.8, 0.03, 0.02], [0, y - 0.11, 0.25], WALL.dark, group, tag);
  } else if (a.type === "ceiling-fan") {
    const y = ceiling - 0.4;
    cylinder(0.015, 0.4, [0, ceiling - 0.2, 0], WALL.dark);
    cylinder(0.08, 0.08, [0, y, 0], WALL.plastic);
    for (let i = 0; i < 3; i++) {
      const blade = box(
        [0.55, 0.01, 0.12],
        [0, y, 0],
        WALL.plastic,
        group,
        tag,
      );
      const turn = (i * 2 * Math.PI) / 3;
      blade.rotation.y = turn;
      blade.position.x = 0.35 * Math.cos(turn);
      blade.position.z = -0.35 * Math.sin(turn);
    }
  } else {
    cylinder(0.2, 0.04, [0, 0.02, 0], WALL.dark);
    cylinder(0.02, 1.0, [0, 0.5, 0], WALL.dark);
    cylinder(0.25, 0.1, [0, 1.1, 0], WALL.plastic, Math.PI / 2);
    cylinder(0.08, 0.02, [0, 1.1, 0.06], WALL.dark, Math.PI / 2);
  }
  if (highlight) {
    group.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(group);
    const size = bounds.getSize(new THREE.Vector3()).addScalar(0.04);
    const centre = bounds.getCenter(new THREE.Vector3());
    const glow = new THREE.Group();
    box(size.toArray(), centre.toArray(), WALL.highlight, glow);
    return [group, glow];
  }
  return [group];
}

/** A number from 0 to 1 that only depends on `n`: fixed, so floors look the same every time. */
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

/** Roughness as a grey for a roughness map: 0 glossy, 1 matt. */
const grey = (roughness: number) => {
  const v = Math.round(roughness * 255);
  return `rgb(${v},${v},${v})`;
};
/** Satin-varnished boards, a little rougher along the grain; glazed tiles; matt joints. */
const BOARD_ROUGH = 0.5;
const GRAIN_ROUGH = 0.65;
const TILE_ROUGH = 0.22;

/**
 * Tiling textures of the floor (its colour, and how rough it is where) and
 * how many metres one tile covers.
 */
function floorTexture(color: string, pattern: "plank" | "tile") {
  // plank: five 0.18 m boards, 1.2 m long, joints staggered; tile: one 0.6 m tile.
  const [w, h] = pattern === "plank" ? [1.2, 0.9] : [0.6, 0.6];
  const px = 400; // per metre
  const canvas = () => {
    const c = document.createElement("canvas");
    c.width = w * px;
    c.height = h * px;
    return [c, c.getContext("2d")!] as const;
  };
  const [colours, g] = canvas();
  const [roughness, r] = canvas();
  const { width, height } = colours;
  const base = new THREE.Color(color);
  const shade = (k: number) =>
    `#${base.clone().offsetHSL(0, 0, k).getHexString()}`;
  // The joints: matt everywhere, then the faces drawn over them.
  r.fillStyle = grey(1);
  r.fillRect(0, 0, width, height);
  if (pattern === "tile") {
    g.fillStyle = shade(-0.08);
    g.fillRect(0, 0, width, height);
    g.fillStyle = color;
    g.fillRect(2, 2, width - 4, height - 4);
    r.fillStyle = grey(TILE_ROUGH);
    r.fillRect(2, 2, width - 4, height - 4);
  } else {
    const row = height / 5;
    for (let n = 0; n < 5; n++) {
      const joint = ((n * 0.4) % 1) * width;
      const top = n * row;
      // Two boards per row, each a touch lighter or darker.
      for (const [x0, k] of [
        [joint - width, 0],
        [joint, 1],
      ]) {
        const board = (n + 1) * (k + 3);
        g.fillStyle = shade((hash(board) - 0.5) * 0.06);
        g.fillRect(x0, top, width, row);
        r.fillStyle = grey(BOARD_ROUGH);
        r.fillRect(x0, top + 1.5, width, row - 1.5);
        // Grain: faint, gently wavy lines along the board.
        for (let line = 0; line < 14; line++) {
          const seed = board * 31 + line;
          const y = top + 3 + hash(seed) * (row - 6);
          const wave = (hash(seed + 0.5) - 0.5) * row * 0.25;
          g.globalAlpha = 0.06 + hash(seed + 0.25) * 0.1;
          g.strokeStyle = shade(-0.15 - hash(seed + 0.75) * 0.1);
          g.lineWidth = 0.6 + hash(seed + 0.6) * 1.6;
          r.strokeStyle = grey(GRAIN_ROUGH);
          r.lineWidth = g.lineWidth;
          for (const c of [g, r]) {
            c.beginPath();
            c.moveTo(x0, y);
            c.bezierCurveTo(
              x0 + width / 3,
              y + wave,
              x0 + (2 * width) / 3,
              y - wave,
              x0 + width,
              y,
            );
            c.stroke();
          }
          g.globalAlpha = 1;
        }
      }
      g.fillStyle = shade(-0.12);
      g.fillRect(0, top, width, 1.5);
      g.fillRect(joint - 1, top, 2, row);
      r.fillStyle = grey(1);
      r.fillRect(joint - 1, top, 2, row);
    }
  }
  const texture = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    return t;
  };
  const map = texture(colours);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, roughnessMap: texture(roughness), w, h };
}

/**
 * The floor inside the plan. shortcut: covers the plan's bounding box, not the
 * room outline, so it shows outside L-shaped plans; trace rooms if that matters.
 */
const floorCache = new Map<string, THREE.MeshStandardMaterial>();

/** A floor's material, kept while the floor and plan size stay the same, so a rebuild doesn't redraw its texture. */
function floorMaterial(
  size: [number, number],
  floor: { color: string; pattern: "plank" | "tile" | "plain" },
) {
  const key = `${floor.color}|${floor.pattern}|${size}`;
  const kept = floorCache.get(key);
  if (kept) return kept;
  if (floorCache.size >= 12) {
    const [oldKey, old] = floorCache.entries().next().value!;
    old.map?.dispose();
    old.roughnessMap?.dispose();
    old.dispose();
    floorCache.delete(oldKey);
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  if (floor.pattern === "plain") {
    material.color.set(floor.color);
    // Faintly mottled, as a screed or vinyl floor is: the plaster's unevenness.
    material.roughnessMap = plasterTexture().clone();
    material.roughnessMap.repeat.set(size[0] / PLASTER_M, size[1] / PLASTER_M);
  } else {
    const { map, roughnessMap, w, h } = floorTexture(
      floor.color,
      floor.pattern,
    );
    map.repeat.set(size[0] / w, size[1] / h);
    roughnessMap.repeat.copy(map.repeat);
    material.map = map;
    material.roughnessMap = roughnessMap;
    material.roughness = 1; // the map says how rough
  }
  floorCache.set(key, material);
  return material;
}

/**
 * A room's own floor, laid over the plan's. Built from the grid cells the room
 * covers, with texture coordinates matching the plan-wide floor so the joints
 * of neighbouring rooms line up.
 */
export function roomFloorMesh(
  found: Rooms,
  room: number,
  size: [number, number],
  floor: Floor,
) {
  const { nx, minX, minZ, cell, solid, nb } = found.grid;
  const { label } = found;
  // From the labels, not the room's own cells, so the floor runs on under
  // its doorways and windows. Wall cells are every cell a wall touches, so
  // the floor also takes one ring of them to reach the wall's face; a wall
  // cell between two rooms goes to the lower-numbered one, so floors never overlap.
  const owner = (k: number) => {
    if (!solid[k]) return label[k];
    const lowest = (cells: number[]) => {
      let best = -1;
      for (const m of cells) {
        const r = m >= 0 && !solid[m] ? label[m] : -1;
        if (r >= 0 && (best < 0 || r < best)) best = r;
      }
      return best;
    };
    const side = [0, 1, 2, 3].map((s) => nb[k * 4 + s]);
    // Inside corners: the corner cell touches the room only diagonally.
    const diag = [side[0], side[1]].flatMap((m) =>
      m < 0 ? [] : [nb[m * 4 + 2], nb[m * 4 + 3]],
    );
    const edge = lowest(side);
    return edge >= 0 ? edge : lowest(diag);
  };
  const cells: number[] = [];
  for (let k = 0; k < label.length; k++) if (owner(k) === room) cells.push(k);
  const positions: number[] = [];
  const uvs: number[] = [];
  const quad = (x0: number, x1: number, z0: number, z1: number) => {
    for (const [x, z] of [
      [x0, z0],
      [x0, z1],
      [x1, z0],
      [x1, z0],
      [x0, z1],
      [x1, z1],
    ]) {
      positions.push(x, 0, z);
      uvs.push(x / size[0] + 0.5, 0.5 - z / size[1]);
    }
  };
  // Runs of neighbouring cells along a row, so there are far fewer quads.
  for (let c = 0; c < cells.length;) {
    const first = cells[c];
    const row = Math.floor(first / nx);
    let last = first;
    c++;
    while (
      c < cells.length &&
      cells[c] === last + 1 &&
      Math.floor(cells[c] / nx) === row
    ) {
      last = cells[c++];
    }
    quad(
      minX + (first % nx) * cell,
      minX + ((last % nx) + 1) * cell,
      minZ + row * cell,
      minZ + (row + 1) * cell,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, floorMaterial(size, floor));
  mesh.position.y = 0.001; // over the plan's floor, under everything else
  mesh.receiveShadow = true;
  mesh.userData = { floor: true };
  return mesh;
}

/** A flat round shape facing into the room (local +z), `depth` thick and centred `z` off the face. */
function disc(
  radius: number,
  depth: number,
  z: number,
  material: THREE.Material,
  parent: THREE.Object3D,
  userData: Record<string, unknown> = {},
) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, depth, 40),
    material,
  );
  mesh.rotation.x = Math.PI / 2; // the cylinder's axis, from up to into the room
  mesh.position.z = z;
  mesh.castShadow = material !== WALL.highlight;
  mesh.userData = userData;
  parent.add(mesh);
  return mesh;
}

/** A 600 mm power track on a wall face, behind the sockets clipped into it. Not clickable. */
export function trackMesh(t: Track, at: { x: number; y: number }) {
  const group = new THREE.Group();
  group.position.set(at.x, t.heightM, at.y);
  const d = facingVector(t.facing);
  group.rotation.y = Math.atan2(d.x, d.y); // local +z into the room, x along the face
  box([TRACK_M, 0.06, 0.008], [0, 0, 0.004], WALL.track, group);
  return group;
}

/** A wall socket, flat on its face and facing into the room. Clickable, with its id. */
export function socketMesh(
  s: Socket,
  at: { x: number; y: number },
  highlight: boolean,
  pad: boolean,
) {
  const tag = { pickable: true, socketId: s.id };
  const group = new THREE.Group();
  group.position.set(at.x, s.heightM, at.y);
  const d = facingVector(s.facing);
  group.rotation.y = Math.atan2(d.x, d.y); // local +z points into the room
  if (pad) {
    // While placing sockets (the Plugs tab): a yellow outline and a bigger area
    // to grab, since real sockets are far too small to find or click from across
    // a room. Hidden otherwise, so the room looks as it will.
    const side = 0.28;
    const line = 0.012;
    const edge = side / 2 - line / 2;
    box([side, side, 0.004], [0, 0, 0.002], PICK_ONLY, group, tag);
    for (const sign of [-1, 1]) {
      box(
        [side, line, 0.006],
        [0, sign * edge, 0.011],
        WALL.outline,
        group,
        tag,
      );
      box(
        [line, side, 0.006],
        [sign * edge, 0, 0.011],
        WALL.outline,
        group,
        tag,
      );
    }
  }
  // An O.space power track outlet: a round grey puck clipped onto the track,
  // with a slightly lighter face.
  disc(0.038, 0.016, 0.012, WALL.outlet, group, tag);
  disc(0.033, 0.002, 0.021, WALL.outletFace, group, tag);
  const slot = (w: number, h: number, x: number, y: number) =>
    box([w, h, 0.002], [x, y, 0.0225], WALL.dark, group, tag);
  if (s.type === "usb") {
    // USB-A above, USB-C below.
    slot(0.014, 0.006, 0, 0.008);
    slot(0.01, 0.0035, 0, -0.009);
  } else {
    // UK 3-pin: earth on top, live and neutral below.
    slot(0.005, 0.011, 0, 0.012);
    slot(0.009, 0.005, -0.012, -0.01);
    slot(0.009, 0.005, 0.012, -0.01);
  }
  if (highlight) disc(0.05, 0.03, 0.012, WALL.highlight, group);
  return group;
}

const furnitureMaterials = new Map<string, THREE.MeshStandardMaterial>();
function furnitureMaterial(color: string) {
  let m = furnitureMaterials.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    furnitureMaterials.set(color, m);
  }
  return m;
}

/** A piece of furniture on the floor, turned, in its colour. Clickable and draggable, with its id. */
/** Green where a piece being moved can go, red where it can't. */
const PLACE = {
  ok: new THREE.MeshBasicMaterial({
    color: "#22c55e",
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    toneMapped: false,
  }),
  bad: new THREE.MeshBasicMaterial({
    color: "#ef4444",
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    toneMapped: false,
  }),
};

/** The handles on a picked piece, drawn over it so a bed or sofa never hides them. */
const HANDLE = new THREE.MeshBasicMaterial({
  color: "#2563eb",
  depthTest: false,
  toneMapped: false,
});
/** How far in front of a piece its turning handle sits, metres. */
const ROTATE_REACH_M = 0.4;
/** Where the handles go: each corner, and the middle of each side. */
const HANDLES = [-1, 0, 1].flatMap((sx) =>
  [-1, 0, 1].filter((sz) => sx || sz).map((sz) => [sx, sz] as const),
);

/** See-through copies of the furniture colours, for a piece being moved. */
const ghostMaterials = new Map<string, THREE.MeshStandardMaterial>();
function ghostMaterial(color: string) {
  let m = ghostMaterials.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.85,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    ghostMaterials.set(color, m);
  }
  return m;
}

/** Copies of a model's main material, in the colours pieces were given. */
const tintedMaterials = new Map<string, THREE.Material>();
function tinted(m: THREE.MeshStandardMaterial, model: Model, color: string) {
  const key = `${m.uuid} ${color}`;
  let t = tintedMaterials.get(key);
  if (!t) {
    const copy = m.clone();
    const c = new THREE.Color(color);
    const { r, g, b } = model.base;
    copy.color.setRGB(c.r / r, c.g / g, c.b / b);
    tintedMaterials.set(key, (t = copy));
  }
  return t;
}

/** One loaded model of a piece, placed, turned and sized as `layout` says. */
function placeMesh(p: Place, color: string, tag: Record<string, unknown>) {
  const model = modelFor(p.id)!;
  const copy = model.scene.clone(true);
  copy.position.set(p.at[0], 0, p.at[1]);
  if (p.back) copy.rotation.y = Math.PI;
  if (p.fit) {
    copy.scale.set(
      p.fit.w / model.size.x,
      p.fit.h / model.size.y,
      p.fit.d / model.size.z,
    );
  }
  copy.traverse((o) => {
    // shared: clear() leaves the geometry, which every copy of the model uses.
    o.userData = { ...tag, shared: true };
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const m = o.material as THREE.MeshStandardMaterial;
    if (p.tint && m.name === model.tint) o.material = tinted(m, model, color);
  });
  return copy;
}

export function furnitureMesh(
  f: Furniture,
  at: { x: number; y: number },
  highlight: boolean,
  /**
   * Being moved: see-through, over green where it can go or red where it
   * can't. "misplaced": put down in a wall or outside the rooms, so it stays
   * see-through over red until it's moved clear.
   */
  moving: "ok" | "bad" | "misplaced" | null = null,
  /** The scene's windows, so a counter under one leaves out its wall cabinets. */
  windows: readonly Window[] = [],
) {
  // See-through while it's moved, and while it's left somewhere it can't stay.
  const seeThrough = moving !== null;
  const material = seeThrough ? ghostMaterial : furnitureMaterial;
  const tag = { pickable: true, furnitureId: f.id };
  const group = new THREE.Group();
  group.position.set(at.x, 0, at.y);
  group.rotation.y = (-f.turnDeg * Math.PI) / 180; // clockwise from above
  const size = sizeOf(f);
  let parts = furnitureParts(
    f.type,
    f.color,
    size,
    f.type === "kitchen-counter" && backOnWindow(f, at, windows),
  );
  const models = seeThrough ? undefined : layout(f.type, size, parts);
  if (models?.places.every((p) => modelFor(p.id))) {
    for (const p of models.places) group.add(placeMesh(p, f.color, tag));
    parts = models.keep.map((i) => parts[i]);
  }
  for (const p of parts) {
    if (p.shape === "box") {
      const mesh = box(p.size, p.at, material(p.color), group, tag);
      mesh.receiveShadow = f.type !== "rug";
      if (seeThrough) mesh.castShadow = false;
    } else {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(p.radius, 16, 12),
        material(p.color),
      );
      mesh.position.set(...p.at);
      mesh.castShadow = !seeThrough;
      mesh.userData = tag;
      group.add(mesh);
    }
  }
  if (!highlight && !moving) return [group];
  const glow = new THREE.Group();
  glow.position.copy(group.position);
  glow.rotation.y = group.rotation.y;
  if (moving) {
    // Under all of it, chair and all, like the wall check. Red beats the
    // yellow of being picked: it's the thing to fix.
    const { x0, x1, z0, z1 } = body(f);
    box(
      [x1 - x0 + 0.08, 0.04, z1 - z0 + 0.08],
      [(x0 + x1) / 2, 0.02, (z0 + z1) / 2],
      PLACE[moving === "ok" ? "ok" : "bad"],
      glow,
    );
  } else {
    box(
      [size.w + 0.08, 0.04, size.d + 0.08],
      [0, 0.02, 0],
      WALL.highlight,
      glow,
    );
  }
  // Handles while picked and not being dragged, even left in a wall, so it
  // can be resized or turned out of it.
  if (highlight && moving !== "ok" && moving !== "bad") {
    // Drag a corner to change both sides, or a side's middle for that side.
    if (resizable(f.type)) {
      for (const [sx, sz] of HANDLES) {
        const handle = box(
          [0.14, 0.06, 0.14],
          [(sx * size.w) / 2, 0.03, (sz * size.d) / 2],
          HANDLE,
          glow,
          { resizeId: f.id, sx, sz },
        );
        handle.castShadow = false;
        handle.renderOrder = 10;
      }
    }
    // Out in front of it on a stem: drag it round to turn the piece.
    const reach = size.d / 2 + ROTATE_REACH_M;
    const stem = box(
      [0.03, 0.02, ROTATE_REACH_M],
      [0, 0.03, reach - ROTATE_REACH_M / 2],
      HANDLE,
      glow,
    );
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.06, 20),
      HANDLE,
    );
    knob.position.set(0, 0.03, reach);
    knob.userData = { rotateId: f.id };
    glow.add(knob);
    for (const part of [stem, knob]) {
      part.castShadow = false;
      part.renderOrder = 10;
    }
  }
  return [group, glow];
}

/** Room boundaries are violet dashes on the floor, as in Check & improve. */
const BOUNDARY = new THREE.MeshBasicMaterial({
  color: "#8b5cf6",
  toneMapped: false,
});

/** A dot where a room boundary starts or ends, just above the floor. */
export function boundaryEnd(at: { x: number; y: number }) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.008, 24),
    BOUNDARY,
  );
  mesh.position.set(at.x, 0.012, at.y);
  return mesh;
}

/** A room boundary: a dashed line on the floor from `a` to `b` (3D floor, metres). */
export function boundaryMesh(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  const group = new THREE.Group();
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const DASH = 0.18;
  const GAP = 0.12;
  for (let t = 0; t < length; t += DASH + GAP) {
    const l = Math.min(DASH, length - t);
    const mid = t + l / 2;
    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(l, 0.008, 0.04),
      BOUNDARY,
    );
    dash.position.set(
      a.x + Math.cos(angle) * mid,
      0.012,
      a.y + Math.sin(angle) * mid,
    );
    dash.rotation.y = -angle;
    group.add(dash);
  }
  group.add(boundaryEnd(a), boundaryEnd(b));
  return group;
}

export function floorMesh(
  size: [number, number],
  floor: { color: string; pattern: "plank" | "tile" | "plain" },
) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(...size),
    floorMaterial(size, floor),
  );
  mesh.rotateX(-Math.PI / 2);
  mesh.position.y = 0.0005; // just above the ground, under everything else
  mesh.receiveShadow = true;
  mesh.userData = { floor: true };
  return mesh;
}

/** The sun and the light through each window, for one time of day. */
export function addLights(
  group: THREE.Group,
  built: Scene3D,
  lighting: Lighting,
) {
  const preset = LIGHTINGS[lighting];
  const { ambient, sun: s, window: w } = preset;
  group.add(
    new THREE.HemisphereLight(ambient.sky, ambient.ground, ambient.intensity),
  );

  const sun = new THREE.DirectionalLight(s.color, s.intensity);
  const [up, round] = [s.elevation, s.azimuth].map((d) => (d * Math.PI) / 180);
  const far = built.radius * 3 + 10;
  sun.position.set(
    far * Math.cos(up) * Math.sin(round),
    far * Math.sin(up),
    -far * Math.cos(up) * Math.cos(round),
  );
  sun.castShadow = true;
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -(built.radius + 2);
  cam.right = cam.top = built.radius + 2;
  cam.near = 0.1;
  cam.far = far * 2;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  // Soft edges, as a real sun's shadow has a few metres from what casts it.
  sun.shadow.radius = 4;
  sun.shadow.blurSamples = 16;
  group.add(sun, sun.target);

  for (const pane of built.windows) {
    // O.space glass panels stand between rooms: no daylight or moonlight comes through them.
    if (!pane.openable) continue;
    for (const side of [1, -1]) {
      const light = new THREE.RectAreaLight(
        w.color,
        w.intensity,
        pane.width,
        pane.height,
      );
      const out = new THREE.Vector3(...pane.normal).multiplyScalar(side);
      light.position
        .set(...pane.centre)
        .addScaledVector(out, pane.depth + 0.01);
      light.lookAt(light.position.clone().add(out));
      // The floor point it lights, half a metre out: which room it's for.
      light.userData.lights = {
        x: light.position.x + out.x * 0.5,
        y: light.position.z + out.z * 0.5,
      };
      group.add(light);
    }
  }
}

/** A downlight's glowing face, a pendant's shade, cord and bulb: shared by all. */
const DOWNLIGHT = new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20);
const SHADE = new THREE.ConeGeometry(0.18, 0.16, 24, 1, true);
const CORD = new THREE.CylinderGeometry(0.004, 0.004, 1, 6);
const BULB = new THREE.SphereGeometry(0.05, 12, 8);
const SHADE_MATERIAL = new THREE.MeshStandardMaterial({
  color: "#2b2b2b",
  roughness: 0.6,
  side: THREE.DoubleSide,
});
const GLOW = Object.fromEntries(
  Object.entries(TONES).map(([tone, { color }]) => [
    tone,
    // A lit bulb looks nearly white, tinted by its tone.
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.6),
    }),
  ]),
) as Record<Light["tone"], THREE.MeshBasicMaterial>;
/** Half the angle a room's ceiling lights spread over, radians. */
const FITTING_SPREAD = Math.PI * 0.42;
/** How far a pendant hangs below the ceiling, m. */
const PENDANT_DROP_M = 0.7;
/** One ceiling light's brightness at night (candela-like, as three.js has it). */
const FITTING_INTENSITY = 4;

/**
 * The plan's ceiling lights: each fitting, glowing, and the light they give.
 * A room's lights shine as one light from their middle, in their mixed
 * colour, without shadows: a light per fitting would cost a frame dearly.
 */
export function addCeilingLights(
  group: THREE.Group,
  doc: Doc,
  found: Rooms | null,
  lighting: Lighting,
) {
  const lights = doc.lights ?? [];
  const top = doc.ceilingHeightM ?? 2.6;
  const rooms = new Map<number, { at: THREE.Vector3; color: THREE.Color }[]>();
  lights.forEach((light, i) => {
    const at = toFloor(doc, light);
    if (!at) return;
    const glow = GLOW[light.tone];
    const shared = { shared: true };
    if (light.type === "downlight") {
      const disc = new THREE.Mesh(DOWNLIGHT, glow);
      disc.position.set(at.x, top - 0.006, at.y);
      disc.userData = shared;
      group.add(disc);
    } else {
      const shade = new THREE.Mesh(SHADE, SHADE_MATERIAL);
      shade.position.set(at.x, top - PENDANT_DROP_M, at.y);
      const cord = new THREE.Mesh(CORD, SHADE_MATERIAL);
      cord.scale.y = PENDANT_DROP_M;
      cord.position.set(at.x, top - PENDANT_DROP_M / 2, at.y);
      const bulb = new THREE.Mesh(BULB, glow);
      bulb.position.set(at.x, top - PENDANT_DROP_M - 0.05, at.y);
      for (const m of [shade, cord, bulb]) {
        m.userData = shared;
        group.add(m);
      }
    }
    const room = found ? roomAtFloor(found, at) : -1;
    const key = room >= 0 ? room : -1 - i;
    const list = rooms.get(key) ?? [];
    list.push({
      at: new THREE.Vector3(at.x, top - 0.05, at.y),
      color: new THREE.Color(TONES[light.tone].color),
    });
    rooms.set(key, list);
  });
  const strength = FITTING_INTENSITY * LIGHTINGS[lighting].fittings;
  for (const list of rooms.values()) {
    const at = new THREE.Vector3();
    const color = new THREE.Color(0, 0, 0);
    for (const l of list) {
      at.add(l.at);
      color.add(l.color);
    }
    at.divideScalar(list.length);
    color.multiplyScalar(1 / list.length);
    // Down from the ceiling and spread wide, as downlights shine: a light
    // hanging in the room would put a hot spot on the ceiling.
    const light = new THREE.SpotLight(
      color,
      strength * list.length,
      0,
      FITTING_SPREAD,
      0.8,
      2,
    );
    light.position.copy(at);
    light.target.position.set(at.x, 0, at.z);
    group.add(light.target);
    // The floor point it lights, for keeping only the walker's room lit.
    light.userData.lights = { x: at.x, y: at.z };
    group.add(light);
  }
}

export function quadMesh(q: Quad, material: THREE.Material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(q.positions.flat(), 3),
  );
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(q.uvs.flat(), 2),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

const STREAKS = 1500;
const STREAK_Y = 0.06;
const REDUCED_MOTION =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Speed (blue still, red fast), air temperature or how warm it feels (see
 * `heatLevel`) on the floor, with white streaks drifting
 * along the flow at its real speed. Returns `tick`, which moves the streaks
 * on, and `update`, which takes a new frame of the same grid in place so the
 * streaks carry on rather than starting over.
 */
export function addAirflow(group: THREE.Group, first: AirField, heat: Heat) {
  let f = first;
  const pixels = new Uint8Array(f.nx * f.nz * 4);
  const colour = new THREE.Color();
  const map = new THREE.DataTexture(pixels, f.nx, f.nz);
  map.magFilter = THREE.LinearFilter;
  const paint = () => {
    pixels.fill(0);
    for (let j = 0; j < f.nz; j++) {
      for (let i = 0; i < f.nx; i++) {
        const k = j * f.nx + i;
        if (!f.inside[k]) continue;
        const warm = heatLevel(f, k, heat);
        colour.setHSL(0.66 * (1 - warm), 0.85, 0.5, THREE.SRGBColorSpace);
        // Texture rows run south to north once the plane is laid flat.
        const px = ((f.nz - 1 - j) * f.nx + i) * 4;
        pixels.set([colour.r * 255, colour.g * 255, colour.b * 255, 170], px);
      }
    }
    map.needsUpdate = true;
  };
  paint();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(f.nx * f.cell, f.nz * f.cell),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false, // keep the scale colours exact
    }),
  );
  plane.rotateX(-Math.PI / 2);
  plane.position.set(
    f.x0 + (f.nx * f.cell) / 2,
    0.02,
    f.z0 + (f.nz * f.cell) / 2,
  );
  plane.userData.owned = true;
  group.add(plane);

  let indoor: number[] = [];
  const findIndoor = () => {
    indoor = [];
    for (let k = 0; k < f.inside.length; k++) if (f.inside[k]) indoor.push(k);
  };
  findIndoor();
  const count = Math.min(STREAKS, indoor.length);
  const cellAt = (x: number, z: number) => {
    const i = Math.floor((x - f.x0) / f.cell);
    const j = Math.floor((z - f.z0) / f.cell);
    const k = j * f.nx + i;
    return i >= 0 && i < f.nx && j >= 0 && j < f.nz && f.inside[k] ? k : -1;
  };
  // Each streak: floor position (x, z), age and lifetime in seconds.
  const at = new Float32Array(count * 2);
  const age = new Float32Array(count);
  const life = new Float32Array(count);
  const spawn = (n: number) => {
    if (!indoor.length) return;
    const k = indoor[Math.floor(Math.random() * indoor.length)];
    const i = k % f.nx;
    at[n * 2] = f.x0 + (i + Math.random()) * f.cell;
    at[n * 2 + 1] = f.z0 + ((k - i) / f.nx + Math.random()) * f.cell;
    age[n] = 0;
    life[n] = 1.5 + Math.random() * 2.5;
  };
  for (let n = 0; n < count; n++) {
    spawn(n);
    age[n] = Math.random() * life[n]; // so they don't all fade in together
  }

  const vertices = new Float32Array(count * 6);
  const colours = new Float32Array(count * 8); // white, head opaque, tail clear
  for (let n = 0; n < count; n++) colours.set([1, 1, 1, 0, 1, 1, 1, 0], n * 8);
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(vertices, 3);
  const colour4 = new THREE.BufferAttribute(colours, 4);
  geometry.setAttribute("position", position);
  geometry.setAttribute("color", colour4);
  const streaks = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  streaks.frustumCulled = false; // its bounds change every frame
  streaks.userData.owned = true;
  group.add(streaks);

  const draw = () => {
    for (let n = 0; n < count; n++) {
      const [x, z] = [at[n * 2], at[n * 2 + 1]];
      const k = cellAt(x, z);
      const l = k < 0 ? 0 : heatLevel(f, k, "speed");
      const s = (k >= 0 && f.speed[k]) || 1;
      const len = 0.08 + 0.35 * l;
      const tail =
        k < 0 ? [x, z] : [x - (f.vx[k] / s) * len, z - (f.vz[k] / s) * len];
      vertices.set([x, STREAK_Y, z, tail[0], STREAK_Y, tail[1]], n * 6);
      const fade = Math.min(1, age[n] / 0.4, (life[n] - age[n]) / 0.4);
      colours[n * 8 + 3] = Math.max(0, fade) * (0.2 + 0.8 * l);
    }
    position.needsUpdate = true;
    colour4.needsUpdate = true;
  };
  draw();

  const tick = (dt: number) => {
    if (REDUCED_MOTION) return;
    for (let n = 0; n < count; n++) {
      const k = cellAt(at[n * 2], at[n * 2 + 1]);
      age[n] += dt;
      if (k < 0 || age[n] > life[n]) {
        spawn(n);
        continue;
      }
      // Along the flow, at its real speed.
      at[n * 2] += f.vx[k] * dt;
      at[n * 2 + 1] += f.vz[k] * dt;
    }
    draw();
  };
  const update = (next: AirField) => {
    f = next;
    paint();
    findIndoor();
    draw();
  };
  return { tick, update };
}

/** The feng shui grid as drawn: the chart, whether north is known, and the chosen part. */
export interface FengShuiView {
  chart: Chart;
  known: boolean;
  selected: number | null;
}

export const AMBER = new THREE.MeshBasicMaterial({
  color: "#f59e0b",
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
});
const ARROW = new THREE.MeshBasicMaterial({
  color: "#2563eb",
  toneMapped: false,
});

/** A flat arrow on the floor, `length` m long from `from` along `dir` (x, z). */
function floorArrow(
  from: { x: number; y: number },
  dir: { x: number; y: number },
  length: number,
) {
  const w = 0.06;
  const head = 0.3;
  const shape = new THREE.Shape([
    new THREE.Vector2(-w, 0),
    new THREE.Vector2(w, 0),
    new THREE.Vector2(w, length - head),
    new THREE.Vector2(0.18, length - head),
    new THREE.Vector2(0, length),
    new THREE.Vector2(-0.18, length - head),
    new THREE.Vector2(-w, length - head),
  ]);
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), ARROW);
  // The shape points along +y; lay it flat (+y to -z), then turn it to `dir`.
  mesh.rotation.x = -Math.PI / 2;
  const holder = new THREE.Group();
  holder.add(mesh);
  holder.rotation.y = Math.atan2(-dir.x, -dir.y);
  holder.position.set(from.x, 0.03, from.y);
  return holder;
}

/**
 * The 3 × 3 grid on the floor, as one texture: each part tinted good or bad
 * with its direction and star, missing parts hatched, and the North arrow.
 */
export function fengShuiMesh({ chart, known, selected }: FengShuiView) {
  const { box } = chart;
  const w = box.x1 - box.x0;
  const h = box.z1 - box.z0;
  const px = 1024 / Math.max(w, h); // per metre
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * px);
  canvas.height = Math.ceil(h * px);
  const g = canvas.getContext("2d")!;
  const cw = canvas.width / 3;
  const ch = canvas.height / 3;
  const unit = Math.min(cw, ch);
  for (const s of chart.sectors) {
    const x = (s.slot % 3) * cw;
    const y = Math.floor(s.slot / 3) * ch;
    const star = starInfo(s.star);
    if (s.missing) {
      g.save();
      g.beginPath();
      g.rect(x, y, cw, ch);
      g.clip();
      g.strokeStyle = "rgba(100, 100, 100, 0.35)";
      g.lineWidth = 3;
      for (let d = -ch; d < cw; d += unit / 8) {
        g.beginPath();
        g.moveTo(x + d, y + ch);
        g.lineTo(x + d + ch, y);
        g.stroke();
      }
      g.restore();
    } else if (known) {
      g.fillStyle = star.good
        ? "rgba(16, 185, 129, 0.22)"
        : "rgba(244, 63, 94, 0.22)";
      g.fillRect(x, y, cw, ch);
    }
    if (!known) continue;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = s.missing
      ? "rgba(60, 60, 60, 0.6)"
      : star.good
        ? "#065f46"
        : "#9f1239";
    g.font = `600 ${unit * 0.13}px sans-serif`;
    g.fillText(
      s.palace === "C" ? "CENTRE" : s.palace,
      x + cw / 2,
      y + ch / 2 - unit * 0.17,
    );
    g.font = `700 ${unit * 0.3}px sans-serif`;
    g.fillText(String(s.star), x + cw / 2, y + ch / 2 + unit * 0.06);
  }
  g.strokeStyle = "rgba(40, 40, 40, 0.55)";
  g.lineWidth = 3;
  g.setLineDash([14, 10]);
  for (let i = 1; i < 3; i++) {
    g.beginPath();
    g.moveTo(i * cw, 0);
    g.lineTo(i * cw, canvas.height);
    g.moveTo(0, i * ch);
    g.lineTo(canvas.width, i * ch);
    g.stroke();
  }
  g.setLineDash([]);
  g.strokeRect(1.5, 1.5, canvas.width - 3, canvas.height - 3);
  if (selected !== null) {
    g.strokeStyle = "#2563eb";
    g.lineWidth = 8;
    g.strokeRect(
      (selected % 3) * cw + 4,
      Math.floor(selected / 3) * ch + 4,
      cw - 8,
      ch - 8,
    );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  plane.rotateX(-Math.PI / 2);
  plane.position.set((box.x0 + box.x1) / 2, 0.025, (box.z0 + box.z1) / 2);
  plane.renderOrder = 1;
  plane.userData.owned = true;
  return plane;
}

/** The arrow out of the wall face being read, at its middle. */
export function aimArrow(doc: Doc, face: SurfaceGeo) {
  const mid = (face.from + face.to) / 2;
  const at = toFloor(
    doc,
    face.runs === "east-west" ? { x: mid, y: face.at } : { x: face.at, y: mid },
  );
  if (!at) return null;
  return floorArrow(at, facingVector(face.facing), 1.4);
}

/** True north from the middle of the grid to just past its edge. */
export function northArrow(chart: Chart, northDeg: number) {
  const { box } = chart;
  const t = (-northDeg * Math.PI) / 180;
  const dir = { x: Math.sin(t), y: -Math.cos(t) };
  const centre = { x: (box.x0 + box.x1) / 2, y: (box.z0 + box.z1) / 2 };
  // Distance to the edge along `dir`, then a little beyond it.
  const reach = Math.min(
    dir.x ? (box.x1 - box.x0) / 2 / Math.abs(dir.x) : Infinity,
    dir.y ? (box.z1 - box.z0) / 2 / Math.abs(dir.y) : Infinity,
  );
  return floorArrow(centre, dir, reach + 0.6);
}

export function clear(group: THREE.Group) {
  // Doors, windows and appliances are groups, so go all the way down.
  group.traverse((child) => {
    if (child === group) return;
    if (
      (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) &&
      !child.userData.shared
    ) {
      child.geometry.dispose();
    }
    if (child.userData.owned) {
      const material = (child as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
    }
    if (child instanceof THREE.Light) child.dispose();
  });
  group.clear();
}
