import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { COLORS, DECOR, DESK } from "../../story";
import { Box } from "./Box";
import {
  SETTLED,
  easeStep,
  sceneX,
  sceneZ,
  useDimMaterial,
  useRedrawOnChange,
  type Shared,
} from "./common";

/*
 * Furniture, built from a few soft blocks that move together. Plan units.
 * Only the big pieces cast shadows; legs, slats and other small parts don't,
 * which keeps the shadow pass light.
 */

/** A floor lamp by the sofa: round base, slim stem and a softly glowing linen shade. */
export function FloorLamp({ common }: { common: Shared }) {
  const metal = useDimMaterial(COLORS.frame, 0.4, 0.4);
  const shade = useRef<THREE.MeshStandardMaterial>(null);
  useRedrawOnChange();
  useFrame((state, dt) => {
    if (!shade.current) return;
    // The shade glows a little more as the room dims around it.
    const glow = 0.25 + common.dim * 0.6;
    const gap = glow - shade.current.emissiveIntensity;
    if (Math.abs(gap) > SETTLED) {
      shade.current.emissiveIntensity += gap * easeStep(dt, common.instant);
      state.invalidate();
    }
  });
  const x = sceneX(DECOR.lamp.x);
  const z = sceneZ(DECOR.lamp.y);
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.006, 0]} material={metal} receiveShadow>
        <cylinderGeometry args={[0.05, 0.055, 0.012, 32]} />
      </mesh>
      <mesh position={[0, 0.29, 0]} material={metal}>
        <cylinderGeometry args={[0.005, 0.005, 0.56, 12]} />
      </mesh>
      <mesh position={[0, 0.6, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.065, 0.1, 40, 1, true]} />
        <meshStandardMaterial
          ref={shade}
          color="#f3ece1"
          emissive="#ffd9a8"
          emissiveIntensity={0.25}
          roughness={0.95}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/** Common props for a piece that eases into place and can rise or sink. */
interface Piece {
  common: Shared;
  up?: boolean;
  delay?: number;
}

/**
 * A 150 × 54 sofa facing north, its back against the south: short legs, a
 * base, three seat and three back cushions with small gaps, rounded arms.
 */
export function Sofa({ common, x, y }: Piece & { x: number; y: number }) {
  const w = 150;
  const d = 54;
  const arm = 12;
  const fabric = { color: COLORS.sofa, roughness: 0.97 };
  const cushion = { color: COLORS.cushion, roughness: 0.98, shadow: false };
  const seatW = (w - 2 * arm - 4) / 3;
  return (
    <>
      {[
        [x + 4, y + 4],
        [x + w - 7, y + 4],
        [x + 4, y + d - 7],
        [x + w - 7, y + d - 7],
      ].map(([lx, ly], i) => (
        <Box
          key={`leg${i}`}
          {...common}
          shadow={false}
          x={lx}
          y={ly}
          w={3}
          d={3}
          h={4}
          color={COLORS.wood}
          roughness={0.6}
        />
      ))}
      <Box {...common} {...fabric} x={x} y={y} w={w} d={d} h={9} z={4} />
      <Box
        {...common}
        {...fabric}
        x={x}
        y={y + d - 12}
        w={w}
        d={12}
        h={27}
        z={4}
      />
      <Box {...common} {...fabric} x={x} y={y} w={arm} d={d} h={20} z={4} />
      <Box
        {...common}
        {...fabric}
        x={x + w - arm}
        y={y}
        w={arm}
        d={d}
        h={20}
        z={4}
      />
      {[0, 1, 2].map((i) => {
        const cx = x + arm + 1 + i * (seatW + 1);
        return (
          <group key={`cushions${i}`}>
            <Box
              {...common}
              {...cushion}
              x={cx}
              y={y + 2}
              w={seatW}
              d={d - 15}
              h={7}
              z={13}
            />
            <Box
              {...common}
              {...cushion}
              x={cx}
              y={y + d - 21}
              w={seatW}
              d={9}
              h={17}
              z={20}
            />
          </group>
        );
      })}
    </>
  );
}

