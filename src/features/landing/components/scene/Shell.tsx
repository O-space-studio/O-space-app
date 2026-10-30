import { useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import oakMap from "@/lib/textures/OAK-01_albedo.jpg";
import oakNormal from "@/lib/textures/OAK-01_normal.jpg";
import { COLORS, CUT, FLOOR, HEAD, SILL, T, WINDOWS } from "../../story";
import { Box } from "./Box";
import {
  S,
  SETTLED,
  easeStep,
  sceneX,
  sceneZ,
  useRedrawOnChange,
  type Shared,
} from "./common";

/** Repeat of the oak texture, from its 0.6 m tile in the catalogue. */
const OAK_TILE = 0.46;
const FLOOR_COLOR = "#dcc8ab";
/** Window frame bars: width and depth, in plan units. */
const BAR = 2.5;
const FRAME_DEPTH = 5;
/** Windows reach up to their head, or to the cut if the walls stop lower. */
const TOP = Math.min(HEAD, CUT);

/**
 * Pale limed oak: the catalogue's OAK-01 grain and plank relief, without its
 * full colour, which reads too busy at this size.
 */
export function Floor({ dim, instant }: Shared) {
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
  useRedrawOnChange();
  useFrame((state, dt) => {
    if (!material.current) return;
    tones.target.copy(tones.day).lerp(tones.night, dim);
    const c = material.current.color;
    const gap =
      Math.abs(c.r - tones.target.r) +
      Math.abs(c.g - tones.target.g) +
      Math.abs(c.b - tones.target.b);
    if (gap > SETTLED * 3) {
      c.lerp(tones.target, easeStep(dt, instant));
      state.invalidate();
    }
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} receiveShadow>
      <planeGeometry args={[FLOOR.w * S, FLOOR.d * S]} />
      <meshStandardMaterial
        ref={material}
        color={FLOOR_COLOR}
        roughnessMap={textures[0]}
        normalMap={textures[1]}
        normalScale={[0.4, 0.4]}
        roughness={0.85}
      />
    </mesh>
  );
}

interface Span {
  from: number;
  to: number;
}

/**
 * A straight outer wall with window openings. `along` is the axis it runs
 * on; `at` is where it sits across that axis (its outer face).
 */
function WallRun({
  common,
  along,
  at,
  from,
  to,
  openings,
}: {
  common: Shared;
  along: "x" | "y";
  at: number;
  from: number;
  to: number;
  openings: Span[];
}) {
  const place = (a: number, b: number, z: number, h: number, depth = T) =>
    along === "x"
      ? { x: a, y: at + (T - depth) / 2, w: b - a, d: depth, z, h }
      : { x: at + (T - depth) / 2, y: a, w: depth, d: b - a, z, h };

  const plaster = { color: COLORS.shell, roughness: 0.95 };
  const parts: React.ReactNode[] = [];
  let cursor = from;
  for (const o of [...openings].sort((p, q) => p.from - q.from)) {
    parts.push(
      <Box
        key={`w${o.from}`}
        {...common}
        {...plaster}
        {...place(cursor, o.from, 0, CUT)}
      />,
      <Box
        key={`s${o.from}`}
        {...common}
        {...plaster}
        {...place(o.from, o.to, 0, SILL)}
      />,
      HEAD < CUT && (
        <Box
          key={`h${o.from}`}
          {...common}
          {...plaster}
          {...place(o.from, o.to, HEAD, CUT - HEAD)}
        />
      ),
      <WindowFrame key={`f${o.from}`} common={common} span={o} place={place} />,
    );
    cursor = o.to;
  }
  parts.push(
    <Box key="end" {...common} {...plaster} {...place(cursor, to, 0, CUT)} />,
  );
  return <>{parts}</>;
}

/** A slim bronze frame with a central mullion, and a pane of faint glass. */
function WindowFrame({
  common,
  span,
  place,
}: {
  common: Shared;
  span: Span;
  place: (
    a: number,
    b: number,
    z: number,
    h: number,
    depth?: number,
  ) => { x: number; y: number; w: number; d: number; z: number; h: number };
}) {
  const bronze = {
    color: COLORS.frame,
    roughness: 0.45,
    metalness: 0.35,
    shadow: false,
  };
  const mid = (span.from + span.to) / 2;
  const tall = TOP - SILL;
  const glass = place(span.from, span.to, SILL, tall, 0.6);
  return (
    <>
      <Box
        {...common}
        {...bronze}
        {...place(span.from, span.from + BAR, SILL, tall, FRAME_DEPTH)}
      />
      <Box
        {...common}
        {...bronze}
        {...place(span.to - BAR, span.to, SILL, tall, FRAME_DEPTH)}
      />
      <Box
        {...common}
        {...bronze}
        {...place(mid - BAR / 2, mid + BAR / 2, SILL, tall, FRAME_DEPTH)}
      />
      <Box
        {...common}
        {...bronze}
        {...place(span.from, span.to, SILL, BAR, FRAME_DEPTH)}
      />
      {HEAD < CUT && (
        <Box
          {...common}
          {...bronze}
          {...place(span.from, span.to, HEAD - BAR, BAR, FRAME_DEPTH)}
        />
      )}
      <mesh
        position={[
          sceneX(glass.x + glass.w / 2),
          (glass.z + glass.h / 2) * S,
          sceneZ(glass.y + glass.d / 2),
        ]}
      >
        <boxGeometry args={[glass.w * S, glass.h * S, glass.d * S]} />
        <meshPhysicalMaterial
          color="#e9efec"
          transparent
          opacity={0.16}
          roughness={0.05}
          metalness={0}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

/** The cut-away flat: base slab, tall north and west walls with windows, low lips. */
export function Shell({ common }: { common: Shared }) {
  const plaster = { color: COLORS.shell, roughness: 0.95 };
  return (
    <>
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
      <WallRun
        common={common}
        along="x"
        at={-T}
        from={0}
        to={FLOOR.w}
        openings={WINDOWS.north}
      />
      <WallRun
        common={common}
        along="y"
        at={-T}
        from={-T}
        to={FLOOR.d + T}
        openings={WINDOWS.west}
      />
      <Box
        {...common}
        {...plaster}
        x={0}
        y={FLOOR.d}
        w={FLOOR.w}
        d={T}
        h={16}
      />
      <Box
        {...common}
        {...plaster}
        x={FLOOR.w}
        y={-T}
        w={T}
        d={FLOOR.d + 2 * T}
        h={16}
      />
    </>
  );
}
