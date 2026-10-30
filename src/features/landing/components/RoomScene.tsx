"use client";

import {
  ContactShadows,
  Environment,
  Lightformer,
  PerformanceMonitor,
} from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, N8AO } from "@react-three/postprocessing";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { checkStages, choreograph } from "../collisions";
import { finish as lookUpFinish } from "../finishes";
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
  type Stage,
} from "../story";
import { Box } from "./scene/Box";
import { S, SUN, easeStep } from "./scene/common";
import { Bed, Desk, FloorLamp, Sofa, Table } from "./scene/Furniture";
import { FiddleFig, OliveTree, SillPlant } from "./scene/Plants";
import { Floor, Shell } from "./scene/Shell";
import { DraftingMarks, Ground, LeafShadows } from "./scene/Surroundings";

const OPENED_CENTRE = new THREE.Vector3(
  (OPENED_WALL.x + T / 2 - FLOOR.w / 2) * S,
  1.15,
  (OPENED_WALL.y + OPENED_WALL.len / 2 - FLOOR.d / 2) * S,
);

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

// Flag any stage where things clip, while developing. Never runs in production.
if (process.env.NODE_ENV !== "production") {
  const clashes = checkStages();
  if (clashes.length > 0) {
    console.warn(`Landing flat: things overlap.\n${clashes.join("\n")}`);
  }
}

/**
 * The arrangement on screen. When the stage changes, it steps through the
 * moves from `choreograph`, so walls are lifted out of the way instead of
 * passing through furniture. Reduced motion jumps straight to the new stage.
 */
function useChoreography(step: number, instant: boolean): Stage {
  const [shown, setShown] = useState<Stage>(() => STAGES[step]);
  const current = useRef<Stage>(STAGES[step]);
  useEffect(() => {
    const target = STAGES[step];
    const frames = instant
      ? [{ stage: target, delay: 0 }]
      : choreograph(current.current, target);
    const timers = frames.map((frame) =>
      setTimeout(() => {
        current.current = frame.stage;
        setShown(frame.stage);
      }, frame.delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [step, instant]);
  return shown;
}

interface FlatProps {
  stage: Stage;
  inside: boolean;
  layer: number;
  instant: boolean;
}

function Flat({ stage: s, inside, layer, instant }: FlatProps) {
  const common = { instant, dim: inside ? 0.82 : 0 };

  const walls = [...FIXED_WALLS, s.n1, s.n2];
  const lift = inside ? 100 : 0;
  const spread = inside ? 16 : 0;
  const gap = inside ? 28 : 0;

  return (
    <>
      <Shell common={common} />

      {/* Furniture, plants and a lamp */}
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
      <FloorLamp common={common} />
      <FiddleFig common={common} />
      <OliveTree common={common} />
      <SillPlant common={common} />

      {/* The O.space walls, capped with their track. The opened one steps
          aside while its layers are shown. */}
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
          cap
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
          metalness={0.3}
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
          roughness={0.85}
        />
      ))}
    </>
  );
}

/**
 * Soft, photographic light. A warm low sun comes through the north windows and
 * casts the only shadows (soft-edged, with the dappled leaves); a gentle fill
 * from the viewer's side and the sky keep the near faces from going dark.
 */
function Lights({ inside, instant }: { inside: boolean; instant: boolean }) {
  const sky = useRef<THREE.HemisphereLight>(null);
  const fill = useRef<THREE.DirectionalLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const spot = useRef<THREE.SpotLight>(null);

  useFrame((_, dt) => {
    const k = easeStep(dt, instant);
    const to = (light: THREE.Light | null, day: number, night: number) => {
      if (light)
        light.intensity += ((inside ? night : day) - light.intensity) * k;
    };
    to(sky.current, 1.05, 0.18);
    to(fill.current, 1.3, 0.12);
    to(sun.current, 2.3, 0.35);
    to(spot.current, 0, 9);
  });

  return (
    <>
      <hemisphereLight ref={sky} args={["#fffaf4", "#e6dccd", 1.05]} />
      <directionalLight
        ref={fill}
        position={[6, 6, 8]}
        intensity={0.9}
        color="#fff6ec"
      />
      <directionalLight
        ref={sun}
        position={SUN.toArray()}
        intensity={2.6}
        color="#fff0de"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-radius={9}
        shadow-intensity={0.75}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={25}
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

/**
 * Ambient occlusion: the soft darkening where surfaces meet (corners, under
 * the sofa, along the base of each wall) that makes a model read as real.
 * Lighter on slower devices.
 */
function Effects({ quality }: { quality: "high" | "low" }) {
  return (
    <EffectComposer multisampling={quality === "high" ? 4 : 0}>
      <N8AO
        aoRadius={0.32}
        distanceFalloff={0.6}
        intensity={quality === "high" ? 2.4 : 1.8}
        color="#3c2a20"
        halfRes
        quality={quality === "high" ? "medium" : "performance"}
      />
    </EffectComposer>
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
  /** Gentle camera drift and swaying leaf shadows; off when paused or for reduced motion. */
  drift: boolean;
  /** Snap instead of easing, for reduced motion. */
  instant: boolean;
  onReady?: () => void;
}

/** The landing page's 3D flat. Loaded on the client only, after the headline. */
export default function RoomScene(props: RoomSceneProps) {
  const { view, step, layer, drift, instant, onReady } = props;
  const inside = view === "inside";
  const stage = useChoreography(step, instant);
  const [start] = useState(() =>
    view === "intro"
      ? { fov: INTRO_FOV, position: EYE.toArray() }
      : { fov: 22, position: [12.5, 13, 17] as [number, number, number] },
  );
  // Start at full quality; step down if the device can't keep up.
  const [quality, setQuality] = useState<"high" | "low">("high");
  const shared = useMemo(
    () => ({ instant, dim: inside ? 0.82 : 0 }),
    [instant, inside],
  );

  return (
    <Canvas
      shadows="percentage"
      dpr={quality === "high" ? [1, 1.5] : 1}
      camera={{ fov: start.fov, near: 0.05, far: 80, position: start.position }}
      gl={{
        antialias: false,
        alpha: true,
        powerPreference: "high-performance",
      }}
      onCreated={(state) => {
        state.gl.toneMapping = THREE.NeutralToneMapping;
        state.gl.toneMappingExposure = 1.02;
        onReady?.();
      }}
    >
      <PerformanceMonitor onDecline={() => setQuality("low")} />
      <Lights inside={inside} instant={instant} />
      <Environment resolution={128} frames={1} environmentIntensity={0.45}>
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
      <Ground {...shared} />
      <DraftingMarks show={view === "overview"} instant={instant} />
      <LeafShadows sway={drift} />
      <Suspense fallback={null}>
        <Floor {...shared} />
        <Flat stage={stage} inside={inside} layer={layer} instant={instant} />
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
      <Effects quality={quality} />
    </Canvas>
  );
}
