import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { COLORS, FLOOR, T } from "../../story";
import {
  METRES_PER_UNIT,
  S,
  SUN,
  easeStep,
  seeded,
  type Shared,
} from "./common";

/** Height of the paper the model stands on: just under the base slab. */
const PAPER_Y = -0.148;

/**
 * The surface the model stands on. It's invisible except for the shadows that
 * fall on it, so the page itself is the paper: no disc, no horizon.
 */
export function Ground({ dim, instant }: Shared) {
  const material = useRef<THREE.ShadowMaterial>(null);
  useFrame((_, dt) => {
    if (!material.current) return;
    // Shadows fade out with the daylight while a wall is opened.
    const target = 0.2 * (1 - dim);
    material.current.opacity +=
      (target - material.current.opacity) * easeStep(dt, instant);
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, PAPER_Y, 0]} receiveShadow>
      <planeGeometry args={[20, 20]} />
      <shadowMaterial
        ref={material}
        color={COLORS.shadow}
        opacity={0.2}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

/**
 * Hairline drafting marks on the paper: an outline around the flat, dimension
 * lines with its real size, and a north arrow. Shown only from above.
 */
export function DraftingMarks({
  show,
  instant,
}: {
  show: boolean;
  instant: boolean;
}) {
  const material = useRef<THREE.LineBasicMaterial>(null);
  const halfW = (FLOOR.w / 2) * S;
  const halfD = (FLOOR.d / 2) * S;
  const edge = T * S;
  const geometry = useMemo(() => {
    const y = PAPER_Y + 0.001;
    const ox = halfW + edge + 0.22;
    const oz = halfD + edge + 0.22;
    const dimZ = oz + 0.3;
    const dimX = ox + 0.3;
    const tick = 0.05;
    const segments: [number, number, number, number][] = [
      // Offset outline
      [-ox, -oz, ox, -oz],
      [ox, -oz, ox, oz],
      [ox, oz, -ox, oz],
      [-ox, oz, -ox, -oz],
      // South dimension: line, extension lines and slanted ticks
      [-halfW, dimZ, halfW, dimZ],
      [-halfW, oz - 0.1, -halfW, dimZ + 0.08],
      [halfW, oz - 0.1, halfW, dimZ + 0.08],
      [-halfW - tick, dimZ + tick, -halfW + tick, dimZ - tick],
      [halfW - tick, dimZ + tick, halfW + tick, dimZ - tick],
      // East dimension
      [dimX, -halfD, dimX, halfD],
      [ox - 0.1, -halfD, dimX + 0.08, -halfD],
      [ox - 0.1, halfD, dimX + 0.08, halfD],
      [dimX - tick, -halfD + tick, dimX + tick, -halfD - tick],
      [dimX - tick, halfD + tick, dimX + tick, halfD - tick],
      // North arrow, off the north-west corner
      [-ox - 0.3, -oz - 0.05, -ox - 0.3, -oz - 0.45],
      [-ox - 0.36, -oz - 0.37, -ox - 0.3, -oz - 0.45],
      [-ox - 0.24, -oz - 0.37, -ox - 0.3, -oz - 0.45],
    ];
    const points = segments.flatMap(([x1, z1, x2, z2]) => [
      new THREE.Vector3(x1, y, z1),
      new THREE.Vector3(x2, y, z2),
    ]);
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [halfW, halfD, edge]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame((_, dt) => {
    if (!material.current) return;
    material.current.opacity +=
      ((show ? 0.38 : 0) - material.current.opacity) *
      easeStep(dt, instant, 1.2);
  });

  const metres = (units: number) => `${(units * METRES_PER_UNIT).toFixed(1)} m`;
  const label =
    "pointer-events-none whitespace-nowrap text-[10px] tracking-[0.16em] text-muted-foreground transition-opacity duration-[1200ms]";
  const opacity = show ? 0.75 : 0;
  const ox = halfW + edge + 0.22;
  const oz = halfD + edge + 0.22;
  return (
    <>
      <lineSegments geometry={geometry}>
        <lineBasicMaterial
          ref={material}
          color="#482c25"
          transparent
          opacity={0}
          depthWrite={false}
        />
      </lineSegments>
      <Html center position={[0, PAPER_Y, oz + 0.42]} zIndexRange={[1, 0]}>
        <span className={label} style={{ opacity }}>
          {metres(halfW * 2)}
        </span>
      </Html>
      <Html center position={[ox + 0.45, PAPER_Y, 0]} zIndexRange={[1, 0]}>
        <span className={label} style={{ opacity }}>
          {metres(halfD * 2)}
        </span>
      </Html>
      <Html
        center
        position={[-ox - 0.3, PAPER_Y, -oz - 0.6]}
        zIndexRange={[1, 0]}
      >
        <span className={label} style={{ opacity }}>
          N
        </span>
      </Html>
    </>
  );
}

/** Points the dappled light should fall across: floor, and paper beyond the flat. */
const DAPPLE_AT = [
  new THREE.Vector3(1.5, 0, 1.2),
  new THREE.Vector3(-1.5, 0, 1.0),
  new THREE.Vector3(3.9, PAPER_Y, 2.4),
  new THREE.Vector3(-4.0, PAPER_Y, 1.8),
];

/**
 * Sprigs of leaves between the sun and the flat. They are never drawn, only
 * their shadows are, so it looks like afternoon light through a tree outside.
 */
export function LeafShadows({ sway }: { sway: boolean }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const geometry = useMemo(() => new THREE.SphereGeometry(1, 10, 8), []);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const sprigs = useMemo(() => {
    const towardSun = SUN.clone().normalize();
    return DAPPLE_AT.map((spot, i) => {
      const r = seeded(100 + i);
      return {
        centre: spot.clone().addScaledVector(towardSun, 3.2),
        leaves: Array.from({ length: 10 }, () => ({
          position: [
            (r() - 0.5) * 1.1,
            (r() - 0.5) * 0.3,
            (r() - 0.5) * 1.1,
          ] as [number, number, number],
          rotation: [r() * Math.PI, r() * Math.PI, 0] as [
            number,
            number,
            number,
          ],
          scale: [0.17 + r() * 0.07, 0.03, 0.1] as [number, number, number],
        })),
      };
    });
  }, []);

  useFrame(({ clock }) => {
    if (!sway) return;
    const t = clock.elapsedTime;
    groups.current.forEach((g, i) => {
      if (!g) return;
      g.rotation.z = Math.sin(t * 0.5 + i * 1.7) * 0.06;
      g.rotation.x = Math.sin(t * 0.37 + i) * 0.04;
    });
  });

  return (
    <>
      {sprigs.map((sprig, i) => (
        <group
          key={i}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={sprig.centre}
        >
          {sprig.leaves.map((leaf, j) => (
            <mesh
              key={j}
              geometry={geometry}
              material={material}
              position={leaf.position}
              rotation={leaf.rotation}
              scale={leaf.scale}
              castShadow
            />
          ))}
        </group>
      ))}
    </>
  );
}
