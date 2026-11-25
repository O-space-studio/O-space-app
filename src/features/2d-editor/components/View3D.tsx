"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { packTracks } from "@/lib/power-track";
import type { Appliance, Socket } from "@/lib/schema";
import type { AirField } from "../airflow";
import { matchSurface, type SurfaceGeo } from "../faces";
import { LIGHTINGS, type Lighting } from "../lighting";
import { detectRooms, roomAtFloor, roomFloors, type Rooms } from "../rooms";
import type { Vec } from "../geometry";
import type { RoomDivider } from "../roomTypes";
import type { Doc, Picked } from "../types";
import {
  DEFAULT_FLOOR,
  WHITE_PAINT,
  buildScene,
  fromFloor,
  toFloor,
  surfaceAtHit,
  wholeFace,
} from "../walls3d";

import {
  AMBER,
  WALL,
  addAirflow,
  addLights,
  aimArrow,
  applianceMesh,
  boundaryEnd,
  boundaryMesh,
  clear,
  doorMesh,
  fengShuiMesh,
  finishMaterial,
  floorMesh,
  furnitureMesh,
  northArrow,
  prismMesh,
  quadMesh,
  roomFloorMesh,
  setAnisotropy,
  socketMesh,
  texturesLoaded,
  trackMesh,
  windowMesh,
  type FengShuiView,
  type Heat,
} from "../scene3d";

