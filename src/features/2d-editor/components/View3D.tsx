"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { packTracks, TRACK_M, type Track } from "@/lib/power-track";
import type { Appliance, Floor, Furniture, Socket } from "@/lib/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/lib/ui/card";
import { AIRCON_C, OUTDOOR_C, blowDir, type AirField } from "../airflow";
import { facingVector, matchSurface, type SurfaceGeo } from "../faces";
import { starInfo, type Chart } from "../fengshui";
import {
  body,
  floorWalls,
  furnitureParts,
  hitsWall,
  resizable,
  resizeFrom,
  sizeOf,
  turnToward,
  turned,
} from "../furniture3d";
import { pointOnWall, type Vec } from "../geometry";
import { LIGHTINGS, type Lighting } from "../lighting";
import { wallPieces } from "../panels";
import { detectRooms, roomAtFloor, roomFloors, type Rooms } from "../rooms";
import type { RoomDivider } from "../roomTypes";
import { CATALOGUE, materialById } from "../schema";
import type { Doc, Picked } from "../types";
import {
  DEFAULT_FLOOR,
  WHITE_PAINT,
  buildScene,
  fromFloor,
  toFloor,
  surfaceAtHit,
  wholeFace,
  type Door,
  type Prism,
  type Quad,
  type Scene3D,
  type Window,
} from "../walls3d";

// Window light is rectangular, which needs these lookup tables loaded once.
RectAreaLightUniformsLib.init();

/** A pointer that moves less than this between down and up is a click, not a drag. */
const CLICK_PX = 5;

