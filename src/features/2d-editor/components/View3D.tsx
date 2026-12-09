"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { packTracks } from "@/lib/power-track";
import type { Appliance, Furniture, Socket } from "@/lib/schema";
import type { AirField } from "../airflow";
import { matchSurface, type SurfaceGeo } from "../faces";
import {
  floorWalls,
  hitsWall,
  resizeFrom,
  sizeOf,
  turnToward,
  turned,
} from "../furniture3d";
import type { Vec } from "../geometry";
import { LIGHTINGS, type Lighting } from "../lighting";
import { detectRooms, roomAtFloor, roomFloors, type Rooms } from "../rooms";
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
  seamMeshes,
  setAnisotropy,
  socketMesh,
  texturesLoaded,
  texturesRequested,
  trackMesh,
  windowMesh,
  type FengShuiView,
} from "../scene3d";
import { ViewBusy } from "./ViewBusy";
import type { Heat } from "../analysis";

/** A pointer that moves less than this between down and up is a click, not a drag. */
const CLICK_PX = 5;

/** How far back the camera stands to fit a room or home of this radius (m). */
const reach = (radius: number, fov: number) =>
  (radius / Math.tan((fov * Math.PI) / 360)) * 1.15 + 1;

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
  onZoomLevel,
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
  /**
   * Move the camera closer (factor under 1) or further, or to a zoom level
   * (1 shows the whole home, 2 is twice as close); a new key does it again.
   */
  zoom: { key: number; factor: number } | { key: number; level: number } | null;
  /** Told the zoom level (1 shows the whole home) as the camera moves. */
  onZoomLevel?: (level: number) => void;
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
  // Covered until the first frame is drawn with its textures in.
  const [ready, setReady] = useState(false);
  const [moving, setMoving] = useState<{ id: string; ok: boolean } | null>(
    null,
  );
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
  const zoomListener = useRef(onZoomLevel);
  useEffect(() => {
    zoomListener.current = onZoomLevel;
  });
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
    let lastLevel = 0;
    let seenTextures = -1;
    // Only draws when something changed: the camera moved (damping and fly-to
    // included), React updated the scene, a texture arrived, or air is flowing.
    renderer.setAnimationLoop((now) => {
      const flow = world.current?.flow;
      // Capped, so a backgrounded tab doesn't fling the streaks on return.
      flow?.tick(Math.min((now - last) / 1000, 0.05));
      last = now;
      const moved = controls.update();
      const built = world.current?.radius;
      if (built) {
        const level =
          reach(built, camera.fov) /
          camera.position.distanceTo(controls.target);
        if (Math.abs(level - lastLevel) > lastLevel * 0.005) {
          lastLevel = level;
          zoomListener.current?.(level);
        }
      }
      if (!moved && !flow && !dirty.current && seenTextures === texturesLoaded)
        return;
      dirty.current = false;
      seenTextures = texturesLoaded;
      renderer.render(scene, camera);
      if (texturesLoaded >= texturesRequested) setReady(true);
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
    // `add` with nothing to add logs an error, so one at a time.
    for (const seam of seamMeshes(shellDoc)) w.shell.add(seam);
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
    // Pieces put down in a wall or outside the rooms are shown red. The
    // shell's effect, which runs first, found the rooms.
    const found = w.rooms;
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
  }, [doc, open, picked, lowPlan, socketPads, dividers, moving]);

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
    const goal = target
      .clone()
      .addScaledVector(rise, reach(radius, camera.fov));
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
    const length =
      "level" in zoom
        ? reach(w.radius, camera.fov) / zoom.level
        : offset.length() * zoom.factor;
    // No closer than a metre, no further than a few homes away.
    offset.setLength(THREE.MathUtils.clamp(length, 1, w.radius * 8));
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
      {!ready && <ViewBusy cover label="Building your home in 3D…" />}
    </>
  );
}