/** A pointer that moves less than this between down and up is a click, not a drag. */
const CLICK_PX = 5;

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
  lowPlan,
  socketPads,
  dividers,
  drawing,
  onFloorPoint,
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
  /** A piece of furniture was dragged: where it is now (drawing units), and whether it was let go. */
  onMoveFurniture: (
    id: string,
    at: { x: number; y: number },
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
  lowPlan: boolean;
  /** Draw the grab pad behind each socket. */
  socketPads: boolean;
  /** The user's room boundaries: drawn on the floor, and rooms split along them. */
  dividers: readonly RoomDivider[];
  /** Drawing a room boundary: where it starts once the first point is down. */
  drawing: { from: Vec | null } | null;
  /** While `drawing`, the floor was clicked here (drawing units). */
  onFloorPoint: (at: Vec) => void;
  lighting: Lighting;
  onPick: (picked: Picked) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    scene: THREE.Scene;
    /** Walls, finishes and floors: rebuilt only when the plan's geometry changes. */
    shell: THREE.Group;
    /** Doors, windows, appliances, sockets, furniture and highlights. */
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
    drawing,
    onFloorPoint,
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
      drawing,
      onFloorPoint,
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
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Reading back every shader's compile log is slow; only worth it in dev.
    renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    setAnisotropy(renderer.capabilities.getMaxAnisotropy());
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
    const shell = new THREE.Group();
    const walls = new THREE.Group();
    const lights = new THREE.Group();
    const air = new THREE.Group();
    const lens = new THREE.Group();
    scene.add(shell, walls, lights, air, lens);
    /** Everything a click can land on. */
    const pickable = () => [...shell.children, ...walls.children];

    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.05; // stay above the floor
    world.current = {
      camera,
      controls,
      scene,
      shell,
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
          to: { x: number; y: number } | null;
        }
      | {
          kind: "socket";
          id: string;
          to: Pick<Socket, "x" | "y" | "facing" | "heightM"> | null;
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
        .intersectObjects(pickable())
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
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      const { doc, placing, placingSocket, drawing } = latest.current;
      if (placing || placingSocket || drawing) return;
      const grabbed = rayAt(e)
        .intersectObjects(walls.children)
        .find(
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
      const ground = groundAt(e);
      const w = world.current;
      if (!ground || !w) return;
      // In steps of 5 cm, and not off the plan.
      const snap = (v: number, half: number) =>
        Math.max(-half, Math.min(half, Math.round(v / 0.05) * 0.05));
      const to = fromFloor(latest.current.doc, {
        x: snap(ground.x + drag.grab.x, w.size[0] / 2),
        y: snap(ground.y + drag.grab.y, w.size[1] / 2),
      });
      if (!to) return;
      drag.to = to;
      latest.current.onMoveFurniture(drag.id, to, false);
    };
    const onUp = (e: PointerEvent) => {
      const dragged = drag;
      drag = null;
      controls.enabled = true;
      if (dragged?.to) {
        down = null;
        if (dragged.kind === "socket" && dragged.to) {
          latest.current.onMoveSocket(dragged.id, dragged.to, true);
        } else if (dragged.kind === "furniture" && dragged.to) {
          latest.current.onMoveFurniture(dragged.id, dragged.to, true);
        }
        return;
      }
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > CLICK_PX) return;
      if (latest.current.drawing) {
        // Drawing a room boundary: every click is a point on the floor.
        const ground = groundAt(e);
        const at = ground && fromFloor(latest.current.doc, ground);
        if (at) latest.current.onFloorPoint(at);
        return;
      }
      const ray = rayAt(e);
      const { doc, picked, onPick, placing, onPlace } = latest.current;
      const { placingSocket, onPlaceSocket, onFloor, onSectionSelect } =
        latest.current;
      const hit = ray
        .intersectObjects(pickable())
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
      // Shift or ctrl adds the face to the ones picked, or takes it off again.
      const more = e.shiftKey || e.ctrlKey || e.metaKey;
      const kept = picked?.kind === "face" && more ? picked.surfaces : [];
      const there = kept.some((s) => matchSurface(s, [surface]));
      onPick({
        kind: "face",
        surfaces: there
          ? kept.filter((s) => !matchSurface(s, [surface]))
          : [...kept, surface],
      });
    };
    // Captured, so a grabbed piece of furniture is seen before the orbit controls.
    renderer.domElement.addEventListener("pointerdown", onDown, true);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      clear(shell);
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

  // Only the plan's geometry and look; furniture, sockets and selection
  // changing don't rebuild the walls.
  const {
    nodes,
    walls,
    openings,
    surfaces,
    scale,
    ceilingHeightM,
    underlay,
    floor,
    wallPaint,
    roomFloors: savedFloors,
  } = doc;
  const shellDoc: Doc = useMemo(
    () => ({
      nodes,
      walls,
      openings,
      surfaces,
      scale,
      ceilingHeightM,
      underlay,
      floor,
      wallPaint,
      roomFloors: savedFloors,
    }),
    [
      nodes,
      walls,
      openings,
      surfaces,
      scale,
      ceilingHeightM,
      underlay,
      floor,
      wallPaint,
      savedFloors,
    ],
  );

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.shell);
    clear(w.lights);
    const built = buildScene(shellDoc, lowPlan);
    if (!built) return;
    const preset = LIGHTINGS[lighting];
    w.scene.background = new THREE.Color(preset.sky);
    w.scene.environmentIntensity = preset.reflections;
    addLights(w.lights, built, lighting);
    WALL.paint.color.set(shellDoc.wallPaint ?? WHITE_PAINT);
    const base = shellDoc.floor ?? DEFAULT_FLOOR;
    // Floor only inside the rooms, so none shows outside the outer walls;
    // with no closed rooms yet, the whole plan gets one.
    const found = detectRooms(shellDoc, dividers);
    if (found) {
      roomFloors(shellDoc, found).forEach((f, i) =>
        w.shell.add(roomFloorMesh(found, i, built.size, f)),
      );
    } else {
      w.shell.add(floorMesh(built.size, base));
    }
    w.size = built.size;
    w.radius = built.radius;
    w.rooms = found;
    for (const p of built.prisms) {
      const mesh = prismMesh(p);
      mesh.userData.pickable = !p.glass;
      w.shell.add(mesh);
    }
    for (const f of built.finishes) {
      const mesh = quadMesh(f, finishMaterial(f.material));
      mesh.userData.pickable = true;
      w.shell.add(mesh);
    }
    if (!w.framed) {
      // Straight down over the middle, far enough to see everything.
      const fit = built.radius / Math.tan((w.camera.fov * Math.PI) / 360);
      w.camera.position.set(0, fit * 1.2 + 2, 0.001);
      w.controls.target.set(0, 0, 0);
      w.framed = true;
    }
  }, [shellDoc, lowPlan, lighting, dividers]);

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.walls);
    // The same scene as the shell's, from buildScene's cache.
    const built = buildScene(doc, lowPlan);
    if (!built) return;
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
    for (const f of doc.furniture ?? []) {
      const at = toFloor(doc, f);
      if (at) w.walls.add(...furnitureMesh(f, at, isPicked("furniture", f.id)));
    }
    if (picked?.kind === "face") {
      for (const surface of picked.surfaces) {
        const face = wholeFace(doc, surface);
        if (face) w.walls.add(quadMesh(face, WALL.highlight));
      }
    }
    for (const d of dividers) {
      const a = toFloor(doc, d.a);
      const b = toFloor(doc, d.b);
      if (a && b) w.walls.add(boundaryMesh(a, b));
    }
    const start = drawing?.from && toFloor(doc, drawing.from);
    if (start) w.walls.add(boundaryEnd(start));
  }, [doc, open, picked, lowPlan, socketPads, dividers, drawing]);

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
    <div
      ref={host}
      className={`absolute inset-0 ${placing || placingSocket || drawing ? "cursor-crosshair" : ""}`}
    />
  );
}
