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
  FIXED_DOORS,
  FIXED_WALLS,
  FLOOR,
  H,
  OPENED_WALL,
  STAGES,
  T,
  WALL_BUILD_UP,
  WALL_FINISHES,
  doorOf,
  type PlanWall,
  type Stage,
} from "../story";
import { Box } from "./scene/Box";
import { S, SUN, easeStep } from "./scene/common";
import { Door } from "./scene/Door";
import { Bed, Desk, FloorLamp, KidBed, Sofa, Table } from "./scene/Furniture";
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
      <Bed common={common} x={466} y={34} w={104} d={126} h={24} bedside />
      <Bed common={common} x={466} y={236} w={104} d={126} h={24} bedside />
      <KidBed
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

      {/* The O.space walls, with their tracks at ceiling and floor. The opened
          one steps aside while its layers are shown. */}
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
          base
        />
      ))}
      {/* Every gap in a wall is a doorway, so no wall ends in mid-air */}
      {[...FIXED_DOORS, doorOf(s)].map((door, i) => (
        <Door key={i} door={door} common={common} />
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

/** Full quality on capable devices; today's lighter settings on phones and slow machines. */
type Quality = "high" | "low";

/**
 * Soft, photographic light. A warm low sun comes through the north windows and
 * casts the only shadows (soft-edged, with the dappled leaves); a gentle fill
 * from the viewer's side and the sky keep the near faces from going dark.
 */
function Lights({
  inside,
  instant,
  quality,
}: {
  inside: boolean;
  instant: boolean;
  quality: Quality;
}) {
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

  const shadowSize = quality === "high" ? 4096 : 2048;
  return (
    <>
      <hemisphereLight ref={sky} args={["#fffaf4", "#e6dccd", 1.05]} />
      <directionalLight
        ref={fill}
        position={[6, 6, 8]}
        intensity={0.9}
        color="#fff6ec"
      />
      {/* Re-made when the quality changes, so the shadow map is resized */}
      <directionalLight
        key={quality}
        ref={sun}
        position={SUN.toArray()}
        intensity={2.3}
        color="#fff0de"
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
        shadow-radius={quality === "high" ? 6 : 9}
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
 * Full resolution on capable devices, half on slower ones.
 */
function Effects({ quality }: { quality: Quality }) {
  const high = quality === "high";
  return (
    <EffectComposer multisampling={high ? 4 : 0}>
      <N8AO
        aoRadius={0.32}
        distanceFalloff={0.6}
        intensity={high ? 2.4 : 1.8}
        color="#3c2a20"
        halfRes={!high}
        quality={high ? "medium" : "performance"}
      />
    </EffectComposer>
  );
}

const ROOM_CENTRE = new THREE.Vector3(0, 0.15, 0.1);

export type View = "overview" | "inside";

/** Overview and close-up camera distances, before fitting to the screen. */
const OVERVIEW_R = 21.5;
const INSIDE_R = 17;

/** Where the camera looks from, for a view and screen shape. */
function cameraGoal(
  goal: THREE.Vector3,
  inside: boolean,
  aspect: number,
  sway: number,
  pullBack = 1,
) {
  // Pull back on narrow screens so the whole flat fits.
  const fit = Math.max(1, 1.5 / aspect);
  const target = inside ? OPENED_CENTRE : ROOM_CENTRE;
  const azimuth = THREE.MathUtils.degToRad(inside ? 28 : 38) + sway;
  const polar = THREE.MathUtils.degToRad(inside ? 60 : 54);
  const r = (inside ? INSIDE_R : OVERVIEW_R) * fit * pullBack;
  return goal.set(
    target.x + r * Math.sin(polar) * Math.sin(azimuth),
    target.y + r * Math.cos(polar),
    target.z + r * Math.sin(polar) * Math.cos(azimuth),
  );
}

/**
 * Eases between the overview of the flat and a close look at the opened wall,
 * with a slow drift. On load it settles in from a little further out.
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
  const look = useRef(ROOM_CENTRE.clone());
  const goal = useMemo(() => new THREE.Vector3(), []);
  const sway = useRef(0);
  const shift = useRef(0);

  useFrame((state, dt) => {
    const { camera, size, clock } = state;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const aspect = size.width / size.height;
    const k = easeStep(dt, instant, 1.1);
    sway.current +=
      ((drift ? Math.sin(clock.elapsedTime * 0.09) * 0.07 : 0) - sway.current) *
      k;
    const inside = view === "inside";
    cameraGoal(goal, inside, aspect, sway.current);
    camera.position.lerp(goal, k);
    look.current.lerp(inside ? OPENED_CENTRE : ROOM_CENTRE, k);
    camera.lookAt(look.current);
    // Nudge the picture down, below the headline.
    shift.current += ((aspect > 1 ? 0.11 : 0.06) - shift.current) * k;
    camera.setViewOffset(
      size.width,
      size.height,
      0,
      -shift.current * size.height,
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

/** Phones, narrow windows and machines with few cores start at the lighter setting. */
function startingQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 8;
  return window.innerWidth < 768 || cores <= 4 ? "low" : "high";
}

/** The landing page's 3D flat. Loaded on the client only, after the headline. */
export default function RoomScene(props: RoomSceneProps) {
  const { view, step, layer, drift, instant, onReady } = props;
  const inside = view === "inside";
  const stage = useChoreography(step, instant);
  // Start a quarter further out and settle in, unless motion is reduced.
  const [start] = useState(() =>
    cameraGoal(
      new THREE.Vector3(),
      false,
      window.innerWidth / window.innerHeight,
      0,
      instant ? 1 : 1.25,
    ).toArray(),
  );
  // Step down if the device can't keep up.
  const [quality, setQuality] = useState<Quality>(startingQuality);
  const shared = useMemo(
    () => ({ instant, dim: inside ? 0.82 : 0 }),
    [instant, inside],
  );

  return (
    <Canvas
      shadows="percentage"
      dpr={quality === "high" ? [1, 2] : 1}
      camera={{ fov: 22, near: 0.1, far: 80, position: start }}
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
      <Lights inside={inside} instant={instant} quality={quality} />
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
      <DraftingMarks show={!inside} instant={instant} />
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
