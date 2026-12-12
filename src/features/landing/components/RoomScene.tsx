"use client";

// No page renders this scene: it is kept only to re-record the landing clips listed in story.ts.

import {
  ContactShadows,
  Environment,
  Lightformer,
  PerformanceMonitor,
} from "@react-three/drei";
import { Canvas, useFrame, type RootState } from "@react-three/fiber";
import { EffectComposer, N8AO } from "@react-three/postprocessing";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { checkStages, choreograph } from "../collisions";
import { OPEN, explodeAt } from "../explode";
import { finish as lookUpFinish } from "../finishes";
import {
  BEDS,
  BRACKET_COLOR,
  COLORS,
  CUT,
  FINISH_LAYER,
  FIXED_DOORS,
  FIXED_WALLS,
  FLOOR,
  INSIDE_PASS_MS,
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
import {
  DimDriver,
  S,
  SETTLED,
  SUN,
  easeStep,
  useRedrawOnChange,
} from "./scene/common";
import { Door } from "./scene/Door";
import { FinishConnectors } from "./scene/FinishConnectors";
import { FinishSlab, useFinishCycle } from "./scene/FinishSlab";
import { Bed, Desk, FloorLamp, KidBed, Sofa, Table } from "./scene/Furniture";
import { FiddleFig, OliveTree, SillPlant } from "./scene/Plants";
import { Floor, Shell } from "./scene/Shell";
import { DraftingMarks, Ground, LeafShadows } from "./scene/Surroundings";
import { WallCore } from "./scene/WallCore";

const wallBox = (w: PlanWall) =>
  w.vertical
    ? { x: w.x, y: w.y, w: T, d: w.len }
    : { x: w.x, y: w.y, w: w.len, d: T };

/** The middle of the opened wall, at the height its lifted layers float. */
const OPENED_CENTRE = (() => {
  const box = wallBox(OPENED_WALL);
  return new THREE.Vector3(
    (box.x + box.w / 2 - FLOOR.w / 2) * S,
    0.95,
    (box.y + box.d / 2 - FLOOR.d / 2) * S,
  );
})();

/**
 * A slice through the opened wall's thickness: `offset` and `depth` across
 * it, the full length along it. Works for walls in either direction.
 */
const slice = (offset: number, depth: number) =>
  OPENED_WALL.vertical
    ? {
        x: OPENED_WALL.x + offset,
        y: OPENED_WALL.y,
        w: depth,
        d: OPENED_WALL.len,
      }
    : {
        x: OPENED_WALL.x,
        y: OPENED_WALL.y + offset,
        w: OPENED_WALL.len,
        d: depth,
      };

/** In the same order as the walls in Flat: the fixed ones, then n1 and n2. */
const wallFinishes = [
  ...WALL_FINISHES.fixed,
  WALL_FINISHES.n1,
  WALL_FINISHES.n2,
].map((id) => lookUpFinish(id));

// Flag any stage where things clip, while developing. Never runs in production.
if (process.env.NODE_ENV !== "production") {
  const clashes = checkStages();
  if (clashes.length > 0) {
    console.warn(`Landing flat: things overlap.\n${clashes.join("\n")}`);
  }
}

/** Runs `run` after `ms`; returns a cancel. The recorder swaps in its own clock. */
export type Schedule = (run: () => void, ms: number) => () => void;
const realSchedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/**
 * The arrangement on screen. When the stage changes, it steps through the
 * moves from `choreograph`, so walls are lifted out of the way instead of
 * passing through furniture. Reduced motion jumps straight to the new stage.
 */
function useChoreography(
  step: number,
  instant: boolean,
  schedule: Schedule = realSchedule,
): Stage {
  const [shown, setShown] = useState<Stage>(() => STAGES[step]);
  const current = useRef<Stage>(STAGES[step]);
  useEffect(() => {
    const target = STAGES[step];
    const frames = instant
      ? [{ stage: target, delay: 0 }]
      : choreograph(current.current, target);
    const cancels = frames.map((frame) =>
      schedule(() => {
        current.current = frame.stage;
        setShown(frame.stage);
      }, frame.delay),
    );
    return () => cancels.forEach((cancel) => cancel());
  }, [step, instant, schedule]);
  return shown;
}

interface FlatProps {
  stage: Stage;
  inside: boolean;
  layer: number;
  instant: boolean;
  /** See RoomSceneProps. */
  finish?: number;
  /** See RoomSceneProps. */
  clipMs?: number;
}

/** How far the opened wall rises out of the flat, and how far its pieces fly apart. */
const LIFT = 100;
const BRACKET_GAP = 28;
const LAYER_GAP = 16;

function Flat({ stage: s, inside, layer, instant, finish, clipMs }: FlatProps) {
  const common = { instant, dim: inside ? 0.82 : 0 };

  const walls = [...FIXED_WALLS, s.n1, s.n2];
  // With the clip's time, the opened wall comes apart piece by piece and
  // follows it exactly; without it, it's simply open.
  const snap = clipMs !== undefined;
  const e = snap ? explodeAt(clipMs) : OPEN;
  const lift = LIFT * e.lift;
  /** How far each entry in WALL_BUILD_UP has come out. The core stays. */
  const out = [e.finish[0], e.connectors[0], 0, e.connectors[1], e.finish[1]];
  // While it's whole, the wall reads as one piece: nothing dims.
  const apart = e.brackets > 0 || out.some((v) => v > 0);
  // The finish panels step through the catalogue while their layer is shown.
  // Neutral until their caption, then they hold on the last one shown.
  const cycle = useFinishCycle(
    inside && layer === FINISH_LAYER && finish === undefined,
  );
  const finishIndex = finish ?? (!inside || layer < FINISH_LAYER ? -1 : cycle);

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
      {BEDS.map((bed) => (
        <Bed
          key={bed.x}
          common={common}
          x={bed.x}
          y={bed.y}
          w={104}
          d={126}
          h={24}
          bedside
        />
      ))}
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
      <FiddleFig />
      <OliveTree />
      <SillPlant />

      {/* The O.space walls, cut away like a model, with their tracks. The
          opened one steps aside while its layers are shown. */}
      {walls.map((w, i) => (
        // The opened wall swaps at once for its pieces, which start in its place.
        <group key={i} visible={!(inside && w === OPENED_WALL)}>
          <Box
            {...common}
            {...wallBox(w)}
            h={CUT}
            up={w.up}
            delay={i === walls.length - 1 ? 300 : 0}
            color={COLORS.finish}
            finish={wallFinishes[i]}
            cap
            base
          />
        </group>
      ))}
      {/* Every gap in a wall is a doorway, so no wall ends in mid-air */}
      {[...FIXED_DOORS, doorOf(s)].map((door, i) => (
        <Door key={i} door={door} common={common} />
      ))}

      {/* Inside the opened wall: brackets top and bottom, then its layers.
          Together they are the wall, whole, until they come apart. */}
      <group visible={inside}>
        {[-1, 1].map((side) => (
          <Box
            key={`bracket${side}`}
            instant={instant}
            snap={snap}
            // The wall's own width: they don't grow as its layers spread.
            {...slice(-3, T + 6)}
            h={3}
            z={
              side < 0
                ? lift - BRACKET_GAP * e.brackets
                : lift + CUT - 3 + BRACKET_GAP * e.brackets
            }
            dim={inside && apart && layer !== 0 ? 0.55 : 0}
            glow={inside && layer === 0}
            color={BRACKET_COLOR}
            roughness={0.4}
            metalness={0.3}
          />
        ))}
        {WALL_BUILD_UP.map((part, i) => {
          const placed = {
            instant,
            snap,
            ...slice(part.offset + (i - 2) * LAYER_GAP * out[i], part.depth),
            h: CUT - 6,
            z: 3 + lift,
            vertical: OPENED_WALL.vertical,
            up: true,
            dim: inside && apart && layer !== part.layer ? 0.55 : 0,
            glow: inside && layer === part.layer,
          };
          if ("finish" in part) {
            return (
              <FinishSlab key={`layer${i}`} {...placed} index={finishIndex} />
            );
          }
          if ("connectors" in part) {
            return (
              <FinishConnectors
                key={`layer${i}`}
                {...placed}
                facing={part.connectors}
              />
            );
          }
          return <WallCore key={`layer${i}`} {...placed} />;
        })}
      </group>
    </>
  );
}

