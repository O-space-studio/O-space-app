import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { COLORS, DECOR } from "../../story";
import { Box } from "./Box";
import {
  easeStep,
  sceneX,
  sceneZ,
  useDimMaterial,
  type Shared,
} from "./common";

/* Furniture, built from a few soft blocks that move together. Plan units. */

/** A floor lamp by the sofa: round base, slim stem and a softly glowing linen shade. */
export function FloorLamp({ common }: { common: Shared }) {
  const metal = useDimMaterial(COLORS.frame, common, 0.4, 0.4);
  const shade = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((_, dt) => {
    if (!shade.current) return;
    // The shade glows a little more as the room dims around it.
    const glow = 0.25 + common.dim * 0.6;
    shade.current.emissiveIntensity +=
      (glow - shade.current.emissiveIntensity) * easeStep(dt, common.instant);
  });
  const x = sceneX(DECOR.lamp.x);
  const z = sceneZ(DECOR.lamp.y);
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.006, 0]} material={metal} castShadow receiveShadow>
        <cylinderGeometry args={[0.05, 0.055, 0.012, 32]} />
      </mesh>
      <mesh position={[0, 0.29, 0]} material={metal} castShadow>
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

/** A 150 × 54 sofa facing north, its back against the south. */
export function Sofa({
  common,
  x,
  y,
}: {
  common: Shared;
  x: number;
  y: number;
}) {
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
export function Table({
  common,
  x,
  y,
}: {
  common: Shared;
  x: number;
  y: number;
}) {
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
export function Bed({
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
export function Desk({ common, up }: { common: Shared; up: boolean }) {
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
