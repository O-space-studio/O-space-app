import { useTexture } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { type Finish, finish } from "../../finishes";
import { FINISH_CYCLE, FINISH_MS, FINISH_NEUTRAL } from "../../story";
import { METRES_PER_UNIT, S } from "./common";
import {
  type BuildParts,
  type LayerProps,
  type Look,
  MergedLayer,
} from "./MergedLayer";

/** The finishes the panels step through, each with its relief where the catalogue has one. */
const FINISHES: Finish[] = FINISH_CYCLE.map((id) =>
  finish(id, { relief: true }),
);
/** Shown before the cycle starts. */
const NEUTRAL = finish(FINISH_NEUTRAL);
const RELIEF_URLS = FINISHES.flatMap((f) => (f.normalMap ? [f.normalMap] : []));
/** How strongly the relief shows. Faint, like the rest of the scene. */
const RELIEF = 0.45;
/**
 * The glow while the finish layer is shown. Softer than the other layers', so
 * dark and strong colours don't wash out toward beige.
 */
const GLOW = 0.08;

/** A flat normal map for finishes without relief, so swapping finishes never rebuilds the shader. */
const FLAT = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
FLAT.needsUpdate = true;

const NEUTRAL_LOOK: Look = {
  color: NEUTRAL.color,
  roughness: NEUTRAL.roughness,
  metalness: NEUTRAL.metalness,
  normalMap: FLAT,
  normalScale: 0,
};

/** One plain slab the full size of the layer. */
const buildSlab: BuildParts = ({ length, depth, height }, vertical) => {
  const geometry = vertical
    ? new THREE.BoxGeometry(depth * S, height * S, length * S)
    : new THREE.BoxGeometry(length * S, height * S, depth * S);
  geometry.translate(0, (height * S) / 2, 0);
  const { color, roughness, metalness } = FINISHES[0];
  return [{ geometry, look: { color, roughness, metalness } }];
};

/**
 * Which finish in the cycle is on the wall. While `active`, starts from the
 * first and moves on every FINISH_MS, looping; otherwise holds where it is.
 */
export function useFinishCycle(active: boolean) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active) return;
    let i = 0;
    const reset = setTimeout(() => setIndex(0), 0);
    const timer = setInterval(() => {
      i = (i + 1) % FINISHES.length;
      setIndex(i);
    }, FINISH_MS);
    return () => {
      clearTimeout(reset);
      clearInterval(timer);
    };
  }, [active]);
  return index;
}

/**
 * The finish panels on one face of the opened wall, showing finish `index`
 * of FINISH_CYCLE, or the neutral finish for -1. Each change fades to the new
 * colour.
 */
export function FinishSlab({
  index,
  ...props
}: LayerProps & { index: number }) {
  const normals = useTexture(RELIEF_URLS);
  const [face] = useState(() => ({
    length: (props.vertical ? props.d : props.w) * S,
    height: props.h * S,
  }));
  // Each finish's look. A slab's front face spans 0 to 1 in its texture
  // coordinates, so the relief repeats once per real-world tile across it.
  const looks = useMemo(() => {
    let next = 0;
    return FINISHES.map((f): Look => {
      let normalMap: THREE.Texture = FLAT;
      if (f.normalMap) {
        const relief = normals[next++].clone();
        relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
        const tile = (f.repeatMeters ?? 0.6) / METRES_PER_UNIT;
        relief.repeat.set(face.length / tile, face.height / tile);
        normalMap = relief;
      }
      return {
        color: f.color,
        roughness: f.roughness,
        metalness: f.metalness,
        normalMap,
        normalScale: f.normalScale * RELIEF,
      };
    });
  }, [normals, face]);
  useEffect(
    () => () =>
      looks.forEach(({ normalMap }) => {
        if (normalMap !== FLAT) normalMap?.dispose();
      }),
    [looks],
  );

  return (
    <MergedLayer
      {...props}
      build={buildSlab}
      look={index < 0 ? NEUTRAL_LOOK : looks[index]}
      glowStrength={GLOW}
    />
  );
}
