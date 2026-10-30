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
  type PlanWall,
} from "../story";

/** Plan units to scene units: the 600 × 400 floor becomes 6 × 4. */
const S = 0.01;
/** How quickly things settle; lower is calmer. */
const EASE = 2.6;
/** Repeat of the oak texture, from its 0.6 m tile in the catalogue. */
const OAK_TILE = 0.46;
const FLOOR_COLOR = "#dcc8ab";

const OPENED_CENTRE = new THREE.Vector3(
  (OPENED_WALL.x + T / 2 - FLOOR.w / 2) * S,
  1.15,
  (OPENED_WALL.y + OPENED_WALL.len / 2 - FLOOR.d / 2) * S,
);

export interface RoomSceneProps {
  step: number;
  inside: boolean;
  layer: number;
  /** Gentle camera drift; off when paused or for reduced motion. */
  drift: boolean;
  /** Snap instead of easing, for reduced motion. */
  instant: boolean;
  onReady?: () => void;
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
  instant: boolean;
}

/**
 * A soft-edged block that eases to wherever its props say. Its geometry is
 * made at its first size; later sizes are reached by scaling, which keeps
 * the corners round while walls change length.
 */
function Box(props: BoxProps) {
  const { color, roughness = 0.85, shadow = true } = props;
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

    tones.target.copy(tones.day).lerp(tones.night, p.dim ?? 0);
    m.color.lerp(tones.target, k);
    m.emissiveIntensity += ((p.glow ? 0.28 : 0) - m.emissiveIntensity) * k;
  });

  const radius = Math.min(
    0.014,
    (Math.min(start.w, start.h, start.d) * S) / 2.2,
  );
  return (
    <group ref={group} position={start.position} scale={start.scale}>
      <RoundedBox
        args={[start.w * S, start.h * S, start.d * S]}
        radius={radius}
        smoothness={3}
        position={[0, (start.h * S) / 2, 0]}
        castShadow={shadow}
        receiveShadow
      >
        <meshStandardMaterial
          ref={material}
          color={color}
          roughness={roughness}
          metalness={0}
          emissive="#d2bca4"
          emissiveIntensity={0}
        />
      </RoundedBox>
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

function Flat({ step, inside, layer, instant }: RoomSceneProps) {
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
      <Box
        {...common}
        x={s.sofa.x}
        y={s.sofa.y}
        w={150}
        d={54}
        h={30}
        color={COLORS.sofa}
        roughness={0.95}
      />
      <Box
        {...common}
        x={s.dining.x}
        y={s.dining.y}
        w={84}
        d={60}
        h={34}
        color={COLORS.dining}
        roughness={0.7}
      />
      <Box
        {...common}
        x={466}
        y={34}
        w={104}
        d={126}
        h={24}
        color={COLORS.bed}
        roughness={0.95}
      />
      <Box
        {...common}
        x={466}
        y={236}
        w={104}
        d={126}
        h={24}
        color={COLORS.bed}
        roughness={0.95}
      />
      <Box
        {...common}
        x={s.kid.x}
        y={s.kid.y}
        w={s.kid.w}
        d={s.kid.d}
        h={s.kid.h}
        up={s.kid.up}
        delay={400}
        color={COLORS.kid}
        roughness={0.95}
      />
      <Box
        {...common}
        x={18}
        y={16}
        w={104}
        d={42}
        h={36}
        up={s.desk}
        delay={400}
        color={COLORS.desk}
        roughness={0.7}
      />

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
          roughness={0.72}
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

/** Eases between the overview and a close look at the opened wall, with a slow drift. */
function CameraRig({
  inside,
  drift,
  instant,
}: {
  inside: boolean;
  drift: boolean;
  instant: boolean;
}) {
  const look = useRef(ROOM_CENTRE.clone());
  const goal = useMemo(() => new THREE.Vector3(), []);
  const sway = useRef(0);

  useFrame((state, dt) => {
    const { camera, size, clock } = state;
    const k = instant ? 1 : 1 - Math.exp(-dt * 1.4);
    // Pull back on narrow screens so the whole flat fits.
    const fit = Math.max(1, 1.6 / (size.width / size.height));
    sway.current +=
      ((drift ? Math.sin(clock.elapsedTime * 0.09) * 0.07 : 0) - sway.current) *
      k;

    const target = inside ? OPENED_CENTRE : ROOM_CENTRE;
    const azimuth = THREE.MathUtils.degToRad(inside ? 28 : 38) + sway.current;
    const polar = THREE.MathUtils.degToRad(inside ? 60 : 56);
    const r = (inside ? 12.5 : 16) * fit;
    goal.set(
      target.x + r * Math.sin(polar) * Math.sin(azimuth),
      target.y + r * Math.cos(polar),
      target.z + r * Math.sin(polar) * Math.cos(azimuth),
    );
    camera.position.lerp(goal, k);
    look.current.lerp(target, k);
    camera.lookAt(look.current);
  });
  return null;
}

/** The landing page's 3D flat. Loaded on the client only, after the headline. */
export default function RoomScene(props: RoomSceneProps) {
  const { inside, drift, instant, onReady } = props;
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      // Start a little further out, so the flat settles into view.
      camera={{ fov: 22, near: 0.1, far: 80, position: [12.5, 13, 17] }}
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
      </Suspense>
      <Flat {...props} />
      <ContactShadows
        position={[0, -0.145, 0]}
        scale={[10, 8]}
        blur={2.8}
        opacity={0.32}
        far={1.5}
        color="#3c261c"
        frames={1}
      />
      <CameraRig inside={inside} drift={drift} instant={instant} />
    </Canvas>
  );
}
