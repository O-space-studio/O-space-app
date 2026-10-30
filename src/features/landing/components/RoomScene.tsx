"use client";

import {
  ContactShadows,
  Environment,
  Lightformer,
  RoundedBox,
  useTexture,
} from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import oakMap from "@/lib/textures/OAK-01_albedo.jpg";
import oakNormal from "@/lib/textures/OAK-01_normal.jpg";
import { finish as lookUpFinish, type Finish } from "../finishes";
import {
  BRACKET_COLOR,
  COLORS,
  FIXED_WALLS,
  FLOOR,
  H,
  OPENED_WALL,
  STAGES,
  T,
  WALL_BUILD_UP,
  WALL_FINISHES,
  type PlanWall,
} from "../story";

/** Plan units to scene units: the 600 × 400 floor becomes 6 × 4. */
const S = 0.01;
/** How quickly things settle; lower is calmer. */
const EASE = 2.6;
/** Repeat of the oak texture, from its 0.6 m tile in the catalogue. */
const OAK_TILE = 0.46;
/** Walls are H tall and stand for a 2.6 m ceiling, which sets the real-world scale. */
const METRES_PER_UNIT = 2.6 / (H * S);
const FLOOR_COLOR = "#dcc8ab";

const OPENED_CENTRE = new THREE.Vector3(
  (OPENED_WALL.x + T / 2 - FLOOR.w / 2) * S,
  1.15,
  (OPENED_WALL.y + OPENED_WALL.len / 2 - FLOOR.d / 2) * S,
);

interface FlatProps {
  step: number;
  inside: boolean;
  layer: number;
  instant: boolean;
}

interface BoxProps {
  /** Plan position and size. */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** Height of the bottom above the floor. */
  z?: number;
  color: string;
  up?: boolean;
  /** Milliseconds to wait before rising or sinking. */
  delay?: number;
  /** 0 = full colour, 1 = faded into the night. */
  dim?: number;
  glow?: boolean;
  roughness?: number;
  shadow?: boolean;
  /** An O.space finish; overrides color and roughness. */
  finish?: Finish;
  instant: boolean;
}

/** Current long side and height of a wall, in scene units, for texture tiling. */
interface FaceSize {
  long: number;
  h: number;
}

/**
 * A textured finish, tiled at its real size. Each wall gets its own copy of
 * the textures so its tiling can follow its length as it changes.
 */
function FinishMaterial({
  finish,
  size,
  materialRef,
}: {
  finish: Finish & { normalMap: string };
  size: React.RefObject<FaceSize>;
  materialRef: React.RefObject<THREE.MeshStandardMaterial | null>;
}) {
  const loaded = useTexture(
    finish.map ? [finish.normalMap, finish.map] : [finish.normalMap],
  );
  const own = useMemo(() => {
    const copies = loaded.map((t) => t.clone());
    for (const t of copies) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (copies[1]) copies[1].colorSpace = THREE.SRGBColorSpace;
    return copies;
  }, [loaded]);
  const tile = (finish.repeatMeters ?? 0.6) / METRES_PER_UNIT;
  // Relief reads stronger on these small walls than on a real one, so soften it.
  const relief = finish.normalScale * 0.7;

  useFrame(() => {
    for (const t of own)
      t.repeat.set(size.current.long / tile, size.current.h / tile);
  });

  return (
    <meshStandardMaterial
      ref={materialRef}
      map={own[1] ?? null}
      normalMap={own[0]}
      normalScale={[relief, relief]}
      color={finish.map ? "#ffffff" : finish.color}
      roughness={finish.roughness}
      metalness={finish.metalness}
      emissive="#d2bca4"
      emissiveIntensity={0}
    />
  );
}

/**
 * A block that eases to wherever its props say. Its geometry is made at its
 * first size; later sizes are reached by scaling. Plain blocks have softly
 * rounded edges; finished walls are crisp panels so their textures map
 * cleanly.
 */
