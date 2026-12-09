import { useTexture } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { type Finish, finish } from "../../finishes";
import {
  FINISH_CYCLE,
  FINISH_MS,
  FINISH_NEUTRAL,
  FINISH_PHOTOS,
} from "../../story";
import { METRES_PER_UNIT, S } from "./common";
import {
  type BuildParts,
  type LayerProps,
  type Look,
  MergedLayer,
} from "./MergedLayer";

/**
 * The finishes the panels step through, each with its relief where the
 * catalogue has one, and those in FINISH_PHOTOS with their photo too.
 */
const FINISHES: Finish[] = FINISH_CYCLE.map((id) =>
  finish(id, { relief: true, photo: FINISH_PHOTOS.has(id) }),
);
/** Shown before the cycle starts. */
const NEUTRAL = finish(FINISH_NEUTRAL);
/** Every texture the finishes use, loaded together up front. */
const TEXTURE_URLS = [
  ...new Set(FINISHES.flatMap((f) => [f.map, f.normalMap])),
].filter((url): url is string => url !== undefined);
/** How strongly the relief shows: faint on a plain colour, fuller under a photo. */
const RELIEF = { faint: 0.45, photo: 1.5 };
/**
 * The glow while the finish layer is shown. Softer than the other layers', so
 * dark and strong colours don't wash out toward beige.
 */
const GLOW = 0.08;

/**
 * Stand-ins for finishes without a photo or relief: a white photo (so the
 * colour shows as is) and a flat surface. Every finish then has both, so
 * swapping finishes never rebuilds the shader.
 */
const pixel = (rgba: number[]) => {
  const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  texture.needsUpdate = true;
  return texture;
};
const WHITE = pixel([255, 255, 255, 255]);
const FLAT = pixel([128, 128, 255, 255]);
const STAND_INS = new Set<THREE.Texture>([WHITE, FLAT]);

const NEUTRAL_LOOK: Look = {
  color: NEUTRAL.color,
  roughness: NEUTRAL.roughness,
  metalness: NEUTRAL.metalness,
  map: WHITE,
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
 * of FINISH_CYCLE, or the neutral finish for -1. Each change cuts straight
 * to the next finish.
 */
export function FinishSlab({
  index,
  ...props
}: LayerProps & { index: number }) {
  const loaded = useTexture(TEXTURE_URLS);
  const [face] = useState(() => ({
    length: (props.vertical ? props.d : props.w) * S,
    height: props.h * S,
  }));
  // Each finish's look. A slab's front face spans 0 to 1 in its texture
  // coordinates, so the textures repeat once per real-world tile across it.
  const looks = useMemo(() => {
    const tiled = (url: string | undefined, f: Finish, photo: boolean) => {
      if (!url) return undefined;
      const texture = loaded[TEXTURE_URLS.indexOf(url)].clone();
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      if (photo) texture.colorSpace = THREE.SRGBColorSpace;
      // Keeps the grain sharp on a wall seen at an angle.
      texture.anisotropy = 8;
      const tile = (f.repeatMeters ?? 0.6) / METRES_PER_UNIT;
      texture.repeat.set(face.length / tile, face.height / tile);
      return texture;
    };
    return FINISHES.map((f): Look => {
      const map = tiled(f.map, f, true);
      return {
        // A photo carries its own colour.
        color: map ? "#ffffff" : f.color,
        roughness: f.roughness,
        metalness: f.metalness,
        map: map ?? WHITE,
        normalMap: tiled(f.normalMap, f, false) ?? FLAT,
        normalScale: f.normalScale * (map ? RELIEF.photo : RELIEF.faint),
      };
    });
  }, [loaded, face]);
  useEffect(
    () => () =>
      looks.forEach(({ map, normalMap }) => {
        for (const texture of [map, normalMap]) {
          if (texture && !STAND_INS.has(texture)) texture.dispose();
        }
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
