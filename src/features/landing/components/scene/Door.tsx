import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { COLORS, CUT, DOOR_H, T, type Doorway } from "../../story";
import { Box } from "./Box";
import {
  EASE,
  S,
  SETTLED,
  easeStep,
  sceneX,
  sceneZ,
  useDimMaterial,
  useRedrawOnChange,
  type Shared,
} from "./common";

/** How far each door stands open. */
const AJAR = THREE.MathUtils.degToRad(35);
/** Leaf thickness and jamb width, in plan units. */
const LEAF = 3;
const JAMB = 2.5;
/** Door height as drawn: the real 2.1 m, or the model's cut if that's lower. */
const DRAWN_H = Math.min(DOOR_H, CUT);

/** Where a door's hinge is (scene units) and which way its leaf points (radians). */
function pose(door: Doorway) {
  const atStart = door.hinge === "start";
  // Direction from the hinge across the gap, and the side it swings to.
  const across = door.vertical
    ? { x: 0, y: atStart ? 1 : -1 }
    : { x: atStart ? 1 : -1, y: 0 };
  const side = door.vertical
    ? { x: door.swing, y: 0 }
    : { x: 0, y: door.swing };
  const open = {
    x: across.x * Math.cos(AJAR) + side.x * Math.sin(AJAR),
    y: across.y * Math.cos(AJAR) + side.y * Math.sin(AJAR),
  };
  const hinge = door.vertical
    ? { x: door.x + T / 2, y: atStart ? door.y : door.y + door.w }
    : { x: atStart ? door.x : door.x + door.w, y: door.y + T / 2 };
  return {
    x: sceneX(hinge.x),
    z: sceneZ(hinge.y),
    // Plan y is scene z; three.js turns +x towards -z for a positive angle.
    angle: -Math.atan2(open.y, open.x),
    width: door.w,
  };
}

/** The door leaf: light oak with a slim metal handle, easing with its wall. */
function Leaf({ door, common }: { door: Doorway; common: Shared }) {
  const group = useRef<THREE.Group>(null);
  const oak = useDimMaterial(COLORS.door, 0.6);
  const metal = useDimMaterial(COLORS.cap, 0.3, 0.6);
  useRedrawOnChange();
  const [start] = useState(() => {
    const p = pose(door);
    return {
      width: p.width,
      position: [p.x, 0, p.z] as [number, number, number],
      rotation: [0, p.angle, 0] as [number, number, number],
      scale: [1, door.up ? 1 : 0.001, 1] as [number, number, number],
    };
  });

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const k = easeStep(dt, common.instant);
    const p = pose(door);
    let moving = false;
    const ease = (current: number, goal: number, rate = k) => {
      const gap = goal - current;
      if (Math.abs(gap) <= SETTLED) return goal;
      moving = true;
      return current + gap * rate;
    };
    g.position.x = ease(g.position.x, p.x);
    g.position.z = ease(g.position.z, p.z);
    g.rotation.y = ease(g.rotation.y, p.angle);
    g.scale.x = ease(g.scale.x, p.width / start.width);
    // Sinks and hides like a Box (Box.tsx), so no sliver is left on the floor.
    g.scale.y = door.up
      ? ease(g.scale.y, 1)
      : ease(g.scale.y, 0.001, easeStep(dt, common.instant, EASE * 2));
    g.visible = door.up ? g.scale.y > 0.004 : g.scale.y * (DRAWN_H - 6) > 2;
    if (moving) state.invalidate();
  });

  const w = start.width * S;
  const tall = (DRAWN_H - 6) * S;
  const thick = LEAF * S;
  return (
    <group
      ref={group}
      position={start.position}
      rotation={start.rotation}
      scale={start.scale}
    >
      <RoundedBox
        args={[w * 0.96, tall, thick]}
        radius={0.004}
        smoothness={2}
        position={[w * 0.49, tall / 2 + 0.006, 0]}
        material={oak}
        castShadow
        receiveShadow
      />
      {[-1, 1].map((face) => (
        <mesh
          key={face}
          position={[w * 0.84, 0.45, face * (thick / 2 + 0.004)]}
          material={metal}
        >
          <boxGeometry args={[0.035, 0.006, 0.006]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * A doorway: slim oak jambs either side of the gap and a leaf standing ajar.
 * The walls are cut away below door height, so there's no lintel to draw.
 */
export function Door({ door, common }: { door: Doorway; common: Shared }) {
  const jamb = (atEnd: boolean) =>
    door.vertical
      ? { x: door.x, y: atEnd ? door.y + door.w - JAMB : door.y, w: T, d: JAMB }
      : {
          x: atEnd ? door.x + door.w - JAMB : door.x,
          y: door.y,
          w: JAMB,
          d: T,
        };
  const oak = {
    color: COLORS.door,
    roughness: 0.6,
    up: door.up,
    shadow: false,
  };
  return (
    <>
      <Box {...common} {...oak} {...jamb(false)} h={DRAWN_H} />
      <Box {...common} {...oak} {...jamb(true)} h={DRAWN_H} />
      <Leaf door={door} common={common} />
    </>
  );
}