function Box(props: BoxProps) {
  const { shadow = true, finish } = props;
  const textured = finish?.normalMap
    ? (finish as Finish & { normalMap: string })
    : null;
  // A colour photo carries its own colour; everything else uses the catalogue's.
  const color = finish?.map ? "#ffffff" : (finish?.color ?? props.color);
  const roughness = finish?.roughness ?? props.roughness ?? 0.85;
  const size = useRef<FaceSize>({ long: 1, h: 1 });
  const [start] = useState(() => {
    const up = props.up ?? true;
    return {
      w: props.w,
      h: props.h,
      d: props.d,
      position: [
        (props.x + props.w / 2 - FLOOR.w / 2) * S,
        (props.z ?? 0) * S,
        (props.y + props.d / 2 - FLOOR.d / 2) * S,
      ] as [number, number, number],
      scale: [1, up ? 1 : 0.001, 1] as [number, number, number],
      up,
    };
  });
  const group = useRef<THREE.Group>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const motion = useRef({ up: start.up, changedAt: 0 });
  const tones = useMemo(
    () => ({
      day: new THREE.Color(color),
      night: new THREE.Color(COLORS.night),
      target: new THREE.Color(),
    }),
    [color],
  );

  useFrame((state, dt) => {
    const g = group.current;
    const m = material.current;
    if (!g || !m) return;
    const p = latest.current;
    const up = p.up ?? true;
    const now = state.clock.elapsedTime;
    if (up !== motion.current.up) {
      motion.current = { up, changedAt: now };
    }
    const k = p.instant ? 1 : 1 - Math.exp(-dt * EASE);
    const waiting = now - motion.current.changedAt < (p.delay ?? 0) / 1000;

    g.position.x += ((p.x + p.w / 2 - FLOOR.w / 2) * S - g.position.x) * k;
    g.position.y += ((p.z ?? 0) * S - g.position.y) * k;
    g.position.z += ((p.y + p.d / 2 - FLOOR.d / 2) * S - g.position.z) * k;
    g.scale.x += (p.w / start.w - g.scale.x) * k;
    g.scale.z += (p.d / start.d - g.scale.z) * k;
    if (!waiting) {
      const rise = up ? p.h / start.h : 0.001;
      g.scale.y += (rise - g.scale.y) * k;
    }
    g.visible = g.scale.y > 0.004;
    size.current.long = Math.max(g.scale.x * start.w, g.scale.z * start.d) * S;
    size.current.h = g.scale.y * start.h * S;

    tones.target.copy(tones.day).lerp(tones.night, p.dim ?? 0);
    m.color.lerp(tones.target, k);
    m.emissiveIntensity += ((p.glow ? 0.28 : 0) - m.emissiveIntensity) * k;
  });

  const radius = Math.min(
    0.014,
    (Math.min(start.w, start.h, start.d) * S) / 2.2,
  );
  const plain = (
    <meshStandardMaterial
      ref={material}
      color={color}
      roughness={roughness}
      metalness={finish?.metalness ?? 0}
      emissive="#d2bca4"
      emissiveIntensity={0}
    />
  );
  return (
    <group ref={group} position={start.position} scale={start.scale}>
      {textured ? (
        <mesh
          position={[0, (start.h * S) / 2, 0]}
          castShadow={shadow}
          receiveShadow
        >
          <boxGeometry args={[start.w * S, start.h * S, start.d * S]} />
          <FinishMaterial
            finish={textured}
            size={size}
            materialRef={material}
          />
        </mesh>
      ) : (
        <RoundedBox
          args={[start.w * S, start.h * S, start.d * S]}
          radius={radius}
          smoothness={3}
          position={[0, (start.h * S) / 2, 0]}
          castShadow={shadow}
          receiveShadow
        >
          {plain}
        </RoundedBox>
      )}
    </group>
  );
}

/**
 * Pale limed oak: the catalogue's OAK-01 grain and plank relief, without its
 * full colour, which reads too busy at this size.
 */
