import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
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

/** Closer than this, an eased value counts as arrived. */
export const SETTLED = 1e-4;

/** What every part of the flat needs: whether to animate, and how far to fade. */
export interface Shared {
  instant: boolean;
  /** 0 = full colour, 1 = faded into the night while a wall is opened. */
  dim: number;
}

/*
 * The scene only renders when something is moving (frameloop "demand").
 * Anything that eases asks for another frame while it's still on its way, and
 * asks for one whenever its props change.
 */

/** Ask for a frame whenever this component re-renders with new props. */
export function useRedrawOnChange() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  });
}

/**
 * A ref for a material whose opacity eases to `goal`, asking for frames until
 * it arrives. Attach it with `ref={...}`.
 */
export function useFade<M extends THREE.Material>(
  goal: number,
  instant: boolean,
  rate = EASE,
) {
  const material = useRef<M>(null);
  useRedrawOnChange();
  useFrame((state, dt) => {
    const m = material.current;
    if (!m) return;
    const gap = goal - m.opacity;
    if (Math.abs(gap) <= SETTLED) {
      m.opacity = goal;
      return;
    }
    m.opacity += gap * easeStep(dt, instant, rate);
    state.invalidate();
  });
  return material;
}

/*
 * Shared materials. Most blocks look alike (a few dozen colours), so they share
 * one material per colour instead of one each: far fewer GPU state changes.
 * They all fade towards night together, driven once per frame by DimDriver.
 */
interface Tracked {
  material: THREE.MeshStandardMaterial;
  day: THREE.Color;
}
const shared = new Map<string, Tracked>();
const night = new THREE.Color(COLORS.night);
const target = new THREE.Color();

/** Keep a material in step with the scene's fade. */
export function trackMaterial(
  key: string,
  make: () => THREE.MeshStandardMaterial,
) {
  let entry = shared.get(key);
  if (!entry) {
    const material = make();
    entry = { material, day: material.color.clone() };
    shared.set(key, entry);
  }
  return entry.material;
}

/** The shared matte material for a colour. */
export function sharedMaterial(color: string, roughness = 0.9, metalness = 0) {
  return trackMaterial(
    `${color}|${roughness}|${metalness}`,
    () => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
  );
}

/** The shared material for a colour, for components that build meshes directly. */
export function useDimMaterial(color: string, roughness = 0.9, metalness = 0) {
  return useMemo(
    () => sharedMaterial(color, roughness, metalness),
    [color, roughness, metalness],
  );
}

/** Fades every shared material towards night as `dim` rises. Place once. */
export function DimDriver({ dim, instant }: Shared) {
  useRedrawOnChange();
  useFrame((state, dt) => {
    const k = easeStep(dt, instant);
    let moving = false;
    for (const { material, day } of shared.values()) {
      target.copy(day).lerp(night, dim);
      const c = material.color;
      if (
        Math.abs(c.r - target.r) +
          Math.abs(c.g - target.g) +
          Math.abs(c.b - target.b) >
        SETTLED * 3
      ) {
        c.lerp(target, k);
        moving = true;
      }
    }
    if (moving) state.invalidate();
  });
  return null;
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