const WALL = {
  // Its colour follows the plan's wall paint.
  paint: new THREE.MeshStandardMaterial({
    color: WHITE_PAINT,
    roughness: 0.92,
  }),
  // The top of an O.space wall: the plan editor's partition olive, with a light
  // seam where its panels meet. The legend card uses the same two colours.
  owallTop: new THREE.MeshBasicMaterial({
    color: "#717850",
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

const textures = new THREE.TextureLoader();
/** Sharpest texture filtering the GPU offers; set once the renderer exists. */
let anisotropy = 1;
/** Bumped when a texture arrives, so an idle view redraws to show it. */
let texturesLoaded = 0;

/** One three.js material per catalogue entry, with textures tiled every `repeatMeters`. */
const finishMaterials = new Map<string, THREE.Material>();
function finishMaterial(id: string) {
  const cached = finishMaterials.get(id);
  if (cached) return cached;
  const m = materialById.get(id);
  const series = m && CATALOGUE.series[m.series];
  if (!m || !series) return WALL.door;
  const tile = (path: string, color: boolean) => {
    // One image spans `repeatMeters` across, and as far up as its shape says:
    // the images aren't square, so a square tile would stretch them.
    const across = m.repeatMeters ?? 1;
    const t = textures.load(`/${path}`, (loaded) => {
      const { width, height } = loaded.image as {
        width: number;
        height: number;
      };
      loaded.repeat.set(1 / across, width / (across * height));
      texturesLoaded++;
    });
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

function prismMesh(p: Prism) {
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
function seamMeshes(doc: Doc) {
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
function doorMesh(d: Door, open: number, highlight: boolean) {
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
function windowMesh(w: Window, open: number, highlight: boolean) {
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

/** An aircon, ceiling fan or floor fan, facing its way. Clickable, with its id. */
function applianceMesh(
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

/** A tiling texture of the floor's joints, and how many metres one tile covers. */
function floorTexture(color: string, pattern: "plank" | "tile") {
  // plank: five 0.18 m boards, 1.2 m long, joints staggered; tile: one 0.6 m tile.
  const [w, h] = pattern === "plank" ? [1.2, 0.9] : [0.6, 0.6];
  const px = 400; // per metre
  const canvas = document.createElement("canvas");
  canvas.width = w * px;
  canvas.height = h * px;
  const g = canvas.getContext("2d")!;
  const base = new THREE.Color(color);
  const shade = (k: number) =>
    `#${base.clone().offsetHSL(0, 0, k).getHexString()}`;
  if (pattern === "tile") {
    g.fillStyle = shade(-0.08);
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = color;
    g.fillRect(2, 2, canvas.width - 4, canvas.height - 4);
  } else {
    const row = canvas.height / 5;
    for (let r = 0; r < 5; r++) {
      const joint = ((r * 0.4) % 1) * canvas.width;
      // Two boards per row, each a touch lighter or darker. Fixed, not random,
      // so the floor looks the same every time it's drawn.
      for (const [x0, k] of [
        [joint - canvas.width, 0],
        [joint, 1],
      ]) {
        g.fillStyle = shade(Math.sin((r + 1) * (k + 3) * 12.9898) * 0.03);
        g.fillRect(x0, r * row, canvas.width, row);
      }
      g.fillStyle = shade(-0.12);
      g.fillRect(0, r * row, canvas.width, 1.5);
      g.fillRect(joint - 1, r * row, 2, row);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { texture, w, h };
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
    old.dispose();
    floorCache.delete(oldKey);
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  if (floor.pattern === "plain") {
    material.color.set(floor.color);
  } else {
    const { texture, w, h } = floorTexture(floor.color, floor.pattern);
    texture.repeat.set(size[0] / w, size[1] / h);
    material.map = texture;
  }
  floorCache.set(key, material);
  return material;
}

/**
 * A room's own floor, laid over the plan's. Built from the grid cells the room
 * covers, with texture coordinates matching the plan-wide floor so the joints
 * of neighbouring rooms line up.
 */
function roomFloorMesh(
  found: Rooms,
  room: number,
  size: [number, number],
  floor: Floor,
) {
  const { nx, minX, minZ, cell } = found.grid;
  const { label } = found;
  const cells = [...found.rooms[room].cells].sort((a, b) => a - b);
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
      Math.floor(cells[c] / nx) === row &&
      label[cells[c]] === room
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
function trackMesh(t: Track, at: { x: number; y: number }) {
  const group = new THREE.Group();
  group.position.set(at.x, t.heightM, at.y);
  const d = facingVector(t.facing);
  group.rotation.y = Math.atan2(d.x, d.y); // local +z into the room, x along the face
  box([TRACK_M, 0.06, 0.008], [0, 0, 0.004], WALL.track, group);
  return group;
}

/** A wall socket, flat on its face and facing into the room. Clickable, with its id. */
function socketMesh(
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

function furnitureMesh(
  f: Furniture,
  at: { x: number; y: number },
  highlight: boolean,
  /**
   * Being moved: see-through, over green where it can go or red where it
   * can't. "misplaced": put down in a wall or outside the rooms, so it stays
   * see-through over red until it's moved clear.
   */
  moving: "ok" | "bad" | "misplaced" | null = null,
) {
  // See-through while it's moved, and while it's left somewhere it can't stay.
  const seeThrough = moving !== null;
  const material = seeThrough ? ghostMaterial : furnitureMaterial;
  const tag = { pickable: true, furnitureId: f.id };
  const group = new THREE.Group();
  group.position.set(at.x, 0, at.y);
  group.rotation.y = (-f.turnDeg * Math.PI) / 180; // clockwise from above
  const size = sizeOf(f);
  for (const p of furnitureParts(f.type, f.color, size)) {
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
function boundaryEnd(at: { x: number; y: number }) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.008, 24),
    BOUNDARY,
  );
  mesh.position.set(at.x, 0.012, at.y);
  return mesh;
}

/** A room boundary: a dashed line on the floor from `a` to `b` (3D floor, metres). */
function boundaryMesh(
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

function floorMesh(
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
function addLights(group: THREE.Group, built: Scene3D, lighting: Lighting) {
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
  group.add(sun, sun.target);

  for (const pane of built.windows) {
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
      group.add(light);
    }
  }
}

function quadMesh(q: Quad, material: THREE.Material) {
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
/** Air this fast or faster shows red. */
const FAST_MS = 1.5;
const STREAK_Y = 0.06;
const REDUCED_MOTION =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type Heat = "speed" | "temp";

/**
 * Speed (blue still, red fast) or temperature (blue at the aircon's set point,
 * red at the outdoor temperature) on the floor, with white streaks drifting
 * along the flow at its real speed. Returns `tick`, which moves the streaks
 * on, and `update`, which takes a new frame of the same grid in place so the
 * streaks carry on rather than starting over.
 */
function addAirflow(group: THREE.Group, first: AirField, heat: Heat) {
  let f = first;
  // Square root, so slow air near the edges still shows some colour.
  const level = (k: number) => Math.sqrt(Math.min(1, f.speed[k] / FAST_MS));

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
        const warm =
          heat === "temp" && f.temp
            ? (f.temp[k] - AIRCON_C) / (OUTDOOR_C - AIRCON_C)
            : level(k);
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
      const l = k < 0 ? 0 : level(k);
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

const AMBER = new THREE.MeshBasicMaterial({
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
function fengShuiMesh({ chart, known, selected }: FengShuiView) {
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
function aimArrow(doc: Doc, face: SurfaceGeo) {
  const mid = (face.from + face.to) / 2;
  const at = toFloor(
    doc,
    face.runs === "east-west" ? { x: mid, y: face.at } : { x: face.at, y: mid },
  );
  if (!at) return null;
  return floorArrow(at, facingVector(face.facing), 1.4);
}

/** True north from the middle of the grid to just past its edge. */
function northArrow(chart: Chart, northDeg: number) {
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

function clear(group: THREE.Group) {
  // Doors, windows and appliances are groups, so go all the way down.
  group.traverse((child) => {
    if (child === group) return;
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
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

/**
 * The layout in 3D. Starts looking straight down; drag to orbit, right-drag
 * to pan, scroll to zoom. Clicking a wall face, door, window or appliance
 * picks it; while `placing`, a click on the floor (fans) or a wall (aircon)
 * places one instead.
 */
export default function View3D({
  doc,
  open,
  picked,
  onPick,
  placing,
  onPlace,
  placingSocket,
  onPlaceSocket,
  onFloor,
  onMoveFurniture,
  onMoveSocket,
  focus,
  zoom,
  lowPlan,
  socketPads,
  dividers,
  lighting,
  airflow,
  heat,
  fengShui = null,
  aim = null,
  onSectionSelect,
}: {
  doc: Doc;
  /** The feng shui grid on the floor, when shown. */
  fengShui?: FengShuiView | null;
  /** A wall face to draw an arrow out of, while north is being set. */
  aim?: SurfaceGeo | null;
  /** Lens on: a floor click selects the feng shui section under it (x, z in m). */
  onSectionSelect?: (at: { x: number; y: number }) => void;
  /** How far open each door and window is, 0 to 1. */
  open: Map<string, number>;
  /** Drawn on the floor when given. */
  airflow: AirField | null;
  heat: Heat;
  picked: Picked;
  placing: Appliance["type"] | null;
  onPlace: (appliance: Omit<Appliance, "id">) => void;
  /** The kind of socket the next click on a wall face places. */
  placingSocket: Socket["type"] | null;
  onPlaceSocket: (socket: Omit<Socket, "id">) => void;
  /** The floor was clicked: which room, or -1 outside the rooms. */
  onFloor: (room: number) => void;
  /**
   * A piece of furniture was dragged, or one of its handles: where it is now
   * (drawing units), its size or turn if that changed, and whether it was let go.
   */
  onMoveFurniture: (
    id: string,
    change: Partial<Pick<Furniture, "x" | "y" | "w" | "d" | "turnDeg">>,
    done: boolean,
  ) => void;
  /** A socket was dragged along the walls: where it is now, and whether it was let go. */
  onMoveSocket: (
    id: string,
    to: Pick<Socket, "x" | "y" | "facing" | "heightM">,
    done: boolean,
  ) => void;
  /** Fly the camera to a room (its middle and size on the 3D floor), or back out to the whole plan when `room` is null. */
  focus: {
    key: number;
    room: { centre: { x: number; y: number }; radius: number } | null;
  } | null;
  /** Move the camera closer (factor under 1) or further; a new key does it again. */
  zoom: { key: number; factor: number } | null;
  lowPlan: boolean;
  /** Draw the grab pad behind each socket. */
  socketPads: boolean;
  /** The user's room boundaries: drawn on the floor, and rooms split along them. */
  dividers: readonly RoomDivider[];
  lighting: Lighting;
  onPick: (picked: Picked) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  // The piece being dragged, and whether it can be put down where it is.
  const [moving, setMoving] = useState<{ id: string; ok: boolean } | null>(
    null,
  );
  const world = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    scene: THREE.Scene;
    walls: THREE.Group;
    lights: THREE.Group;
    air: THREE.Group;
    lens: THREE.Group;
    /** The airflow on the floor, while shown. */
    flow: ReturnType<typeof addAirflow> | null;
    /** What it was drawn for: grid size and colouring. */
    airKey: string;
    framed: boolean;
    /** The plan's extent and half-size on the 3D floor, for dragging and framing. */
    size: [number, number];
    radius: number;
    rooms: Rooms | null;
  } | null>(null);
  /** Set when the scene changed, so the render loop draws the next frame. */
  const dirty = useRef(true);
  // The click handler is set up once, so it reads these through refs.
  const latest = useRef({
    doc,
    picked,
    onPick,
    placing,
    onPlace,
    placingSocket,
    onPlaceSocket,
    onFloor,
    onSectionSelect,
    onMoveFurniture,
    onMoveSocket,
  });
  useEffect(() => {
    latest.current = {
      doc,
      picked,
      onPick,
      placing,
      onPlace,
      placingSocket,
      onPlaceSocket,
      onFloor,
      onSectionSelect,
      onMoveFurniture,
      onMoveSocket,
    };
    // Any render may have changed the scene: draw the next frame.
    dirty.current = true;
  });

  useEffect(() => {
    const el = host.current!;
    // Log depth keeps the floor (1.5 mm over the ground) and finishes (1 mm off
    // their walls) from flickering into what's under them when seen from afar.
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
    });
    // Capped: past 1.5 the extra pixels cost far more than they show.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    // Neutral tone mapping keeps the catalogue colours true while taming highlights.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    anisotropy = renderer.capabilities.getMaxAnisotropy();
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    // Something for glossy and metallic finishes to reflect.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    const floorMaterial = new THREE.MeshStandardMaterial({
      color: "#dedad3",
      roughness: 1,
    });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(500, 500),
      floorMaterial,
    );
    floor.rotateX(-Math.PI / 2);
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    scene.add(floor);
    const walls = new THREE.Group();
    const lights = new THREE.Group();
    const air = new THREE.Group();
    const lens = new THREE.Group();
    scene.add(walls, lights, air, lens);

    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.05; // stay above the floor
    world.current = {
      camera,
      controls,
      scene,
      walls,
      lights,
      air,
      lens,
      flow: null,
      airKey: "",
      framed: false,
      size: [1, 1],
      radius: 5,
      rooms: null,
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      dirty.current = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    let last = performance.now();
    let seenTextures = -1;
    // Only draws when something changed: the camera moved (damping and fly-to
    // included), React updated the scene, a texture arrived, or air is flowing.
    renderer.setAnimationLoop((now) => {
      const flow = world.current?.flow;
      // Capped, so a backgrounded tab doesn't fling the streaks on return.
      flow?.tick(Math.min((now - last) / 1000, 0.05));
      last = now;
      const moved = controls.update();
      if (!moved && !flow && !dirty.current && seenTextures === texturesLoaded)
        return;
      dirty.current = false;
      seenTextures = texturesLoaded;
      renderer.render(scene, camera);
    });

    let down: { x: number; y: number } | null = null;
    /** A piece of furniture or a socket being dragged. */
    let drag:
      | {
          kind: "furniture";
          id: string;
          /** Where on the piece it was grabbed. */
          grab: { x: number; y: number };
          /** The walls it can't go into, worked out once per drag. */
          walls: Vec[][];
          /** Where it was picked up from, to go back to if let go somewhere it can't stay. */
          from: { x: number; y: number };
          to: { x: number; y: number } | null;
        }
      | {
          kind: "socket";
          id: string;
          to: Pick<Socket, "x" | "y" | "facing" | "heightM"> | null;
        }
      | {
          kind: "resize";
          id: string;
          /** The handle grabbed: its side across and deep, -1, 0 or 1. */
          sx: -1 | 0 | 1;
          sz: -1 | 0 | 1;
          /** The opposite handle, on the 3D floor: it stays put. */
          anchor: Vec;
          walls: Vec[][];
          to: Pick<Furniture, "x" | "y" | "w" | "d"> | null;
        }
      | {
          kind: "rotate";
          id: string;
          /** The piece's middle, on the 3D floor: it turns about it. */
          centre: Vec;
          walls: Vec[][];
          to: Pick<Furniture, "turnDeg"> | null;
        }
      | null = null;
    const rayAt = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        camera,
      );
      return ray;
    };
    /** The point on the ground under the pointer, on the 3D floor. */
    const groundAt = (e: PointerEvent) => {
      const p = rayAt(e).ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        new THREE.Vector3(),
      );
      return p && { x: p.x, y: p.z };
    };
    /** The wall face under the pointer as a socket position, ignoring the socket `except`. */
    const wallSpot = (e: PointerEvent, except?: string) => {
      const { doc } = latest.current;
      const hit = rayAt(e)
        .intersectObjects(walls.children)
        .find(
          (h) =>
            (h.object.userData.pickable || h.object.userData.floor) &&
            // Not the socket being moved; when none is, any socket counts.
            !(except && h.object.userData.socketId === except),
        );
      const tag = hit?.object.userData ?? {};
      if (
        !hit?.face ||
        tag.floor ||
        tag.openingId ||
        tag.applianceId ||
        tag.socketId ||
        tag.furnitureId
      ) {
        return null;
      }
      const n = hit.face.normal
        .clone()
        .transformDirection(hit.object.matrixWorld);
      const surface = surfaceAtHit(doc, hit.point.toArray(), n.toArray());
      const at = fromFloor(doc, { x: hit.point.x, y: hit.point.z });
      if (!surface || !at) return null;
      // On the face itself, at the height that was pointed at.
      if (surface.runs === "east-west") at.y = surface.at;
      else at.x = surface.at;
      const top = (doc.ceilingHeightM ?? 2.4) - 0.1;
      const heightM =
        Math.round(Math.min(top, Math.max(0.1, hit.point.y)) * 100) / 100;
      return { ...at, facing: surface.facing, heightM };
    };
    /** The room a piece's middle is in, or -1. */
    const roomOfPiece = (f: { x: number; y: number }) => {
      const rooms = world.current?.rooms;
      const at = toFloor(latest.current.doc, f);
      return rooms && at ? roomAtFloor(rooms, at) : -1;
    };
    /** Whether a piece can be put down here: in a room, clear of the walls. */
    const placeable = (
      f: Pick<Furniture, "type" | "turnDeg" | "x" | "y" | "w" | "d">,
      walls: Vec[][],
    ) => roomOfPiece(f) >= 0 && !hitsWall(latest.current.doc, f, walls);
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      const { doc, placing, placingSocket } = latest.current;
      if (placing || placingSocket) return;
      const hits = rayAt(e).intersectObjects(walls.children);
      // A picked piece's handles are drawn over it, so they come first.
      const handle = hits.find(
        (h) => h.object.userData.resizeId || h.object.userData.rotateId,
      )?.object.userData;
      const sized = doc.furniture?.find(
        (f) => f.id === (handle?.resizeId ?? handle?.rotateId),
      );
      const centre = sized && toFloor(doc, sized);
      if (handle?.rotateId && sized && centre) {
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        drag = {
          kind: "rotate",
          id: sized.id,
          centre,
          walls: floorWalls(doc),
          to: null,
        };
        return;
      }
      if (handle && sized && centre) {
        const { w, d } = sizeOf(sized);
        const back = turned(
          sized.turnDeg,
          (-handle.sx * w) / 2,
          (-handle.sz * d) / 2,
        );
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        drag = {
          kind: "resize",
          id: sized.id,
          sx: handle.sx,
          sz: handle.sz,
          anchor: { x: centre.x + back.x, y: centre.y + back.y },
          walls: floorWalls(doc),
          to: null,
        };
        return;
      }
      const grabbed = hits.find(
        (h) => h.object.userData.furnitureId || h.object.userData.socketId,
      );
      const socketId = grabbed?.object.userData.socketId;
      if (socketId) {
        // Grabbing a socket moves it along the walls; it doesn't turn the camera.
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        drag = { kind: "socket", id: socketId, to: null };
        return;
      }
      const piece = grabbed;
      const ground = groundAt(e);
      const furniture = doc.furniture?.find(
        (f) => f.id === piece?.object.userData.furnitureId,
      );
      const at = furniture && toFloor(doc, furniture);
      if (!furniture || !at || !ground) return;
      // Grabbing a piece moves it; it doesn't turn the camera.
      controls.enabled = false;
      renderer.domElement.setPointerCapture(e.pointerId);
      drag = {
        kind: "furniture",
        id: furniture.id,
        grab: { x: at.x - ground.x, y: at.y - ground.y },
        walls: floorWalls(doc),
        from: { x: furniture.x, y: furniture.y },
        to: null,
      };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || !down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) <= CLICK_PX)
        return;
      if (drag.kind === "socket") {
        const to = wallSpot(e, drag.id);
        if (!to) return;
        drag.to = to;
        latest.current.onMoveSocket(drag.id, to, false);
        return;
      }
      if (drag.kind === "rotate") {
        const { id, centre, walls } = drag;
        const { doc } = latest.current;
        const piece = doc.furniture?.find((f) => f.id === id);
        const ground = groundAt(e);
        if (!piece || !ground) return;
        const change = { turnDeg: turnToward(centre, ground) };
        if (change.turnDeg === piece.turnDeg) return;
        drag.to = change;
        setMoving({ id, ok: placeable({ ...piece, ...change }, walls) });
        latest.current.onMoveFurniture(id, change, false);
        return;
      }
      if (drag.kind === "resize") {
        const { id, anchor, sx, sz, walls } = drag;
        const { doc } = latest.current;
        const piece = doc.furniture?.find((f) => f.id === id);
        const ground = groundAt(e);
        const size =
          piece && ground && resizeFrom(piece, anchor, ground, sx, sz);
        const at = size && fromFloor(doc, size.centre);
        if (!piece || !size || !at) return;
        const was = sizeOf(piece);
        if (size.w === was.w && size.d === was.d) return;
        // Over a wall it goes see-through over red, as when it's moved.
        const change = { ...at, w: size.w, d: size.d };
        drag.to = change;
        setMoving({ id, ok: placeable({ ...piece, ...change }, walls) });
        latest.current.onMoveFurniture(id, change, false);
        return;
      }
      const ground = groundAt(e);
      const w = world.current;
      if (!ground || !w) return;
      // In steps of 5 cm, and not off the plan.
      const snap = (v: number, half: number) =>
        Math.max(-half, Math.min(half, Math.round(v / 0.05) * 0.05));
      const { doc } = latest.current;
      const id = drag.id;
      const piece = doc.furniture?.find((f) => f.id === id);
      const want = fromFloor(doc, {
        x: snap(ground.x + drag.grab.x, w.size[0] / 2),
        y: snap(ground.y + drag.grab.y, w.size[1] / 2),
      });
      if (!want || !piece) return;
      // It follows the pointer anywhere, over walls too, see-through and
      // over green where it can be put down or red where it can't.
      if (want.x === piece.x && want.y === piece.y) return;
      drag.to = want;
      setMoving({ id, ok: placeable({ ...piece, ...want }, drag.walls) });
      latest.current.onMoveFurniture(id, want, false);
    };
    /** End a drag. Says whether there was one that moved something. */
    const finishDrag = () => {
      const dragged = drag;
      drag = null;
      controls.enabled = true;
      if (!dragged?.to) return false;
      down = null;
      if (dragged.kind === "socket" && dragged.to) {
        latest.current.onMoveSocket(dragged.id, dragged.to, true);
      } else if (dragged.kind !== "socket" && dragged.to) {
        // It stays where it's let go, even in a wall (it's then shown red),
        // and is picked, so its yellow box shows.
        latest.current.onMoveFurniture(dragged.id, dragged.to, true);
        latest.current.onPick({ kind: "furniture", id: dragged.id });
      }
      setMoving(null);
      return true;
    };
    // Interrupted (a system gesture, a lost pointer): it ends where it is,
    // as if let go, so the camera and undo don't stay mid-drag.
    const onCancel = () => {
      finishDrag();
      down = null;
    };
    const onUp = (e: PointerEvent) => {
      if (finishDrag()) return;
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > CLICK_PX) return;
      const ray = rayAt(e);
      const { doc, picked, onPick, placing, onPlace } = latest.current;
      const { placingSocket, onPlaceSocket, onFloor, onSectionSelect } =
        latest.current;
      const hit = ray
        .intersectObjects(walls.children)
        .find((h) => h.object.userData.pickable || h.object.userData.floor);
      const { openingId, applianceId, socketId, furnitureId, floor } =
        hit?.object.userData ?? {};
      const n =
        hit?.face &&
        hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      const surface =
        hit &&
        n &&
        !openingId &&
        !applianceId &&
        !socketId &&
        !furnitureId &&
        !floor
          ? surfaceAtHit(doc, hit.point.toArray(), n.toArray())
          : null;
      if (placingSocket) {
        const spot = wallSpot(e);
        if (spot) onPlaceSocket({ type: placingSocket, ...spot });
        return;
      }
      if (placing) {
        if (!hit) return;
        if (placing !== "aircon" && floor) {
          const at = fromFloor(doc, { x: hit.point.x, y: hit.point.z });
          if (at) {
            onPlace({
              type: placing,
              ...at,
              facing: "south",
              ...(placing === "floor-fan" && { turnDeg: 180 }),
            });
          }
        } else if (placing === "aircon" && surface) {
          // On the face itself, blowing out of it.
          const at = fromFloor(doc, { x: hit.point.x, y: hit.point.z })!;
          if (surface.runs === "east-west") at.y = surface.at;
          else at.x = surface.at;
          onPlace({ type: "aircon", ...at, facing: surface.facing });
        }
        return;
      }
      if (openingId) return onPick({ kind: "opening", id: openingId });
      if (applianceId) return onPick({ kind: "appliance", id: applianceId });
      if (socketId) return onPick({ kind: "socket", id: socketId });
      if (furnitureId) return onPick({ kind: "furniture", id: furnitureId });
      if (floor && hit) {
        onSectionSelect?.({ x: hit.point.x, y: hit.point.z });
        const found = world.current?.rooms;
        onFloor(
          found ? roomAtFloor(found, { x: hit.point.x, y: hit.point.z }) : -1,
        );
        return;
      }
      if (!surface) return onPick(null);
      // Clicking a chosen face deselects it. Otherwise shift or ctrl adds the
      // face to the ones chosen, and a plain click chooses just this one.
      const now = picked?.kind === "face" ? picked.surfaces : [];
      const there = now.some((s) => matchSurface(s, [surface]));
      const more = e.shiftKey || e.ctrlKey || e.metaKey;
      const next = there
        ? now.filter((s) => !matchSurface(s, [surface]))
        : more
          ? [...now, surface]
          : [surface];
      onPick(next.length ? { kind: "face", surfaces: next } : null);
    };
    // Captured, so a grabbed piece of furniture is seen before the orbit controls.
    renderer.domElement.addEventListener("pointerdown", onDown, true);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onCancel);

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      clear(walls);
      clear(lights);
      clear(air);
      clear(lens);
      scene.environment?.dispose();
      floor.geometry.dispose();
      floorMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      world.current = null;
    };
  }, []);

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.walls);
    clear(w.lights);
    const built = buildScene(doc, lowPlan);
    if (!built) return;
    const preset = LIGHTINGS[lighting];
    w.scene.background = new THREE.Color(preset.sky);
    w.scene.environmentIntensity = preset.reflections;
    addLights(w.lights, built, lighting);
    WALL.paint.color.set(doc.wallPaint ?? WHITE_PAINT);
    const base = doc.floor ?? DEFAULT_FLOOR;
    w.walls.add(floorMesh(built.size, base));
    // Rooms with a floor of their own are laid over the plan's.
    const found = detectRooms(doc, dividers);
    if (found) {
      roomFloors(doc, found).forEach((f, i) => {
        if (f.color !== base.color || f.pattern !== base.pattern) {
          w.walls.add(roomFloorMesh(found, i, built.size, f));
        }
      });
    }
    w.size = built.size;
    w.radius = built.radius;
    w.rooms = found;
    const isPicked = (
      kind: "opening" | "appliance" | "socket" | "furniture",
      id: string,
    ) => picked?.kind === kind && picked.id === id;
    for (const d of built.doors) {
      w.walls.add(doorMesh(d, open.get(d.id) ?? 1, isPicked("opening", d.id)));
    }
    for (const pane of built.windows) {
      if (!pane.openable) continue;
      const on = isPicked("opening", pane.id);
      w.walls.add(windowMesh(pane, open.get(pane.id) ?? 1, on));
    }
    for (const a of doc.appliances ?? []) {
      const at = toFloor(doc, a);
      if (!at) continue;
      const ceiling = doc.ceilingHeightM!;
      w.walls.add(
        ...applianceMesh(a, at, ceiling, isPicked("appliance", a.id)),
      );
    }
    const m = doc.scale?.metresPerUnit;
    for (const t of m ? packTracks(doc.sockets ?? [], m) : []) {
      const mid = (t.from + t.to) / 2;
      const at = toFloor(
        doc,
        t.facing === "north" || t.facing === "south"
          ? { x: mid, y: t.at }
          : { x: t.at, y: mid },
      );
      if (at) w.walls.add(trackMesh(t, at));
    }
    for (const s of doc.sockets ?? []) {
      const at = toFloor(doc, s);
      if (at)
        w.walls.add(socketMesh(s, at, isPicked("socket", s.id), socketPads));
    }
    // Pieces put down in a wall or outside the rooms are shown red.
    const blockers = doc.furniture?.length ? floorWalls(doc) : [];
    for (const f of doc.furniture ?? []) {
      const at = toFloor(doc, f);
      if (at) {
        const misplaced =
          !found || roomAtFloor(found, at) < 0 || hitsWall(doc, f, blockers);
        const state =
          moving?.id === f.id
            ? moving.ok
              ? "ok"
              : "bad"
            : misplaced
              ? "misplaced"
              : null;
        w.walls.add(
          ...furnitureMesh(f, at, isPicked("furniture", f.id), state),
        );
      }
    }
    for (const p of built.prisms) {
      const mesh = prismMesh(p);
      mesh.userData.pickable = !p.glass;
      w.walls.add(mesh);
    }
    // `add` with nothing to add logs an error, so one at a time.
    for (const seam of seamMeshes(doc)) w.walls.add(seam);
    for (const f of built.finishes) {
      const mesh = quadMesh(f, finishMaterial(f.material));
      mesh.userData.pickable = true;
      w.walls.add(mesh);
    }
    if (picked?.kind === "face") {
      for (const surface of picked.surfaces) {
        const face = wholeFace(doc, surface);
        if (face) w.walls.add(quadMesh(face, WALL.highlight));
      }
    }

    if (!w.framed) {
      // Straight down over the middle, far enough to see everything.
      const fit = built.radius / Math.tan((w.camera.fov * Math.PI) / 360);
      w.camera.position.set(0, fit * 1.2 + 2, 0.001);
      w.controls.target.set(0, 0, 0);
      w.framed = true;
    }
    for (const d of dividers) {
      const a = toFloor(doc, d.a);
      const b = toFloor(doc, d.b);
      if (a && b) w.walls.add(boundaryMesh(a, b));
    }
  }, [doc, open, picked, lowPlan, lighting, socketPads, dividers, moving]);

  // Fly the camera to a room, or back out to the whole plan.
  useEffect(() => {
    const w = world.current;
    if (!focus || !w) return;
    const { camera, controls } = w;
    const rise = new THREE.Vector3(0, 0.85, 0.75).normalize();
    const radius = focus.room ? focus.room.radius : w.radius;
    const target = focus.room
      ? new THREE.Vector3(focus.room.centre.x, 0.8, focus.room.centre.y)
      : new THREE.Vector3(0, 0, 0);
    const reach = (radius / Math.tan((camera.fov * Math.PI) / 360)) * 1.15 + 1;
    const goal = target.clone().addScaledVector(rise, reach);
    const [p0, t0] = [camera.position.clone(), controls.target.clone()];
    const begun = performance.now();
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const step = (now: number) => {
      const k = quick ? 1 : Math.min(1, (now - begun) / 500);
      const e = 1 - Math.pow(1 - k, 3);
      camera.position.lerpVectors(p0, goal, e);
      controls.target.lerpVectors(t0, target, e);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [focus]);

  useEffect(() => {
    const w = world.current;
    if (!zoom || !w) return;
    const { camera, controls } = w;
    const offset = camera.position.clone().sub(controls.target);
    // No closer than a metre, no further than a few homes away.
    offset.setLength(
      THREE.MathUtils.clamp(offset.length() * zoom.factor, 1, w.radius * 8),
    );
    camera.position.copy(controls.target).add(offset);
    controls.update();
    dirty.current = true;
  }, [zoom]);

  // Apart from the walls, so a new airflow (each step of a fan's slider)
  // only redraws the air.
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    // A new frame of the same grid updates in place, so the streaks carry on.
    const key = airflow ? `${airflow.nx}x${airflow.nz}|${heat}` : "";
    if (airflow && w.flow && key === w.airKey) {
      w.flow.update(airflow);
      return;
    }
    clear(w.air);
    w.flow = airflow && addAirflow(w.air, airflow, heat);
    w.airKey = key;
  }, [airflow, heat]);

  // The feng shui grid, the walls of the chosen part, and the arrows.
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.lens);
    if (fengShui) {
      w.lens.add(fengShuiMesh(fengShui));
      const { chart, known, selected } = fengShui;
      if (known && doc.northDeg !== undefined) {
        w.lens.add(northArrow(chart, doc.northDeg));
      }
      const sector = selected !== null ? chart.sectors[selected] : null;
      if (sector && !sector.missing && sector.roomy) {
        for (const { surface } of sector.walls) {
          const face = wholeFace(doc, surface);
          if (face) w.lens.add(quadMesh(face, AMBER));
        }
      }
    }
    const arrow = aim && aimArrow(doc, aim);
    if (arrow) w.lens.add(arrow);
  }, [doc, fengShui, aim]);

  return (
    <>
      <div
        ref={host}
        className={`absolute inset-0 ${placing || placingSocket ? "cursor-crosshair" : ""}`}
      />
      <WallLegend />
    </>
  );
}

/** What the two kinds of wall look like. Lets clicks through to the view. */
function WallLegend() {
  return (
    <Card size="sm" className="pointer-events-none absolute top-3 right-3 z-10">
      <CardHeader>
        <CardTitle>Wall types</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-1.5">
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-3 w-8 justify-center rounded-xs bg-[#717850]"
            >
              <span className="w-0.5 bg-[#e4e6d6]" />
            </span>
            O-space wall
          </li>
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-3 w-8 rounded-xs border border-input bg-card"
            />
            Plan wall
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}
