import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { COLORS, FLOOR } from "../../story";
import {
  METRES_PER_UNIT,
  S,
  SETTLED,
  easeStep,
  useRedrawOnChange,
} from "./common";

/** Plan units in one millimetre. */
export const MM = 1 / (METRES_PER_UNIT * S * 1000);

export interface Look {
  color: string;
  roughness: number;
  metalness: number;
  /** Surface relief. A layer whose look changes should always give one, so swapping it is cheap. */
  normalMap?: THREE.Texture;
  normalScale?: number;
}

/** One merged mesh of a layer, with its look. */
export interface Part {
  geometry: THREE.BufferGeometry;
  look: Look;
}

/**
 * Makes a layer's parts. Sizes come in plan units: `length` along the wall,
 * `depth` across it. The parts are in scene units, centred on the layer and
 * standing on y = 0. Pass a function defined outside any component, so the
 * parts are built once.
 */
export type BuildParts = (
  size: { length: number; depth: number; height: number },
  vertical: boolean,
) => Part[];

export interface LayerProps {
  /** Plan position and size of the layer. */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** Height of the bottom above the floor. */
  z?: number;
  /** The wall runs along y when true, along x otherwise. */
  vertical: boolean;
  up: boolean;
  /** 0 = full colour, 1 = faded into the night. */
  dim: number;
  glow: boolean;
  instant: boolean;
}

const GLOW = "#d2bca4";
/** How brightly a layer glows while its caption is shown. */
const GLOW_STRENGTH = 0.28;
const NIGHT = new THREE.Color(COLORS.night);
const target = new THREE.Color();

/**
 * Eases one material toward its colour, faded `dim` of the way into the
 * night, and its glow toward `glow`. Returns whether it still has a way to go.
 */
function fade(
  material: THREE.MeshStandardMaterial | null,
  day: THREE.Color,
  dim: number,
  glow: number,
  k: number,
) {
  if (!material) return false;
  let moving = false;
  target.copy(day).lerp(NIGHT, dim);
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
  const gap = glow - material.emissiveIntensity;
  if (Math.abs(gap) <= SETTLED) material.emissiveIntensity = glow;
  else {
    material.emissiveIntensity += gap * k;
    moving = true;
  }
  return moving;
}

/** One part, fading and glowing with its layer. */
function FadingMesh({
  geometry,
  look,
  dim,
  glow,
  instant,
}: {
  geometry: THREE.BufferGeometry;
  look: Look;
  dim: number;
  /** How brightly it glows now: 0 when its layer isn't shown. */
  glow: number;
  instant: boolean;
}) {
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const latest = useRef({ dim, glow, instant });
  useEffect(() => {
    latest.current = { dim, glow, instant };
  });
  useRedrawOnChange();
  // A new colour eases in from the current one, so a changing look fades.
  // The material starts in the first colour and only `fade` changes it.
  const day = useMemo(() => new THREE.Color(look.color), [look.color]);
  const [startColor] = useState(look.color);

  useFrame((state, dt) => {
    const p = latest.current;
    const k = easeStep(dt, p.instant);
    if (fade(material.current, day, p.dim, p.glow, k)) state.invalidate();
  });

  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        ref={material}
        color={startColor}
        roughness={look.roughness}
        metalness={look.metalness}
        normalMap={look.normalMap ?? null}
        normalScale={[look.normalScale ?? 1, look.normalScale ?? 1]}
        emissive={GLOW}
        emissiveIntensity={0}
      />
    </mesh>
  );
}

/**
 * A wall layer drawn as a few merged meshes. Rises, fades and glows like the
 * plain slab layers drawn with Box. `look`, when given, replaces every part's
 * own look, for a layer whose look changes. `glowStrength` softens the glow,
 * for a layer whose own colours should read true while it's shown.
 */
export function MergedLayer({
  build,
  look,
  glowStrength = GLOW_STRENGTH,
  ...props
}: LayerProps & { build: BuildParts; look?: Look; glowStrength?: number }) {
  const { vertical } = props;
  const [start] = useState(() => ({
    size: {
      length: vertical ? props.d : props.w,
      depth: vertical ? props.w : props.d,
      height: props.h,
    },
    position: [
      (props.x + props.w / 2 - FLOOR.w / 2) * S,
      (props.z ?? 0) * S,
      (props.y + props.d / 2 - FLOOR.d / 2) * S,
    ] as [number, number, number],
    scaleY: props.up ? 1 : 0.001,
  }));
  const parts = useMemo(
    () => build(start.size, vertical),
    [build, start, vertical],
  );
  useEffect(
    () => () => parts.forEach((part) => part.geometry.dispose()),
    [parts],
  );

  const group = useRef<THREE.Group>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useRedrawOnChange();

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const p = latest.current;
    const k = easeStep(dt, p.instant);
    let moving = false;
    const ease = (current: number, goal: number) => {
      const gap = goal - current;
      if (Math.abs(gap) <= SETTLED) return goal;
      moving = true;
      return current + gap * k;
    };
    g.position.x = ease(g.position.x, (p.x + p.w / 2 - FLOOR.w / 2) * S);
    g.position.y = ease(g.position.y, (p.z ?? 0) * S);
    g.position.z = ease(g.position.z, (p.y + p.d / 2 - FLOOR.d / 2) * S);
    g.scale.y = ease(g.scale.y, p.up ? p.h / start.size.height : 0.001);
    g.visible = g.scale.y > 0.004;
    if (moving) state.invalidate();
  });

  return (
    <group ref={group} position={start.position} scale={[1, start.scaleY, 1]}>
      {parts.map((part, i) => (
        <FadingMesh
          key={i}
          geometry={part.geometry}
          look={look ?? part.look}
          dim={props.dim}
          glow={props.glow ? glowStrength : 0}
          instant={props.instant}
        />
      ))}
    </group>
  );
}

/** Merges pieces into one geometry and frees the pieces. */
export function merge(pieces: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(pieces) ?? new THREE.BufferGeometry();
  pieces.forEach((piece) => piece.dispose());
  return merged;
}