/**
 * Full quality on capable devices; lighter settings on phones and slow
 * machines; and the finest, regardless of cost, for recording the landing video.
 */
type Quality = "capture" | "high" | "low";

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
  useRedrawOnChange();

  useFrame((state, dt) => {
    const k = easeStep(dt, instant);
    let moving = false;
    const to = (light: THREE.Light | null, day: number, night: number) => {
      if (!light) return;
      const gap = (inside ? night : day) - light.intensity;
      if (Math.abs(gap) <= SETTLED) return;
      light.intensity += gap * k;
      moving = true;
    };
    to(sky.current, 1.05, 0.18);
    to(fill.current, 1.3, 0.12);
    to(sun.current, 2.3, 0.35);
    to(spot.current, 0, 9);
    if (moving) state.invalidate();
  });

  const shadowSize = { capture: 4096, high: 2048, low: 1024 }[quality];
  return (
    <>
      <hemisphereLight ref={sky} args={["#fffaf4", "#e6dccd", 1.05]} />
      <directionalLight
        ref={fill}
        position={[6, 6, 8]}
        intensity={1.3}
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
        // In texels, so twice the map takes twice the radius for the same softness.
        shadow-radius={{ capture: 14, high: 7, low: 9 }[quality]}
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
 * Half resolution keeps it cheap; it's soft by nature.
 */
const AO_QUALITY = {
  capture: "ultra",
  high: "medium",
  low: "performance",
} as const;

function Effects({ quality }: { quality: Quality }) {
  const high = quality !== "low";
  return (
    <EffectComposer multisampling={high ? 4 : 0}>
      <N8AO
        aoRadius={0.32}
        distanceFalloff={0.6}
        intensity={high ? 2.4 : 1.8}
        color="#3c2a20"
        halfRes={quality !== "capture"}
        quality={AO_QUALITY[quality]}
      />
    </EffectComposer>
  );
}

const ROOM_CENTRE = new THREE.Vector3(0, 0.15, 0.1);

export type View = "overview" | "inside";

/** Overview and close-up camera distances, before fitting to the screen. */
const OVERVIEW_R = 21.5;
const INSIDE_R = 15;

/** How far the camera drifts around the opened wall, in degrees either way. */
const DRIFT = { azimuth: 6, polar: 2 };

/**
 * Where the camera looks from, for a view and screen shape. `drift`, from -1
 * to 1 each way, swings it a little around the opened wall.
 */
function cameraGoal(
  goal: THREE.Vector3,
  inside: boolean,
  aspect: number,
  pullBack = 1,
  drift = { azimuth: 0, polar: 0 },
) {
  // Pull back on narrow screens so the whole flat fits.
  const fit = Math.max(1, 1.5 / aspect);
  const target = inside ? OPENED_CENTRE : ROOM_CENTRE;
  // Inside a wall, look along it from the side, so its layers fan out in view.
  const azimuth = THREE.MathUtils.degToRad(
    (inside ? 62 : 38) + DRIFT.azimuth * drift.azimuth,
  );
  const polar = THREE.MathUtils.degToRad(
    (inside ? 58 : 54) + DRIFT.polar * drift.polar,
  );
  const r = (inside ? INSIDE_R : OVERVIEW_R) * fit * pullBack;
  return goal.set(
    target.x + r * Math.sin(polar) * Math.sin(azimuth),
    target.y + r * Math.cos(polar),
    target.z + r * Math.sin(polar) * Math.cos(azimuth),
  );
}

/**
 * Eases between the overview of the flat and a close look at the opened wall.
 * On load it settles in from a little further out. Inside, on the clip's
 * clock, it drifts in a slow figure of eight, once per pass, so it ends each
 * pass where it began and the loop joins without a jump.
 */
function CameraRig({
  view,
  instant,
  clipMs,
}: {
  view: View;
  instant: boolean;
  clipMs?: number;
}) {
  const look = useRef(ROOM_CENTRE.clone());
  const goal = useMemo(() => new THREE.Vector3(), []);
  const shift = useRef(0);
  useRedrawOnChange();

  useFrame((state, dt) => {
    const { camera, size } = state;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const aspect = size.width / size.height;
    const k = easeStep(dt, instant, 1.1);
    const inside = view === "inside";
    const turn =
      inside && !instant && clipMs !== undefined
        ? (2 * Math.PI * clipMs) / INSIDE_PASS_MS
        : 0;
    cameraGoal(goal, inside, aspect, 1, {
      azimuth: Math.sin(turn),
      polar: Math.sin(2 * turn),
    });
    const target = inside ? OPENED_CENTRE : ROOM_CENTRE;
    const shiftGoal = aspect > 1 ? 0.11 : 0.06;
    const moving =
      camera.position.distanceTo(goal) > 0.002 ||
      look.current.distanceTo(target) > 0.002 ||
      Math.abs(shiftGoal - shift.current) > SETTLED;
    camera.position.lerp(goal, k);
    look.current.lerp(target, k);
    camera.lookAt(look.current);
    // Nudge the picture down, below the headline.
    shift.current += (shiftGoal - shift.current) * k;
    camera.setViewOffset(
      size.width,
      size.height,
      0,
      -shift.current * size.height,
      size.width,
      size.height,
    );
    if (moving) state.invalidate();
  });
  return null;
}

export interface RoomSceneProps {
  step: number;
  view: View;
  layer: number;
  /** Snap instead of easing, for reduced motion. */
  instant: boolean;
  onReady?: (state: RootState) => void;
  /** Render frame by frame onto an opaque background, for recording the landing video. */
  capture?: { background: string; schedule: Schedule };
  /**
   * The opened wall's finish, as an index into FINISH_CYCLE (-1 for the
   * neutral one). The recorder sets it from the clip's time; otherwise the
   * scene steps through them itself while the finish panels are shown.
   */
  finish?: number;
  /**
   * Time into the inside clip, in ms. The recorder sets it, and the opened
   * wall comes apart and back together on it (explode.ts); without it, the
   * wall is simply open.
   */
  clipMs?: number;
}

/** Phones, narrow windows and machines with few cores start at the lighter setting. */
function startingQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 8;
  return window.innerWidth < 768 || cores <= 4 ? "low" : "high";
}

