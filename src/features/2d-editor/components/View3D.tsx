"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { N8AOPass } from "n8ao";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { packTracks } from "@/lib/power-track";
import { MAX_PHOTO_CHARS, type CameraPose } from "../photo";
import type { Appliance, Furniture, Socket } from "@/lib/schema";
import type { AirField } from "../airflow";
import { matchSurface, type SurfaceGeo } from "../faces";
import {
  floorWalls,
  hitsWall,
  resizeFrom,
  sizeOf,
  snapToWall,
  turnToward,
  turned,
} from "../furniture3d";
import type { Vec } from "../geometry";
import { LIGHTINGS, type Lighting } from "../lighting";
import {
  detectRooms,
  roomAtFloor,
  roomFloors,
  roomPaintQuads,
  type Rooms,
} from "../rooms";
import type { RoomDivider } from "../roomTypes";
import type { Doc, Picked } from "../types";
import { nearLights, walkBlockers, walkStart, walkStep } from "../walk";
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
  addCeilingLights,
  addLights,
  aimArrow,
  applianceMesh,
  boundaryMesh,
  clear,
  doorMesh,
  fengShuiMesh,
  finishMaterial,
  paintMaterial,
  floorMesh,
  furnitureMesh,
  northArrow,
  plasterOn,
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
import { PAD, useSidePanelBleed } from "./sidePanelBleed";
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
/**
 * Shifts the picture so the home sits in the space between the view's left
 * bleed and the floating side panel on its right, not the full width.
 */
function centreIn(
  camera: THREE.PerspectiveCamera,
  w: number,
  h: number,
  right: number,
) {
  camera.setViewOffset(
    w,
    h,
    (right - PAD.left) / 2,
    (PAD.bottom - PAD.top) / 2,
    w,
    h,
  );
  camera.updateProjectionMatrix();
}

/** Each sky photo and light, loaded once and kept for the next walk. */
const skies = new Map<string, Promise<THREE.Texture>>();
/** Keeps `url`'s load, but forgets a failed one so the next walk tries again. */
function remember(url: string, load: () => Promise<THREE.Texture>) {
  if (!skies.has(url)) {
    skies.set(
      url,
      load().catch((e: unknown) => {
        skies.delete(url);
        throw e;
      }),
    );
  }
  return skies.get(url)!;
}
const skyPhoto = (url: string) =>
  remember(url, () =>
    new THREE.TextureLoader().loadAsync(url).then((t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }),
  );
const skyLight = (url: string) =>
  remember(url, () =>
    new HDRLoader().loadAsync(url).then((t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      return t;
    }),
  );

/** Matt white ceiling paint, seen from below (the floor's shape faces up). */
const CEILING = plasterOn(
  new THREE.MeshStandardMaterial({
    color: "#f4f2ee",
    roughness: 0.95,
    side: THREE.BackSide,
    shadowSide: THREE.DoubleSide,
  }),
);

/** How long a re-shot photo waits for textures to load at most, ms. */
const TEXTURE_WAIT_MS = 10_000;
const nextFrame = () => new Promise<number>((go) => requestAnimationFrame(go));

/** Takes walk-through photos: of the view now, or again from a pose. */
export interface PhotoCamera {
  snap: () => void;
  shoot: (pose: CameraPose, shown: Doc) => Promise<string>;
}

/** A walk-through photo's width at most, px: detail for the AI, small enough to send. */
const PHOTO_WIDTH = 1536;
/** Eye height when walking through, m. */
const EYE_M = 1.6;
/** A wider view when walking, as the eye sees indoors, degrees. */
const WALK_FOV = 70;
/** How much of the sky photo's light and the fill light reach indoors while walking. */
const WALK_SKY_LIGHT = 0.12;
const WALK_FILL = 0.35;
/** Walking and running pace, m/s. */
const WALK_MS = 1.4;
const RUN_MS = 2.5;
/**
 * How many windows light the rooms while walking: those of the walker's
 * room, else the nearest. Each costs about 17 ms a frame on a laptop's
 * graphics (Intel UHD 620); their light also goes through walls, so others
 * would light the wrong rooms anyway.
 */
const WALK_WINDOWS = 2;
/**
 * How many rooms' ceiling lights shine while walking: the walker's, and the
 * nearest other, seen through a doorway. Each costs about 12 ms a frame on
 * that laptop.
 */