function Floor({ dim, instant }: { dim: number; instant: boolean }) {
  const textures = useTexture([oakMap.src, oakNormal.src], (loaded) => {
    for (const t of Array.isArray(loaded) ? loaded : [loaded]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set((FLOOR.w * S) / OAK_TILE, (FLOOR.d * S) / OAK_TILE);
      t.anisotropy = 8;
    }
  });
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const tones = useMemo(
    () => ({
      day: new THREE.Color(FLOOR_COLOR),
      night: new THREE.Color(COLORS.night),
      target: new THREE.Color(),
    }),
    [],
  );
  useFrame((_, dt) => {
    if (!material.current) return;
    const k = instant ? 1 : 1 - Math.exp(-dt * EASE);
    tones.target.copy(tones.day).lerp(tones.night, dim);
    material.current.color.lerp(tones.target, k);
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} receiveShadow>
      <planeGeometry args={[FLOOR.w * S, FLOOR.d * S]} />
      <meshStandardMaterial
        ref={material}
        color={FLOOR_COLOR}
        roughnessMap={textures[0]}
        normalMap={textures[1]}
        normalScale={[0.45, 0.45]}
        roughness={0.85}
      />
    </mesh>
  );
}

const wallBox = (w: PlanWall) =>
  w.vertical
    ? { x: w.x, y: w.y, w: T, d: w.len }
    : { x: w.x, y: w.y, w: w.len, d: T };

/** In the same order as the walls in Flat: the fixed ones, then n1 and n2. */
const wallFinishes = [
  ...WALL_FINISHES.fixed,
  WALL_FINISHES.n1,
  WALL_FINISHES.n2,
].map(lookUpFinish);

/* Furniture, built from a few soft blocks that move together. Plan units. */

interface Shared {
  instant: boolean;
  dim: number;
}

/** A 150 × 54 sofa facing north, its back against the south. */
function Sofa({ common, x, y }: { common: Shared; x: number; y: number }) {
  const w = 150;
  const d = 54;
  const fabric = { color: COLORS.sofa, roughness: 0.97 };
  return (
    <>
      <Box {...common} {...fabric} x={x} y={y} w={w} d={d} h={14} />
      <Box
        {...common}
        x={x + 11}
        y={y + 3}
        w={w - 22}
        d={d - 16}
        h={6}
        z={14}
        color={COLORS.cushion}
        roughness={0.98}
      />
      <Box {...common} {...fabric} x={x} y={y + d - 13} w={w} d={13} h={31} />
      <Box {...common} {...fabric} x={x} y={y} w={10} d={d} h={22} />
      <Box {...common} {...fabric} x={x + w - 10} y={y} w={10} d={d} h={22} />
    </>
  );
}

/** An 84 × 60 oak dining table on four legs. */
function Table({ common, x, y }: { common: Shared; x: number; y: number }) {
  const w = 84;
  const d = 60;
  const legs = [
    [x + 5, y + 5],
    [x + w - 9, y + 5],
    [x + 5, y + d - 9],
    [x + w - 9, y + d - 9],
  ];
  return (
    <>
      <Box
        {...common}
        x={x}
        y={y}
        w={w}
        d={d}
        h={3}
        z={31}
        color={COLORS.dining}
        roughness={0.55}
      />
      {legs.map(([lx, ly], i) => (
        <Box
          key={i}
          {...common}
          x={lx}
          y={ly}
          w={4}
          d={4}
          h={31}
          color={COLORS.wood}
          roughness={0.6}
        />
      ))}
    </>
  );
}

/** A bed with its head to the north: frame, mattress, pillows and a throw. */
function Bed({
  common,
  x,
  y,
  w,
  d,
  h,
  up = true,
}: {
  common: Shared;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  up?: boolean;
}) {
  const frame = h * 0.5;
  const pillows = w > 70 ? 2 : 1;
  const pillowW = (w - 10 - (pillows - 1) * 4) / pillows;
  const rising = { up, delay: up ? 400 : 0 };
  return (
    <>
      <Box
        {...common}
        {...rising}
        x={x}
        y={y}
        w={w}
        d={d}
        h={frame}
        color={COLORS.bedFrame}
        roughness={0.9}
      />
      <Box
        {...common}
        {...rising}
        x={x + 3}
        y={y + 3}
        w={w - 6}
        d={d - 6}
        h={h - frame}
        z={frame}
        color={COLORS.bed}
        roughness={0.98}
      />
      {Array.from({ length: pillows }, (_, i) => (
        <Box
          key={i}
          {...common}
          {...rising}
          x={x + 5 + i * (pillowW + 4)}
          y={y + 6}
          w={pillowW}
          d={Math.min(16, d * 0.2)}
          h={5}
          z={h}
          color={COLORS.pillow}
          roughness={0.98}
        />
      ))}
      <Box
        {...common}
        {...rising}
        x={x + 2}
        y={y + d * 0.58}
        w={w - 4}
        d={d * 0.4}
        h={1.5}
        z={h}
        color={COLORS.throw}
        roughness={1}
      />
    </>
  );
}