/** A chair facing `facing` (+1 south, -1 north): seat, back and four legs. */
function Chair({
  common,
  x,
  y,
  facing,
}: Piece & { x: number; y: number; facing: 1 | -1 }) {
  const size = 16;
  const wood = { color: COLORS.wood, roughness: 0.6, shadow: false };
  const backY = facing > 0 ? y : y + size - 2.5;
  return (
    <>
      {[
        [x + 1, y + 1],
        [x + size - 3, y + 1],
        [x + 1, y + size - 3],
        [x + size - 3, y + size - 3],
      ].map(([lx, ly], i) => (
        <Box key={i} {...common} {...wood} x={lx} y={ly} w={2} d={2} h={16} />
      ))}
      <Box
        {...common}
        shadow={false}
        x={x}
        y={y}
        w={size}
        d={size}
        h={3}
        z={16}
        color={COLORS.dining}
        roughness={0.55}
      />
      <Box
        {...common}
        {...wood}
        x={x + 1}
        y={backY}
        w={size - 2}
        d={2.5}
        h={16}
        z={19}
      />
    </>
  );
}

/** An 84 × 60 oak dining table on slim legs, with a chair on each long side. */
export function Table({ common, x, y }: Piece & { x: number; y: number }) {
  const w = 84;
  const d = 60;
  const legs = [
    [x + 6, y + 6],
    [x + w - 9, y + 6],
    [x + 6, y + d - 9],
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
        h={2.5}
        z={31}
        color={COLORS.dining}
        roughness={0.5}
      />
      {legs.map(([lx, ly], i) => (
        <Box
          key={i}
          {...common}
          shadow={false}
          x={lx}
          y={ly}
          w={3}
          d={3}
          h={31}
          color={COLORS.wood}
          roughness={0.6}
        />
      ))}
      {/* Keyed by place, not position, so the chairs move with the table */}
      {[x + 12, x + w - 28].map((cx, i) => (
        <group key={i}>
          <Chair common={common} x={cx} y={y - 17} facing={1} />
          <Chair common={common} x={cx} y={y + d + 1} facing={-1} />
        </group>
      ))}
    </>
  );
}

/**
 * A bed with its head to the north: upholstered headboard, frame, mattress,
 * pillows and a duvet folded at the foot. With `bedside`, a small table and
 * lamp stand to its west.
 */
export function Bed({
  common,
  x,
  y,
  w,
  d,
  h,
  up = true,
  delay = 0,
  bedside = false,
}: Piece & {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  bedside?: boolean;
}) {
  const frame = h * 0.45;
  const pillows = w > 70 ? 2 : 1;
  const pillowW = (w - 12 - (pillows - 1) * 4) / pillows;
  const rising = { up, delay };
  const linen = { roughness: 0.98, shadow: false };
  return (
    <>
      <Box
        {...common}
        {...rising}
        x={x}
        y={y}
        w={w}
        d={6}
        h={h + 20}
        color={COLORS.headboard}
        roughness={0.95}
      />
      <Box
        {...common}
        {...rising}
        x={x}
        y={y + 6}
        w={w}
        d={d - 6}
        h={frame}
        color={COLORS.bedFrame}
        roughness={0.9}
      />
      <Box
        {...common}
        {...rising}
        {...linen}
        x={x + 2}
        y={y + 7}
        w={w - 4}
        d={d - 9}
        h={h - frame}
        z={frame}
        color={COLORS.bed}
      />
      {Array.from({ length: pillows }, (_, i) => (
        <Box
          key={i}
          {...common}
          {...rising}
          {...linen}
          x={x + 6 + i * (pillowW + 4)}
          y={y + 10}
          w={pillowW}
          d={Math.min(15, d * 0.18)}
          h={5}
          z={h}
          color={COLORS.pillow}
        />
      ))}
      {/* Duvet over the lower part, and its fold at the foot */}
      <Box
        {...common}
        {...rising}
        {...linen}
        x={x + 1}
        y={y + d * 0.42}
        w={w - 2}
        d={d * 0.58 - 1}
        h={2}
        z={h}
        color={COLORS.duvet}
      />
      <Box
        {...common}
        {...rising}
        {...linen}
        x={x}
        y={y + d - 16}
        w={w}
        d={14}
        h={3.5}
        z={h}
        color={COLORS.throw}
      />
      {bedside && (
        <>
          <Box
            {...common}
            x={x - 26}
            y={y + 2}
            w={22}
            d={22}
            h={20}
            color={COLORS.dining}
            roughness={0.55}
          />
          <Box
            {...common}
            shadow={false}
            x={x - 19}
            y={y + 9}
            w={8}
            d={8}
            h={2}
            z={20}
            color={COLORS.frame}
            roughness={0.4}
            metalness={0.3}
          />
          <Box
            {...common}
            shadow={false}
            x={x - 20}
            y={y + 8}
            w={10}
            d={10}
            h={9}
            z={22}
            color={COLORS.shade}
            roughness={0.95}
            glow
          />
        </>
      )}
    </>
  );
}