const WALK_ROOMS_LIT = 2;
/**
 * Walking keeps its pace as a game does: past `SLOW_MS` a frame it draws
 * fewer pixels, a step of `RATIO_STEP` at a time down to `LOWEST_RATIO`
 * (pixels per screen pixel), and under `FAST_MS` more again. Judged over
 * `PACE_MS`.
 */
const SLOW_MS = 40;
const FAST_MS = 20;
const PACE_MS = 500;
const RATIO_STEP = 0.25;
const LOWEST_RATIO = 0.75;
/** After standing still this long, s, a walker sees one frame drawn sharp. */
const STILL_S = 0.3;

export default function View3D({
  doc,
  open,
  picked,
  onPick,
  placing,
  onPlace,
  placingSocket,
  onPlaceSocket,
  placingLight = false,
  onPlaceLight,
  onFloor,
  onMoveFurniture,
  onMoveSocket,
  focus,
  zoom,
  onZoomLevel,
  lowPlan,
  snapToWalls,
  socketPads,
  dividers,
  lighting,
  airflow,
  heat,
  fengShui = null,
  aim = null,
  onSectionSelect,
  walking = false,
  onStopWalking,
  onWalkPaused,
  onPhoto,
  cameraRef,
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
  /** Whether the next click on the floor places a ceiling light over it. */
  placingLight?: boolean;
  /** Where on the plan (drawing units) to hang the light. */
  onPlaceLight?: (at: Vec) => void;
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
  /** Dragged furniture snaps its back to a wall it comes near. */
  snapToWalls: boolean;
  /** Draw the grab pad behind each socket. */
  socketPads: boolean;
  /** The user's room boundaries: drawn on the floor, and rooms split along them. */
  dividers: readonly RoomDivider[];
  lighting: Lighting;
  onPick: (picked: Picked) => void;
  /** Walk through the home at eye height, from the front door, with WASD. */
  walking?: boolean;
  /** The walk was ended from inside the view (Esc). */
  onStopWalking?: () => void;
  /** Walking with the mouse free (true: at the start, and after Esc) or held to look (false). */
  onWalkPaused?: (paused: boolean) => void;
  /** A photo taken while walking (P, or `cameraRef`): a JPEG data URL, and where the camera was. */
  onPhoto?: (shot: string, pose: CameraPose) => void;
  /** Set while walking: the camera, for a button or the looks outside the view. */
  cameraRef?: RefObject<PhotoCamera | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  /** The doc last drawn, and re-shots waiting for theirs. */
  const drawn = useRef<{
    doc: Doc | null;
    waiting: { doc: Doc; go: () => void }[];
  }>({ doc: null, waiting: [] });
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
    /** A ceiling over each room, shown only while walking. */
    ceilings: THREE.Group;
    /** The plan's ceiling lights and the light they give. */
    fittings: THREE.Group;
    /** The airflow on the floor, while shown. */
    flow: ReturnType<typeof addAirflow> | null;
    /** What it was drawn for: grid size and colouring. */
    airKey: string;
    framed: boolean;
    /** The plan's extent and half-size on the 3D floor, for dragging and framing. */
    size: [number, number];
    radius: number;
    rooms: Rooms | null;
    renderer: THREE.WebGLRenderer;
    /** The grey ground round the home, hidden under a photographed sky. */
    ground: THREE.Mesh;
    canvas: HTMLCanvasElement;
    /** While walking: draws with soft shadows where surfaces meet. */
    post: EffectComposer | null;
    /** While walking: moves the walker on by a frame of `dt` seconds. */
    /** A walk's next frame; says whether the walker moved or looked round. */
    walk: ((dt: number) => boolean) | null;
  } | null>(null);
  /** Set when the scene changed, so the render loop draws the next frame. */
  const dirty = useRef(true);
  // How far the view runs on under the floating side panel.
  const bleed = useSidePanelBleed();
  const bleedRef = useRef(bleed);
  useEffect(() => {
    bleedRef.current = bleed;
    const el = host.current;
    const camera = world.current?.camera;
    if (!el || !camera) return;
    centreIn(camera, el.clientWidth, el.clientHeight, bleed);
    dirty.current = true;
  }, [bleed]);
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
    placingLight,
    onPlaceLight,
    onFloor,
    onSectionSelect,
    onMoveFurniture,
    onMoveSocket,
    onStopWalking,
    onWalkPaused,
    onPhoto,
    cameraRef,
    snapToWalls,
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
      placingLight,
      onPlaceLight,
      onFloor,
      onSectionSelect,
      onMoveFurniture,
      onMoveSocket,
      onStopWalking,
      onWalkPaused,
      onPhoto,
      cameraRef,
      snapToWalls,
    };
    // Any render may have changed the scene: draw the next frame.
    dirty.current = true;
  });

  useEffect(() => {
    const el = host.current!;
    // Reversed depth keeps the floor (1.5 mm over the ground) and finishes
    // (1 mm off their walls) from flickering into what's under them when seen
    // from afar. Log depth does too, where the graphics can't reverse depth,
    // at about a fifth of every frame: it shades even what's hidden.
    const make = (reversed: boolean) =>
      new THREE.WebGLRenderer({
        antialias: true,
        // See-through, so the page's gradient shows behind the daytime sky.
        alpha: true,
        reversedDepthBuffer: reversed,
        logarithmicDepthBuffer: !reversed,
      });
    let renderer = make(true);
    if (!renderer.capabilities.reversedDepthBuffer) {
      renderer.dispose();
      renderer = make(false);
    }
    // Capped: past 1.5 the extra pixels cost far more than they show.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    // Neutral tone mapping keeps the catalogue colours true while taming highlights.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // The sun and the scene stay put while the camera orbits or walks: redraw
    // the shadows only when the scene changes, not every frame.
    renderer.shadowMap.autoUpdate = false;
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
    const ceilings = new THREE.Group();
    const fittings = new THREE.Group();
    ceilings.visible = false;
    scene.add(shell, walls, lights, air, lens, ceilings, fittings);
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
      ceilings,
      fittings,
      flow: null,
      airKey: "",
      framed: false,
      size: [1, 1],
      radius: 5,
      rooms: null,
      renderer,
      ground: floor,
      canvas: renderer.domElement,
      post: null,
      walk: null,
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      centreIn(camera, w, h, bleedRef.current);
      world.current?.post?.setSize(w, h);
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
      const walk = world.current?.walk;
      const walked = walk?.(Math.min((now - last) / 1000, 0.05)) ?? false;
      last = now;
      // Walking, the camera is the walker's: orbit controls would turn it back.
      const moved = walk ? walked : controls.update();
      // No zoom while walking: the camera is the walker's, not an orbit.
      const built = walk ? undefined : world.current?.radius;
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
      if (dirty.current || seenTextures !== texturesLoaded)
        renderer.shadowMap.needsUpdate = true;
      dirty.current = false;
      seenTextures = texturesLoaded;
      const post = world.current?.post;
      if (post) post.render();
      else renderer.render(scene, camera);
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
          /** Where it's going, and its turn when snapping to a wall turned it. */
          to: { x: number; y: number; turnDeg?: number } | null;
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
      // Nothing is picked or dropped on the part under the side panel.
      const x = Math.min(e.clientX, rect.right - bleedRef.current);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((x - rect.left) / rect.width) * 2 - 1,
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
      // Walking, a click looks around; nothing is picked or dragged.
      if (world.current?.walk) return;
      down = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;
      const { doc, placing, placingSocket, placingLight } = latest.current;
      if (placing || placingSocket || placingLight) return;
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
      // Near a wall, with snapping on, its back goes flush to it.
      const to =
        (latest.current.snapToWalls &&
          snapToWall(doc, { ...piece, ...want }, drag.walls)) ||
        want;
      const moved = { ...piece, ...to };
      // It follows the pointer anywhere, over walls too, see-through and
      // over green where it can be put down or red where it can't.
      if (
        moved.x === piece.x &&
        moved.y === piece.y &&
        moved.turnDeg === piece.turnDeg
      ) {
        return;
      }
      drag.to = to;
      setMoving({ id, ok: placeable(moved, drag.walls) });
      latest.current.onMoveFurniture(id, to, false);
    };
    /** End a drag. Says whether there was one that moved something. */
    const finishDrag = () => {
      const dragged = drag;
      drag = null;
      // Walking keeps the orbit controls off, or the wheel would zoom the walker.
      controls.enabled = !world.current?.walk;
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
      if (latest.current.placingLight) {
        const at =
          floor && hit && fromFloor(doc, { x: hit.point.x, y: hit.point.z });
        if (at) latest.current.onPlaceLight?.(at);
        return;
      }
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
      clear(ceilings);
      clear(fittings);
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
    roomPaints,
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
      roomPaints,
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
      roomPaints,
    ],
  );

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.shell);
    clear(w.lights);
    clear(w.ceilings);
    const built = buildScene(shellDoc, lowPlan);
    if (!built) return;
    const preset = LIGHTINGS[lighting];
    w.scene.background =
      lighting === "day" ? null : new THREE.Color(preset.sky);
    w.scene.environmentIntensity = preset.reflections;
    addLights(w.lights, built, lighting);
    WALL.paint.color.set(shellDoc.wallPaint ?? WHITE_PAINT);
    const base = shellDoc.floor ?? DEFAULT_FLOOR;
    // Floor only inside the rooms, so none shows outside the outer walls;
    // with no closed rooms yet, the whole plan gets one.
    const found = detectRooms(shellDoc, dividers);
    if (found) {
      roomFloors(shellDoc, found).forEach((f, i) => {
        const mesh = roomFloorMesh(found, i, built.size, f);
        w.shell.add(mesh);
        // The same shape overhead: seen from below, and shading the rooms
        // so the sun comes in through the windows.
        if (shellDoc.ceilingHeightM === null) return;
        const ceiling = new THREE.Mesh(mesh.geometry, CEILING);
        ceiling.position.y = shellDoc.ceilingHeightM;
        ceiling.castShadow = true;
        ceiling.receiveShadow = true;
        w.ceilings.add(ceiling);
      });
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
    // Not pickable: a click goes through to the wall behind.
    for (const q of found ? roomPaintQuads(shellDoc, found, lowPlan) : []) {
      w.shell.add(quadMesh(q, paintMaterial(q.color)));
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
      // Walking, every door is drawn shut but the walker passes through it:
      // an open leaf stands in the way where a closed one doesn't.
      const swung = walking ? 0 : (open.get(d.id) ?? 1);
      w.walls.add(doorMesh(d, swung, isPicked("opening", d.id)));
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
          ...furnitureMesh(
            f,
            at,
            isPicked("furniture", f.id),
            state,
            built.windows,
          ),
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
  }, [doc, open, picked, lowPlan, socketPads, dividers, moving, walking]);

  // Walking: the camera at eye height inside the front door, the mouse to
  // look around once the view is clicked, WASD or the arrows to walk.
  useEffect(() => {
    const w = world.current;
    if (!walking || !w) return;
    const { camera, controls, canvas } = w;
    const start = walkStart(latest.current.doc);
    if (!start) {
      latest.current.onStopWalking?.();
      return;
    }
    const before = {
      position: camera.position.clone(),
      target: controls.target.clone(),
      fov: camera.fov,
    };
    controls.enabled = false;
    w.ceilings.visible = true;
    camera.fov = WALK_FOV;
    camera.updateProjectionMatrix();
    camera.position.set(start.at.x, EYE_M, start.at.y);
    camera.lookAt(
      start.at.x + start.facing.x,
      EYE_M,
      start.at.y + start.facing.y,
    );
    // Soft shadows where walls meet and furniture stands (ambient occlusion),
    // then the usual tone mapping, then smoothed edges. Only while walking:
    // it costs a few milliseconds a frame.
    const { clientWidth: width, clientHeight: height } = canvas;
    const post = new EffectComposer(w.renderer);
    const ao = new N8AOPass(w.scene, camera, width, height);
    ao.configuration.aoRadius = 1;
    ao.configuration.distanceFalloff = 0.5;
    ao.configuration.intensity = 4;
    ao.configuration.gammaCorrection = false; // the output pass does it
    post.addPass(ao);
    post.addPass(new OutputPass());
    post.addPass(new SMAAPass());
    post.setSize(width, height);
    w.post = post;
    const blockers = walkBlockers(
      latest.current.doc,
      start.door ? [start.door] : [],
    );
    const look = new PointerLockControls(camera, canvas);
    const held = new Set<string>();
    const ahead = new THREE.Vector3();
    const keys = new Set([
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "ShiftLeft",
      "ShiftRight",
    ]);
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.tagName === "INPUT" ||
        t.tagName === "TEXTAREA" ||
        t.isContentEditable);
    // The view as it is: drawn now and read straight off (the canvas keeps
    // no frame), small enough to send to the AI.
    const capture = () => {
      // At full sharpness: on the move the view is drawn coarser to keep up.
      // The next step sets it back.
      setRatio(sharpest);
      sharp = true;
      post.render();
      const scale = Math.min(1, PHOTO_WIDTH / canvas.width);
      const out = document.createElement("canvas");
      out.width = Math.round(canvas.width * scale);
      out.height = Math.round(canvas.height * scale);
      out.getContext("2d")?.drawImage(canvas, 0, 0, out.width, out.height);
      // The best quality that fits the server's limit.
      let shot = "";
      for (const quality of [0.92, 0.85, 0.75, 0.6]) {
        shot = out.toDataURL("image/jpeg", quality);
        if (shot.length <= MAX_PHOTO_CHARS) break;
      }
      return shot;
    };
    /** A photo, then the mouse freed for the photo's buttons. */
    const snap = () => {
      const pose: CameraPose = {
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray() as CameraPose["quaternion"],
      };
      const shot = capture();
      look.unlock();
      latest.current.onPhoto?.(shot, pose);
    };
    /**
     * The same photo again, of `shown` (passed to the view as its doc): once
     * it's drawn and its textures are in, from `pose`. The walker is put
     * back where they were.
     */
    const shoot = async (pose: CameraPose, shown: Doc) => {
      // The walk can end while it waits: then there's no view to draw.
      const walkOn = () => {
        if (stopped) throw new Error("The walk ended");
      };
      if (drawn.current.doc !== shown) {
        await new Promise<void>((go) =>
          drawn.current.waiting.push({ doc: shown, go }),
        );
      }
      const until = performance.now() + TEXTURE_WAIT_MS;
      while (texturesLoaded < texturesRequested && performance.now() < until) {
        await nextFrame();
      }
      walkOn();
      const before = {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
      };
      camera.position.fromArray(pose.position);
      camera.quaternion.fromArray(pose.quaternion);
      dirty.current = true;
      // Two frames: the lights near the walker follow, and shadows redraw.
      await nextFrame();
      await nextFrame();
      walkOn();
      const shot = capture();
      camera.position.copy(before.position);
      camera.quaternion.copy(before.quaternion);
      dirty.current = true;
      return shot;
    };
    let stopped = false;
    const cameraRef = latest.current.cameraRef;
    if (cameraRef) cameraRef.current = { snap, shoot };
    // The browser's Esc frees the mouse, pausing the walk to use the page;
    // Esc again ends it. Some browsers pass the first Esc on too: not that.
    let freed = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (e.code === "KeyP" && !e.repeat) {
        snap();
        return;
      }
      if (e.code === "Escape" && !look.isLocked && Date.now() - freed > 300) {
        latest.current.onStopWalking?.();
      }
      if (!keys.has(e.code)) return;
      e.preventDefault(); // the arrows would scroll the page
      held.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => held.delete(e.code);
    const onUnlock = () => {
      freed = Date.now();
      held.clear();
      latest.current.onWalkPaused?.(true);
    };
    const onLock = () => latest.current.onWalkPaused?.(false);
    const onClick = () => look.lock();
    const onBlur = () => held.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("click", onClick);
    look.addEventListener("unlock", onUnlock);
    look.addEventListener("lock", onLock);
    latest.current.onWalkPaused?.(true);
    // Lighting every window costs more than all else in a frame: while
    // walking, only the walker's own windows light the room. The rest go dark.
    const windowLights = () =>
      w.lights.children.filter(
        (l): l is THREE.RectAreaLight => l instanceof THREE.RectAreaLight,
      );
    // The same for the ceiling lights, a light a room: only the walker's.
    const roomLights = () =>
      w.fittings.children.filter(
        (l): l is THREE.SpotLight => l instanceof THREE.SpotLight,
      );
    const lightNear = () => {
      keepNear(windowLights(), WALK_WINDOWS);
      keepNear(roomLights(), WALK_ROOMS_LIT);
    };
    /** Of `lights`, only the `count` lighting the walker's room, else nearest, stay on. */
    const keepNear = (lights: THREE.Light[], count: number) => {
      const found = w.rooms;
      const at = { x: camera.position.x, y: camera.position.z };
      const all = lights.map((light) => {
        const lit: Vec = light.userData.lights;
        return { light, at: lit, room: found ? roomAtFloor(found, lit) : 0 };
      });
      const indoors = all.filter((l) => l.room >= 0);
      const keep = nearLights(
        indoors,
        at,
        found ? roomAtFloor(found, at) : -1,
        count,
      );
      for (const { light } of all) light.visible = false;
      for (const i of keep) indoors[i].light.visible = true;
    };
    const sharpest = w.renderer.getPixelRatio();
    let ratio = sharpest;
    let frames = 0;
    let since = performance.now();
    const setRatio = (r: number) => {
      w.renderer.setPixelRatio(r);
      post.setPixelRatio(r);
    };
    const pace = () => {
      const now = performance.now();
      frames++;
      if (now - since < PACE_MS) return;
      const ms = (now - since) / frames;
      frames = 0;
      since = now;
      const next =
        ms > SLOW_MS
          ? Math.max(ratio - RATIO_STEP, LOWEST_RATIO)
          : ms < FAST_MS
            ? Math.min(ratio + RATIO_STEP, sharpest)
            : ratio;
      if (next === ratio) return;
      ratio = next;
      setRatio(ratio);
    };
    /** Steps the walker by the keys held; says whether they moved. */
    const step = (dt: number) => {
      const on = (...codes: string[]) => codes.some((k) => held.has(k));
      const forward =
        Number(on("KeyW", "ArrowUp")) - Number(on("KeyS", "ArrowDown"));
      const right =
        Number(on("KeyD", "ArrowRight")) - Number(on("KeyA", "ArrowLeft"));
      if (!forward && !right) return false;
      camera.getWorldDirection(ahead);
      const len = Math.hypot(ahead.x, ahead.z) || 1;
      const fx = ahead.x / len;
      const fz = ahead.z / len;
      const speed = on("ShiftLeft", "ShiftRight") ? RUN_MS : WALK_MS;
      const step = (speed * dt) / Math.hypot(forward, right);
      const at = walkStep(
        { x: camera.position.x, y: camera.position.z },
        {
          x: (fx * forward - fz * right) * step,
          y: (fz * forward + fx * right) * step,
        },
        blockers,
      );
      const moved = at.x !== camera.position.x || at.y !== camera.position.z;
      camera.position.x = at.x;
      camera.position.z = at.y;
      return moved;
    };
    // Standing still, nothing is drawn: once, sharp, then not until the
    // walker moves or looks round again.
    let looked = false;
    const onLook = () => (looked = true);
    look.addEventListener("change", onLook);
    let stillFor = 0;
    let sharp = false;
    w.walk = (dt) => {
      // Every step, and after the scene is rebuilt with all lights on.
      lightNear();
      const moved = step(dt) || looked;
      looked = false;
      if (moved) {
        if (stillFor > 0) {
          // Pace only the frames drawn on the move.
          frames = 0;
          since = performance.now();
        }
        if (sharp) setRatio(ratio);
        sharp = false;
        stillFor = 0;
        pace();
        return true;
      }
      stillFor += dt;
      if (sharp || stillFor < STILL_S || ratio === sharpest) return false;
      sharp = true;
      setRatio(sharpest);
      return true;
    };
    dirty.current = true;
    return () => {
      stopped = true;
      if (cameraRef) cameraRef.current = null;
      w.walk = null;
      w.post = null;
      post.dispose();
      for (const light of [...windowLights(), ...roomLights()]) {
        light.visible = true;
      }
      w.renderer.setPixelRatio(sharpest);
      w.ceilings.visible = false;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("click", onClick);
      look.removeEventListener("unlock", onUnlock);
      look.removeEventListener("lock", onLock);
      look.removeEventListener("change", onLook);
      look.unlock();
      look.dispose();
      camera.fov = before.fov;
      camera.updateProjectionMatrix();
      camera.position.copy(before.position);
      controls.target.copy(before.target);
      controls.enabled = true;
      controls.update();
      dirty.current = true;
    };
  }, [walking]);

  // Walking, the world outside is a photograph: seen through the windows,
  // and lighting the rooms and their reflections. Until it loads, and in
  // the plan view, the plain sky stays.
  useEffect(() => {
    const w = world.current;
    if (!walking || !w) return;
    const { scene, renderer, ground, lights } = w;
    const before = {
      background: scene.background,
      environment: scene.environment,
      reflections: scene.environmentIntensity,
    };
    // Indoors most light comes in through the windows. The sky photo's light
    // and the fill light reach every surface (walls and ceilings don't shade
    // them), so they're kept low; the shaded sun and window light do the rest.
    const fills = lights.children.filter(
      (l): l is THREE.HemisphereLight => l instanceof THREE.HemisphereLight,
    );
    const fill = fills.map((l) => l.intensity);
    for (const l of fills) l.intensity *= WALK_FILL;
    let gone = false;
    let lit: THREE.Texture | null = null;
    const hdri = LIGHTINGS[lighting].hdri;
    void Promise.all([skyPhoto(`${hdri}.jpg`), skyLight(`${hdri}.hdr`)]).then(
      ([photo, light]) => {
        if (gone) return;
        const pmrem = new THREE.PMREMGenerator(renderer);
        lit = pmrem.fromEquirectangular(light).texture;
        pmrem.dispose();
        scene.background = photo;
        scene.environment = lit;
        scene.environmentIntensity = WALK_SKY_LIGHT;
        ground.visible = false;
        dirty.current = true;
      },
      // Offline or missing: the walk keeps the plan view's studio sky.
      () => {},
    );
    // The sky photo is the world far away: glossy finishes indoors would show
    // the skyline in it. They reflect the plan view's plain studio room instead,
    // made once already, so it costs no extra drawing.
    const glossy = new Map<THREE.MeshStandardMaterial, number>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat()) {
        if (
          m instanceof THREE.MeshStandardMaterial &&
          (m.roughness < 0.5 ||
            m.metalness > 0.3 ||
            (m instanceof THREE.MeshPhysicalMaterial && m.clearcoat > 0))
        )
          glossy.set(m, m.envMapIntensity);
      }
    });
    for (const m of glossy.keys()) {
      m.envMap = before.environment;
      m.envMapIntensity = before.reflections;
      m.needsUpdate = true;
    }
    return () => {
      gone = true;
      lit?.dispose();
      for (const [m, intensity] of glossy) {
        m.envMap = null;
        m.envMapIntensity = intensity;
        m.needsUpdate = true;
      }
      scene.background = before.background;
      scene.environment = before.environment;
      scene.environmentIntensity = before.reflections;
      fills.forEach((l, i) => (l.intensity = fill[i]));
      ground.visible = true;
      dirty.current = true;
    };
    // Again when the shell is rebuilt: it puts the plain sky back.
  }, [walking, lighting, shellDoc, lowPlan, dividers]);

  // The ceiling lights, apart from the shell: placing one doesn't rebuild it.
  const ceilingLights = doc.lights;
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    clear(w.fittings);
    addCeilingLights(
      w.fittings,
      { ...shellDoc, lights: ceilingLights },
      detectRooms(shellDoc, dividers),
      lighting,
    );
    dirty.current = true;
  }, [ceilingLights, shellDoc, dividers, lighting]);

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

  // Last of the effects: every one above has drawn this doc by now.
  useEffect(() => {
    drawn.current.doc = doc;
    const ready = drawn.current.waiting.filter((w) => w.doc === doc);
    drawn.current.waiting = drawn.current.waiting.filter((w) => w.doc !== doc);
    for (const w of ready) w.go();
  }, [doc]);

  return (
    <>
      <div
        ref={host}
        // Runs past the view's box to the screen's edges, under the floating panel.
        className={`absolute -top-22 -bottom-20 -left-4 right-[calc(var(--side-panel-inset,0px)*-1)] ${placing || placingSocket || placingLight ? "cursor-crosshair" : ""}`}
      />
      {!ready && <ViewBusy cover label="Building your home in 3D…" />}
    </>
  );
}