/** A 104 × 42 desk in the north-west corner, for the study. */
function Desk({ common, up }: { common: Shared; up: boolean }) {
  const x = 18;
  const y = 16;
  const rising = { up, delay: 400 };
  const top = { color: COLORS.desk, roughness: 0.55 };
  return (
    <>
      <Box
        {...common}
        {...rising}
        {...top}
        x={x}
        y={y}
        w={104}
        d={42}
        h={3}
        z={33}
      />
      <Box {...common} {...rising} {...top} x={x} y={y} w={4} d={42} h={33} />
      <Box
        {...common}
        {...rising}
        {...top}
        x={x + 100}
        y={y}
        w={4}
        d={42}
        h={33}
      />
    </>
  );
}

function Flat({ step, inside, layer, instant }: FlatProps) {
  const s = STAGES[step];
  const dim = inside ? 0.82 : 0;
  const common = { instant, dim };

  const walls = [...FIXED_WALLS, s.n1, s.n2];
  const lift = inside ? 100 : 0;
  const spread = inside ? 16 : 0;
  const gap = inside ? 28 : 0;

  return (
    <>
      {/* The cut-away shell the flat sits in */}
      <Box
        {...common}
        x={-T}
        y={-T}
        w={FLOOR.w + 2 * T}
        d={FLOOR.d + 2 * T}
        h={13.5}
        z={-14}
        color={COLORS.base}
        roughness={0.95}
      />
      <Box
        {...common}
        x={0}
        y={-T}
        w={FLOOR.w}
        d={T}
        h={H}
        color={COLORS.shell}
        roughness={0.95}
      />
      <Box
        {...common}
        x={-T}
        y={-T}
        w={T}
        d={FLOOR.d + 2 * T}
        h={H}
        color={COLORS.shell}
        roughness={0.95}
      />
      <Box
        {...common}
        x={0}
        y={FLOOR.d}
        w={FLOOR.w}
        d={T}
        h={16}
        color={COLORS.shell}
        roughness={0.95}
      />
      <Box
        {...common}
        x={FLOOR.w}
        y={-T}
        w={T}
        d={FLOOR.d + 2 * T}
        h={16}
        color={COLORS.shell}
        roughness={0.95}
      />

      {/* Furniture */}
      <Box
        {...common}
        x={s.rug.x}
        y={s.rug.y}
        w={150}
        d={92}
        h={2}
        color={COLORS.rug}
        roughness={1}
        shadow={false}
      />
      <Sofa common={common} x={s.sofa.x} y={s.sofa.y} />
      <Table common={common} x={s.dining.x} y={s.dining.y} />
      <Bed common={common} x={466} y={34} w={104} d={126} h={24} />
      <Bed common={common} x={466} y={236} w={104} d={126} h={24} />
      <Bed
        common={common}
        x={s.kid.x}
        y={s.kid.y}
        w={s.kid.w}
        d={s.kid.d}
        h={s.kid.h}
        up={s.kid.up}
      />
      <Desk common={common} up={s.desk} />

      {/* The walls. The opened one steps aside while its layers are shown. */}
      {walls.map((w, i) => (
        <Box
          key={i}
          {...common}
          {...wallBox(w)}
          h={H}
          up={w.up && !(inside && w === OPENED_WALL)}
          delay={i === walls.length - 1 ? 300 : 0}
          color={COLORS.finish}
          finish={wallFinishes[i]}
        />
      ))}

      {/* Inside the opened wall: brackets top and bottom, then its layers */}
      {[-1, 1].map((side) => (
        <Box
          key={`bracket${side}`}
          instant={instant}
          x={OPENED_WALL.x - 3 - 2 * spread}
          y={OPENED_WALL.y}
          w={T + 6 + 4 * spread}
          d={OPENED_WALL.len}
          h={3}
          z={side < 0 ? lift - gap : lift + H - 3 + gap}
          up={inside}
          dim={inside && layer !== 0 ? 0.55 : 0}
          glow={inside && layer === 0}
          color={BRACKET_COLOR}
          roughness={0.4}
        />
      ))}
      {WALL_BUILD_UP.map((part, i) => (
        <Box
          key={`layer${i}`}
          instant={instant}
          x={OPENED_WALL.x + part.offset + (i - 2) * spread}
          y={OPENED_WALL.y}
          w={part.depth}
          d={OPENED_WALL.len}
          h={H - 6}
          z={3 + lift}
          up={inside}
          dim={inside && layer !== part.layer ? 0.55 : 0}
          glow={inside && layer === part.layer}
          color={part.color}
          roughness={0.7}
        />
      ))}
    </>
  );
}

