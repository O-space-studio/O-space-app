import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { COLORS, FLOOR, H } from "../../story";

/** Plan units to scene units: the 600 × 400 floor becomes 6 × 4. */
export const S = 0.01;
/** How quickly things settle; lower is calmer. */
export const EASE = 2.6;
/** Walls are H tall and stand for a 2.6 m ceiling, which sets the real-world scale. */
export const METRES_PER_UNIT = 2.6 / (H * S);

/** The late-afternoon sun, behind the north windows and to the west. */
export const SUN = new THREE.Vector3(-4.5, 7, -5.5);

/** Plan x (east) and y (south) to scene x and z. */
export const sceneX = (x: number) => (x - FLOOR.w / 2) * S;
export const sceneZ = (y: number) => (y - FLOOR.d / 2) * S;

/** Fraction of the way to a target to move this frame. */
export const easeStep = (dt: number, instant: boolean, rate = EASE) =>
  instant ? 1 : 1 - Math.exp(-dt * rate);

/** What every part of the flat needs: whether to animate, and how far to fade. */
export interface Shared {
  instant: boolean;
  /** 0 = full colour, 1 = faded into the night while a wall is opened. */
  dim: number;
}

/**
 * A matte material that fades towards night as `dim` rises. One material can
 * be shared by many meshes (all the leaves of a plant, say).
 */
export function useDimMaterial(
  color: string,
  { instant, dim }: Shared,
  roughness = 0.9,
  metalness = 0,
) {
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    [color, roughness, metalness],
  );
  const tones = useMemo(
    () => ({
      day: new THREE.Color(color),
      night: new THREE.Color(COLORS.night),
      target: new THREE.Color(),
    }),
    [color],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, dt) => {
    tones.target.copy(tones.day).lerp(tones.night, dim);
    material.color.lerp(tones.target, easeStep(dt, instant));
  });
  return material;
}

/** Repeatable pseudo-random numbers, so plants grow the same way every visit. */
export function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
