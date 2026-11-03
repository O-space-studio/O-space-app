"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import type { AirField } from "../airflow";
import type { SurfaceGeo } from "../faces";
import { LIGHTINGS, type Lighting } from "../lighting";
import { CATALOGUE, materialById } from "../schema";
import type { Doc } from "../types";
import {
  buildScene,
  surfaceAtHit,
  wholeFace,
  type Prism,
  type Quad,
  type Scene3D,
} from "../walls3d";

// Window light is rectangular, which needs these lookup tables loaded once.
RectAreaLightUniformsLib.init();

/** A pointer that moves less than this between down and up is a click, not a drag. */
const CLICK_PX = 5;

const WALL = {
  user: new THREE.MeshStandardMaterial({ color: "#ece8e1", roughness: 0.9 }),
  imported: new THREE.MeshStandardMaterial({ color: "#b4b1ac", roughness: 1 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: "#bfe3f2",
    roughness: 0.05,
    transparent: true,
    opacity: 0.35,
  }),
  highlight: new THREE.MeshBasicMaterial({
    color: "#3b82f6",
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  }),
};

const textures = new THREE.TextureLoader();
/** Sharpest texture filtering the GPU offers; set once the renderer exists. */
let anisotropy = 1;

/** One three.js material per catalogue entry, with textures tiled every `repeatMeters`. */
const finishMaterials = new Map<string, THREE.Material>();
function finishMaterial(id: string) {
  const cached = finishMaterials.get(id);
  if (cached) return cached;
  const m = materialById.get(id);
  const series = m && CATALOGUE.series[m.series];
  if (!m || !series) return WALL.user;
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
  const mesh = new THREE.Mesh(
    geometry,
    p.glass ? WALL.glass : p.origin === "user" ? WALL.user : WALL.imported,
  );
  // Glass lets the sun through.
  mesh.castShadow = !p.glass;
  mesh.receiveShadow = true;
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

/** Arrows point along +x before they're turned. */
const ARROW = new THREE.ConeGeometry(0.05, 0.22, 8).rotateZ(-Math.PI / 2);
const ARROW_MATERIAL = new THREE.MeshBasicMaterial({ color: "#1e293b" });
/** Arrows every this many metres across the floor. */
const ARROW_EVERY_M = 0.5;

/** Speed on the floor, blue (still) to red (fast), with arrows along the flow. */
function addAirflow(group: THREE.Group, f: AirField) {
  let top = 0;
  for (let k = 0; k < f.speed.length; k++) top = Math.max(top, f.speed[k]);
  // Square root, so slow air near the edges still shows some colour.
  const level = (k: number) => (top ? Math.sqrt(f.speed[k] / top) : 0);

  const pixels = new Uint8Array(f.nx * f.nz * 4);
  const colour = new THREE.Color();
  for (let j = 0; j < f.nz; j++) {
    for (let i = 0; i < f.nx; i++) {
      const k = j * f.nx + i;
      if (!f.inside[k]) continue;
      colour.setHSL(0.66 * (1 - level(k)), 0.85, 0.5, THREE.SRGBColorSpace);
      // Texture rows run south to north once the plane is laid flat.
      const px = ((f.nz - 1 - j) * f.nx + i) * 4;
      pixels.set([colour.r * 255, colour.g * 255, colour.b * 255, 170], px);
    }
  }
  const map = new THREE.DataTexture(pixels, f.nx, f.nz);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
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

  const step = Math.max(1, Math.round(ARROW_EVERY_M / f.cell));
  const at: number[] = [];
  for (let j = step >> 1; j < f.nz; j += step) {
    for (let i = step >> 1; i < f.nx; i += step) {
      const k = j * f.nx + i;
      if (f.inside[k] && level(k) > 0.1) at.push(k);
    }
  }
  const arrows = new THREE.InstancedMesh(ARROW, ARROW_MATERIAL, at.length);
  const m = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  at.forEach((k, n) => {
    const i = k % f.nx;
    const j = (k - i) / f.nx;
    turn.setFromAxisAngle(up, Math.atan2(-f.vz[k], f.vx[k]));
    m.compose(
      new THREE.Vector3(
        f.x0 + (i + 0.5) * f.cell,
        0.1,
        f.z0 + (j + 0.5) * f.cell,
      ),
      turn,
      new THREE.Vector3().setScalar(0.5 + level(k)),
    );
    arrows.setMatrixAt(n, m);
  });
  group.add(arrows);
}

function clear(group: THREE.Group) {
  for (const child of group.children) {
    if (child instanceof THREE.InstancedMesh) child.dispose();
    else if (child instanceof THREE.Mesh) child.geometry.dispose();
    if (child.userData.owned) {
      const material = (child as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
    }
    if (child instanceof THREE.Light) child.dispose();
  }
  group.clear();
}

/**
 * The layout in 3D. Starts looking straight down; drag to orbit, right-drag
 * to pan, scroll to zoom. Clicking a wall face picks it.
 */
export default function View3D({
  doc,
  picked,
  onPick,
  lowPlan,
  lighting,
  airflow,
}: {
  doc: Doc;
  /** Drawn on the floor when given. */
  airflow: AirField | null;
  picked: SurfaceGeo | null;
  lowPlan: boolean;
  lighting: Lighting;
  onPick: (surface: SurfaceGeo | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    scene: THREE.Scene;
    walls: THREE.Group;
    lights: THREE.Group;
    air: THREE.Group;
    framed: boolean;
  } | null>(null);
  // The click handler is set up once, so it reads these through refs.
  const latest = useRef({ doc, onPick });
  useEffect(() => {
    latest.current = { doc, onPick };
  });

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    // Neutral tone mapping keeps the catalogue colours true while taming highlights.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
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
      color: "#c9c3b9",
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
    scene.add(walls, lights, air);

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
      framed: false,
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > CLICK_PX) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        camera,
      );
      const hit = ray
        .intersectObjects(walls.children)
        .find((h) => h.object.userData.pickable);
      const { doc, onPick } = latest.current;
      if (!hit?.face) return onPick(null);
      const n = hit.face.normal
        .clone()
        .transformDirection(hit.object.matrixWorld);
      onPick(surfaceAtHit(doc, hit.point.toArray(), n.toArray()));
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      clear(walls);
      clear(lights);
      clear(air);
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
    clear(w.air);
    if (airflow) addAirflow(w.air, airflow);
    const built = buildScene(doc, lowPlan);
    if (!built) return;
    const preset = LIGHTINGS[lighting];
    w.scene.background = new THREE.Color(preset.sky);
    w.scene.environmentIntensity = preset.reflections;
    addLights(w.lights, built, lighting);
    for (const p of built.prisms) {
      const mesh = prismMesh(p);
      mesh.userData.pickable = !p.glass;
      w.walls.add(mesh);
    }
    for (const f of built.finishes) {
      const mesh = quadMesh(f, finishMaterial(f.material));
      mesh.userData.pickable = true;
      w.walls.add(mesh);
    }
    const face = picked && wholeFace(doc, picked);
    if (face) w.walls.add(quadMesh(face, WALL.highlight));

    if (!w.framed) {
      // Straight down over the middle, far enough to see everything.
      const fit = built.radius / Math.tan((w.camera.fov * Math.PI) / 360);
      w.camera.position.set(0, fit * 1.2 + 2, 0.001);
      w.controls.target.set(0, 0, 0);
      w.framed = true;
    }
  }, [doc, picked, lowPlan, lighting, airflow]);

  return <div ref={host} className="absolute inset-0" />;
}