function Lights({ inside, instant }: { inside: boolean; instant: boolean }) {
  const sky = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const spot = useRef<THREE.SpotLight>(null);

  useFrame((_, dt) => {
    const k = instant ? 1 : 1 - Math.exp(-dt * EASE);
    if (sky.current)
      sky.current.intensity +=
        ((inside ? 0.2 : 1.35) - sky.current.intensity) * k;
    if (sun.current)
      sun.current.intensity +=
        ((inside ? 0.25 : 2) - sun.current.intensity) * k;
    if (spot.current)
      spot.current.intensity += ((inside ? 9 : 0) - spot.current.intensity) * k;
  });

  return (
    <>
      <hemisphereLight ref={sky} args={["#fff8ee", "#e6d6c0", 1.35]} />
      {/* Soft sun from the upper right, a little behind the viewer, so the
          faces you see are lit and shadows fall away from you. */}
      <directionalLight
        ref={sun}
        position={[6, 9, 5]}
        intensity={2}
        color="#fff3e4"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={8}
        shadow-intensity={0.55}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-camera-near={1}
        shadow-camera-far={20}
      />
      {/* A warm pool of light on the opened wall */}
      <spotLight
        ref={spot}
        position={[OPENED_CENTRE.x + 1.5, 4.5, OPENED_CENTRE.z + 2]}
        target-position={[OPENED_CENTRE.x, OPENED_CENTRE.y, OPENED_CENTRE.z]}
        angle={0.42}
        penumbra={1}
        intensity={0}
        color="#f3dcc1"
        distance={12}
        decay={1.4}
      />
    </>
  );
}

const ROOM_CENTRE = new THREE.Vector3(0, 0.15, 0.1);

/**
 * The opening shot: at eye level (about 1.6 m), just outside the open front of
 * the flat, looking in across the living room as if at a stage set.
 */
const EYE = new THREE.Vector3(0.3, 0.8, 3.7);
const EYE_LOOK = new THREE.Vector3(-0.85, 0.46, -0.5);
/** How far the opening shot creeps forward, in scene units per second. */
const DOLLY = 0.018;
/** A longer lens than eye level usually gets, for a calmer, photographic look. */
const INTRO_FOV = 30;

export type View = "intro" | "overview" | "inside";

interface Pose {
  fov: number;
  /** Fraction of the screen height to push the picture down, below the headline. */
  shift: number;
}

/**
 * Moves between the eye-level opening shot, the overview of the flat and a
 * close look at the opened wall. The rise from eye level is the slowest move.
 */
