import { RoundedBox, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Finish } from "../../finishes";
import { COLORS, FLOOR } from "../../story";
import { METRES_PER_UNIT, S, easeStep } from "./common";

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
  /** Milliseconds to wait before rising or sinking. */
  delay?: number;
  /** 0 = full colour, 1 = faded into the night. */
  dim?: number;
  glow?: boolean;
  roughness?: number;
  metalness?: number;
  shadow?: boolean;
  /** An O.space finish: its colour, with its surface texture as faint relief. */
  finish?: Finish;
  /** A slim brushed-metal track along the top, as on an O.space wall. */
  cap?: boolean;
  /** The matching track along the floor, where the wall is pressed in place. */
  base?: boolean;
  instant: boolean;
}

/**
 * A finish's surface relief over its catalogue colour. The bevelled block's
 * texture coordinates are in scene units, so one repeat per tile keeps the
 * relief at its real size.
 */
function FinishMaterial({
  finish,
  color,
  materialRef,
}: {
  finish: Finish & { normalMap: string };
  color: string;
  materialRef: React.RefObject<THREE.MeshStandardMaterial | null>;
}) {
  const normal = useTexture(finish.normalMap);
  const own = useMemo(() => {
    const t = normal.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const tile = (finish.repeatMeters ?? 0.6) / METRES_PER_UNIT;
    t.repeat.set(1 / tile, 1 / tile);
    return t;
  }, [normal, finish.repeatMeters]);
  useEffect(() => () => own.dispose(), [own]);
  // A model reads best matte, with the texture as a whisper of relief.
  const relief = finish.normalScale * 0.45;
  return (
    <meshStandardMaterial
      ref={materialRef}
      color={color}
      normalMap={own}
      normalScale={[relief, relief]}
      roughness={Math.max(0.8, finish.roughness)}
      metalness={0}
      emissive="#d2bca4"
      emissiveIntensity={0}
    />
  );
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
  // Brushed metal, shared by the ceiling and floor tracks.
  const track = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: COLORS.cap,
        roughness: 0.32,
        metalness: 0.55,
      }),
    [],
  );
  useEffect(() => () => track.dispose(), [track]);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const motion = useRef({ up: start.up, changedAt: 0 });
  const tones = useMemo(
    () => ({
      day: new THREE.Color(color),
      cap: new THREE.Color(COLORS.cap),
      night: new THREE.Color(COLORS.night),
      target: new THREE.Color(),
    }),
    [color],
  );

  useFrame((state, dt) => {
    const g = group.current;
    const m = material.current;
    if (!g || !m) return;
    const p = latest.current;
    const up = p.up ?? true;
    const now = state.clock.elapsedTime;
    if (up !== motion.current.up) {
      motion.current = { up, changedAt: now };
    }
    const k = easeStep(dt, p.instant);
    const waiting = now - motion.current.changedAt < (p.delay ?? 0) / 1000;

    g.position.x += ((p.x + p.w / 2 - FLOOR.w / 2) * S - g.position.x) * k;
    g.position.y += ((p.z ?? 0) * S - g.position.y) * k;
    g.position.z += ((p.y + p.d / 2 - FLOOR.d / 2) * S - g.position.z) * k;
    g.scale.x += (p.w / start.w - g.scale.x) * k;
    g.scale.z += (p.d / start.d - g.scale.z) * k;
    if (!waiting) {
      const rise = up ? p.h / start.h : 0.001;
      g.scale.y += (rise - g.scale.y) * k;
    }
    g.visible = g.scale.y > 0.004;

    tones.target.copy(tones.day).lerp(tones.night, p.dim ?? 0);
    m.color.lerp(tones.target, k);
    m.emissiveIntensity += ((p.glow ? 0.28 : 0) - m.emissiveIntensity) * k;
    if (p.cap || p.base) {
      tones.target.copy(tones.cap).lerp(tones.night, p.dim ?? 0);
      track.color.lerp(tones.target, k);
    }
  });

  const radius = Math.min(
    0.012,
    (Math.min(start.w, start.h, start.d) * S) / 2.2,
  );
  const textured = finish?.normalMap
    ? (finish as Finish & { normalMap: string })
    : null;
  return (
    <group ref={group} position={start.position} scale={start.scale}>
      <RoundedBox
        args={[start.w * S, start.h * S, start.d * S]}
        radius={radius}
        smoothness={3}
        position={[0, (start.h * S) / 2, 0]}
        castShadow={shadow}
        receiveShadow
      >
        {textured ? (
          <FinishMaterial
            finish={textured}
            color={color}
            materialRef={material}
          />
        ) : (
          <meshStandardMaterial
            ref={material}
            color={color}
            roughness={roughness}
            metalness={props.metalness ?? 0}
            emissive="#d2bca4"
            emissiveIntensity={0}
          />
        )}
      </RoundedBox>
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