/**
 * The child's bed: a cot with slatted rails at nursery size, a single bed
 * with a low headboard once it grows. The parts swap smoothly as it resizes.
 */
export function KidBed({
  common,
  x,
  y,
  w,
  d,
  h,
  up = true,
}: Piece & { x: number; y: number; w: number; d: number; h: number }) {
  const isCot = w < 70;
  const delay = up ? 400 : 0;
  const rail = { color: COLORS.door, roughness: 0.6, delay, shadow: false };
  const posts = [
    [x, y],
    [x + w - 3, y],
    [x, y + d - 3],
    [x + w - 3, y + d - 3],
  ];
  const slats = Array.from({ length: 9 }, (_, i) => x + 4 + (i * (w - 10)) / 8);
  return (
    <>
      <Bed
        common={common}
        x={x}
        y={y}
        w={w}
        d={d}
        h={isCot ? 14 : h}
        up={up && !isCot}
        delay={delay}
      />
      {/* The cot: a mattress inside posts and slatted sides */}
      <Box
        {...common}
        x={x + 2}
        y={y + 2}
        w={w - 4}
        d={d - 4}
        h={12}
        z={4}
        up={up && isCot}
        delay={delay}
        color={COLORS.bed}
        roughness={0.98}
      />
      {posts.map(([px, py], i) => (
        <Box
          key={`post${i}`}
          {...common}
          {...rail}
          x={px}
          y={py}
          w={3}
          d={3}
          h={30}
          up={up && isCot}
        />
      ))}
      {[y, y + d - 2].map((ry) => (
        <group key={`side${ry}`}>
          <Box
            {...common}
            {...rail}
            x={x}
            y={ry}
            w={w}
            d={2}
            h={2}
            z={28}
            up={up && isCot}
          />
          {slats.map((sx) => (
            <Box
              key={sx}
              {...common}
              {...rail}
              x={sx}
              y={ry}
              w={1.5}
              d={2}
              h={24}
              z={4}
              up={up && isCot}
            />
          ))}
        </group>
      ))}
    </>
  );
}

/**
 * The study: a desk against the front of the flat, with side panels and a
 * task lamp, and a chair pulled up on its north side.
 */
export function Desk({ common, up = true }: Piece) {
  const { x, y } = DESK;
  // Waits for the walls when rising; sinks at once, out of the way.
  const rising = { up, delay: up ? 400 : 0 };
  const top = { color: COLORS.desk, roughness: 0.55 };
  const metal = {
    color: COLORS.frame,
    roughness: 0.4,
    metalness: 0.35,
    shadow: false,
  };
  const chair = { x: x + 37, y: y - 30 };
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
      {/* Task lamp: base, arm and head, towards the back of the desk */}
      <Box
        {...common}
        {...rising}
        {...metal}
        x={x + 80}
        y={y + 28}
        w={8}
        d={8}
        h={1.5}
        z={36}
      />
      <Box
        {...common}
        {...rising}
        {...metal}
        x={x + 83}
        y={y + 31}
        w={2}
        d={2}
        h={18}
        z={37}
      />
      <Box
        {...common}
        {...rising}
        {...metal}
        x={x + 72}
        y={y + 29}
        w={14}
        d={5}
        h={3}
        z={53}
      />
      {/* Chair: base, column, seat, and its back to the north */}
      <Box
        {...common}
        {...rising}
        {...metal}
        x={chair.x}
        y={chair.y}
        w={22}
        d={22}
        h={2}
      />
      <Box
        {...common}
        {...rising}
        {...metal}
        x={chair.x + 9}
        y={chair.y + 9}
        w={4}
        d={4}
        h={18}
        z={2}
      />
      <Box
        {...common}
        {...rising}
        shadow={false}
        color={COLORS.sofa}
        roughness={0.95}
        x={chair.x + 1}
        y={chair.y + 1}
        w={20}
        d={20}
        h={4}
        z={20}
      />
      <Box
        {...common}
        {...rising}
        shadow={false}
        color={COLORS.sofa}
        roughness={0.95}
        x={chair.x + 1}
        y={chair.y}
        w={20}
        d={4}
        h={20}
        z={24}
      />
    </>
  );
}
