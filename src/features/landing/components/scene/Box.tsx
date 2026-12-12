import { RoundedBox, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Finish } from "../../finishes";
import { COLORS, FLOOR } from "../../story";
import {
  EASE,
  METRES_PER_UNIT,
  S,
  SETTLED,
  easeStep,
  sharedMaterial,
  trackMaterial,
  useRedrawOnChange,
} from "./common";

export interface BoxProps {
  /** Plan position and size. */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** Height of the bottom above the floor. */
  z?: number;
  color: string;
  up?: boolean;
  /** Milliseconds to wait before rising. Sinking starts at once, to clear the way. */
  delay?: number;
  /**
   * 0 = full colour, 1 = faded into the night. Blocks with shared materials
   * fade with the whole scene; only blocks given `glow` use this per block.
   */
  dim?: number;
  /** Set (true or false) for a block that glows on its own: it gets its own material. */
  glow?: boolean;
  roughness?: number;
  metalness?: number;
  /** Casts a shadow. Off for small parts (legs, slats) to keep the shadow pass light. */
  shadow?: boolean;
  /** An O.space finish: its colour, with its surface texture as faint relief. */
  finish?: Finish;
  /** A slim brushed-metal track along the top, as on an O.space wall. */
  cap?: boolean;
  /** The matching track along the floor, where the wall is pressed in place. */
  base?: boolean;
  instant: boolean;
  /** Follow position and footprint exactly, for parts moved by a clock of their own. */
  snap?: boolean;
}

/**
 * The shared material for a finish: its catalogue colour with its surface
 * texture as a whisper of relief. The bevelled blocks' texture coordinates are
 * in scene units, so one repeat per tile keeps the relief at its real size.
 */
function useFinishMaterial(finish: Finish & { normalMap: string }) {
  const normal = useTexture(finish.normalMap);
  return useMemo(
    () =>
      trackMaterial(`finish|${finish.id}`, () => {
        const relief = normal.clone();
        relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
        const tile = (finish.repeatMeters ?? 0.6) / METRES_PER_UNIT;
        relief.repeat.set(1 / tile, 1 / tile);
        const strength = finish.normalScale * 0.45;
        return new THREE.MeshStandardMaterial({
          color: finish.color,
          normalMap: relief,
          normalScale: new THREE.Vector2(strength, strength),
          roughness: Math.max(0.8, finish.roughness),
          metalness: 0,
        });
      }),
    [normal, finish],
  );
}

function FinishedBlock(
  props: Omit<React.ComponentProps<typeof RoundedBox>, "material"> & {
    finish: Finish & { normalMap: string };
  },
) {
  const { finish, ...rest } = props;
  const material = useFinishMaterial(finish);
  return <RoundedBox {...rest} material={material} />;
}

/**
 * A softly bevelled block that eases to wherever its props say. Its geometry
 * is made at its first size; later sizes are reached by scaling, so walls can
 * change length smoothly.
 */