function CameraRig({
  view,
  drift,
  instant,
}: {
  view: View;
  drift: boolean;
  instant: boolean;
}) {
  const look = useRef((view === "intro" ? EYE_LOOK : ROOM_CENTRE).clone());
  const pose = useRef<Pose>({
    fov: view === "intro" ? INTRO_FOV : 22,
    shift: 0,
  });
  const goal = useMemo(() => new THREE.Vector3(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const sway = useRef(0);
  const introStart = useRef<number | null>(null);

  useFrame((state, dt) => {
    const { camera, size, clock } = state;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const aspect = size.width / size.height;
    const rate = view === "overview" && pose.current.fov > 24 ? 0.9 : 1.4;
    const k = instant ? 1 : 1 - Math.exp(-dt * rate);

    let target: THREE.Vector3;
    let fov: number;
    let shift: number;
    if (view === "intro") {
      introStart.current ??= clock.elapsedTime;
      const t = clock.elapsedTime - introStart.current;
      forward.subVectors(EYE_LOOK, EYE).setY(0).normalize();
      // On tall screens, step into the room so the low front edge does not fill the frame.
      const stepIn = aspect < 1 ? 1.5 : 0;
      goal.copy(EYE).addScaledVector(forward, stepIn + Math.min(t, 10) * DOLLY);
      target = EYE_LOOK;
      // Widen the lens on tall screens so the corner still fits.
      fov = THREE.MathUtils.clamp(INTRO_FOV * (1.35 / aspect), INTRO_FOV, 55);
      shift = 0;
    } else {
      // Pull back on narrow screens so the whole flat fits.
      const fit = Math.max(1, 1.5 / aspect);
      sway.current +=
        ((drift ? Math.sin(clock.elapsedTime * 0.09) * 0.07 : 0) -
          sway.current) *
        k;
      const inside = view === "inside";
      target = inside ? OPENED_CENTRE : ROOM_CENTRE;
      const azimuth = THREE.MathUtils.degToRad(inside ? 28 : 38) + sway.current;
      const polar = THREE.MathUtils.degToRad(inside ? 60 : 56);
      const r = (inside ? 17 : 21.5) * fit;
      goal.set(
        target.x + r * Math.sin(polar) * Math.sin(azimuth),
        target.y + r * Math.cos(polar),
        target.z + r * Math.sin(polar) * Math.cos(azimuth),
      );
      fov = 22;
      shift = aspect > 1 ? 0.11 : 0.06;
    }

    camera.position.lerp(goal, k);
    look.current.lerp(target, k);
    camera.lookAt(look.current);
    pose.current.fov += (fov - pose.current.fov) * k;
    pose.current.shift += (shift - pose.current.shift) * k;
    camera.fov = pose.current.fov;
    camera.setViewOffset(
      size.width,
      size.height,
      0,
      -pose.current.shift * size.height,
      size.width,
      size.height,
    );
  });
  return null;
}

export interface RoomSceneProps {
  step: number;
  view: View;
  layer: number;
  /** Gentle camera drift; off when paused or for reduced motion. */
  drift: boolean;
  /** Snap instead of easing, for reduced motion. */
  instant: boolean;
  onReady?: () => void;
}

/** The landing page's 3D flat. Loaded on the client only, after the headline. */
export default function RoomScene(props: RoomSceneProps) {
  const { view, step, layer, drift, instant, onReady } = props;
  const inside = view === "inside";
  const [start] = useState(() =>
    view === "intro"
      ? { fov: INTRO_FOV, position: EYE.toArray() }
      : { fov: 22, position: [12.5, 13, 17] as [number, number, number] },
  );
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ fov: start.fov, near: 0.05, far: 80, position: start.position }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={(state) => {
        state.gl.toneMapping = THREE.NeutralToneMapping;
        state.gl.toneMappingExposure = 1.05;
        onReady?.();
      }}
    >
      <Lights inside={inside} instant={instant} />
      <Environment resolution={128} frames={1} environmentIntensity={0.55}>
        <Lightformer
          intensity={1.4}
          color="#fff6ea"
          position={[0, 5, -7]}
          scale={[14, 5, 1]}
        />
        <Lightformer
          intensity={0.7}
          color="#f1dfca"
          position={[7, 2, 2]}
          rotation-y={-Math.PI / 2}
          scale={[10, 4, 1]}
        />
      </Environment>
      <Suspense fallback={null}>
        <Floor dim={inside ? 0.7 : 0} instant={instant} />
        <Flat step={step} inside={inside} layer={layer} instant={instant} />
      </Suspense>
      <ContactShadows
        position={[0, -0.145, 0]}
        scale={[10, 8]}
        blur={2.8}
        opacity={0.32}
        far={1.5}
        color="#3c261c"
        frames={1}
      />
      <CameraRig view={view} drift={drift} instant={instant} />
    </Canvas>
  );
}