/**
 * The landing page's 3D flat. Loaded on the client only, after the headline.
 * It renders only while something moves, so it costs nothing when still.
 */
export default function RoomScene(props: RoomSceneProps) {
  const { view, step, layer, instant, onReady, capture, finish, clipMs } =
    props;
  const inside = view === "inside";
  const stage = useChoreography(step, instant, capture?.schedule);
  // Start a quarter further out and settle in, unless motion is reduced.
  const [start] = useState(() =>
    cameraGoal(
      new THREE.Vector3(),
      false,
      window.innerWidth / window.innerHeight,
      instant ? 1 : 1.25,
    ).toArray(),
  );
  // Step down if the device can't keep up.
  const [quality, setQuality] = useState<Quality>(() =>
    capture ? "capture" : startingQuality(),
  );
  const shared = useMemo(
    () => ({ instant, dim: inside ? 0.82 : 0 }),
    [instant, inside],
  );

  return (
    <Canvas
      frameloop={capture ? "never" : "demand"}
      shadows="percentage"
      dpr={capture ? 2 : quality === "high" ? [1, 1.5] : 1}
      camera={{ fov: 22, near: 0.1, far: 80, position: start }}
      gl={{
        antialias: false,
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: !!capture,
      }}
      onCreated={(state) => {
        state.gl.toneMapping = THREE.NeutralToneMapping;
        state.gl.toneMappingExposure = 1.02;
        onReady?.(state);
      }}
    >
      {capture ? (
        <color attach="background" args={[capture.background]} />
      ) : (
        <PerformanceMonitor onDecline={() => setQuality("low")} />
      )}
      <DimDriver {...shared} />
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
      <LeafShadows />
      <Suspense fallback={null}>
        <Floor {...shared} />
        <Flat
          stage={stage}
          inside={inside}
          layer={layer}
          instant={instant}
          finish={finish}
          clipMs={clipMs}
        />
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
      <CameraRig view={view} instant={instant} clipMs={clipMs} />
      <Effects quality={quality} />
    </Canvas>
  );
}