export function Box(props: BoxProps) {
  const { shadow = true, finish, cap, base } = props;
  const color = finish?.color ?? props.color;
  const roughness = props.roughness ?? 0.9;
  const metalness = props.metalness ?? 0;
  const ownLook = props.glow !== undefined;
  const [start] = useState(() => {
    const up = props.up ?? true;
    return {
      w: props.w,
      h: props.h,
      d: props.d,
      position: [
        (props.x + props.w / 2 - FLOOR.w / 2) * S,
        (props.z ?? 0) * S,
        (props.y + props.d / 2 - FLOOR.d / 2) * S,
      ] as [number, number, number],
      scale: [1, up ? 1 : 0.001, 1] as [number, number, number],
      up,
    };
  });
  const group = useRef<THREE.Group>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useRedrawOnChange();
  const motion = useRef({ up: start.up, changedAt: 0 });
  const plain = useMemo(
    () => sharedMaterial(color, roughness, metalness),
    [color, roughness, metalness],
  );
  const track = useMemo(() => sharedMaterial(COLORS.cap, 0.32, 0.55), []);
  const tones = useMemo(
    () => ({
      day: new THREE.Color(color),
      night: new THREE.Color(COLORS.night),
      target: new THREE.Color(),
    }),
    [color],
  );

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const p = latest.current;
    const up = p.up ?? true;
    const now = state.clock.elapsedTime;
    if (up !== motion.current.up) {
      motion.current = { up, changedAt: now };
    }
    const k = easeStep(dt, p.instant);
    const waiting =
      up && now - motion.current.changedAt < (p.delay ?? 0) / 1000;

    let moving = waiting;
    const ease = (current: number, goal: number, rate = k) => {
      const gap = goal - current;
      if (Math.abs(gap) <= SETTLED) return goal;
      moving = true;
      return current + gap * rate;
    };
    const place = p.snap ? (_: number, goal: number) => goal : ease;
    g.position.x = place(g.position.x, (p.x + p.w / 2 - FLOOR.w / 2) * S);
    g.position.y = place(g.position.y, (p.z ?? 0) * S);
    g.position.z = place(g.position.z, (p.y + p.d / 2 - FLOOR.d / 2) * S);
    g.scale.x = place(g.scale.x, p.w / start.w);
    g.scale.z = place(g.scale.z, p.d / start.d);
    // Sinks twice as fast, so it's gone before anything moves into its place.
    if (up && !waiting) g.scale.y = ease(g.scale.y, p.h / start.h);
    if (!up)
      g.scale.y = ease(g.scale.y, 0.001, easeStep(dt, p.instant, EASE * 2));
    // Sinking, gone once lower than the floor track: a flatter sliver z-fights with the floor.
    g.visible = up ? g.scale.y > 0.004 : g.scale.y * start.h > 2;

    // Blocks with their own look fade and glow on their own.
    const m = material.current;
    if (m) {
      tones.target.copy(tones.day).lerp(tones.night, p.dim ?? 0);
      const c = m.color;
      if (
        Math.abs(c.r - tones.target.r) +
          Math.abs(c.g - tones.target.g) +
          Math.abs(c.b - tones.target.b) >
        SETTLED * 3
      ) {
        c.lerp(tones.target, k);
        moving = true;
      }
      m.emissiveIntensity = ease(m.emissiveIntensity, p.glow ? 0.28 : 0);
    }
    if (moving) state.invalidate();
  });

  const radius = Math.min(
    0.012,
    (Math.min(start.w, start.h, start.d) * S) / 2.2,
  );
  const textured = finish?.normalMap
    ? (finish as Finish & { normalMap: string })
    : null;
  const block = {
    args: [start.w * S, start.h * S, start.d * S] as [number, number, number],
    radius,
    smoothness: 2,
    position: [0, (start.h * S) / 2, 0] as [number, number, number],
    castShadow: shadow,
    receiveShadow: true,
  };
  return (
    <group ref={group} position={start.position} scale={start.scale}>
      {textured ? (
        <FinishedBlock {...block} finish={textured} />
      ) : ownLook ? (
        <RoundedBox {...block}>
          <meshStandardMaterial
            ref={material}
            color={color}
            roughness={roughness}
            metalness={metalness}
            emissive="#d2bca4"
            emissiveIntensity={0}
          />
        </RoundedBox>
      ) : (
        <RoundedBox {...block} material={plain} />
      )}
      {cap && (
        <RoundedBox
          args={[start.w * S + 0.006, 0.02, start.d * S + 0.006]}
          radius={0.006}
          smoothness={2}
          position={[0, start.h * S + 0.01, 0]}
          material={track}
          castShadow={shadow}
          receiveShadow
        />
      )}
      {base && (
        <RoundedBox
          args={[start.w * S + 0.008, 0.016, start.d * S + 0.008]}
          radius={0.005}
          smoothness={2}
          position={[0, 0.008, 0]}
          material={track}
          receiveShadow
        />
      )}
    </group>
  );
}
