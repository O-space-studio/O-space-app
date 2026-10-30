import { useMemo } from "react";
import * as THREE from "three";
import { COLORS, DECOR, SILL } from "../../story";
import {
  S,
  sceneX,
  sceneZ,
  seeded,
  useDimMaterial,
  type Shared,
} from "./common";

/* Plants in the same quiet model style as the rest: soft forms, no textures. */

/** One shared unit sphere, squashed into leaves of every size. */
const LEAF = new THREE.SphereGeometry(1, 14, 10);

interface Leaf {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  light: boolean;
}

function Leaves({
  leaves,
  dark,
  light,
}: {
  leaves: Leaf[];
  dark: THREE.Material;
  light: THREE.Material;
}) {
  return (
    <>
      {leaves.map((leaf, i) => (
        <mesh
          key={i}
          geometry={LEAF}
          material={leaf.light ? light : dark}
          position={leaf.position}
          rotation={leaf.rotation}
          scale={leaf.scale}
          castShadow
          receiveShadow
        />
      ))}
    </>
  );
}

function Pot({
  material,
  top,
  bottom,
  height,
  soil,
}: {
  material: THREE.Material;
  top: number;
  bottom: number;
  height: number;
  soil: THREE.Material;
}) {
  return (
    <>
      <mesh
        position={[0, height / 2, 0]}
        material={material}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[top, bottom, height, 40]} />
      </mesh>
      <mesh position={[0, height - 0.004, 0]} material={soil}>
        <cylinderGeometry args={[top * 0.9, top * 0.9, 0.006, 40]} />
      </mesh>
    </>
  );
}

/** A fiddle-leaf fig in a terracotta pot: broad leaves spiralling up a slim trunk. */
export function FiddleFig({ common }: { common: Shared }) {
  const pot = useDimMaterial(COLORS.pot, common, 0.85);
  const soil = useDimMaterial("#5b4a3c", common, 1);
  const bark = useDimMaterial(COLORS.bark, common, 0.9);
  const dark = useDimMaterial(COLORS.leaf, common, 0.65);
  const light = useDimMaterial(COLORS.leafLight, common, 0.65);
  const leaves = useMemo<Leaf[]>(() => {
    const r = seeded(7);
    return Array.from({ length: 14 }, (_, i) => {
      const angle = i * 2.39996 + r() * 0.3;
      const length = 0.055 + r() * 0.018;
      const out = 0.012 + length * 0.85;
      const height = 0.3 + i * 0.033 + r() * 0.02;
      return {
        position: [Math.cos(angle) * out, height, Math.sin(angle) * out],
        rotation: [0, -angle, 0.35 + r() * 0.45],
        scale: [length, 0.007, 0.034 + r() * 0.01],
        light: r() > 0.55,
      };
    });
  }, []);
  return (
    <group position={[sceneX(DECOR.fig.x), 0, sceneZ(DECOR.fig.y)]}>
      <Pot material={pot} soil={soil} top={0.07} bottom={0.055} height={0.13} />
      <mesh position={[0, 0.45, 0]} material={bark} castShadow>
        <cylinderGeometry args={[0.005, 0.008, 0.64, 10]} />
      </mesh>
      <Leaves leaves={leaves} dark={dark} light={light} />
    </group>
  );
}

/** A small olive tree in a stone pot: a soft cloud of narrow silvery leaves. */
export function OliveTree({ common }: { common: Shared }) {
  const pot = useDimMaterial(COLORS.stonePot, common, 0.95);
  const soil = useDimMaterial("#5b4a3c", common, 1);
  const bark = useDimMaterial(COLORS.bark, common, 0.9);
  const dark = useDimMaterial(COLORS.olive, common, 0.7);
  const light = useDimMaterial(COLORS.leafLight, common, 0.7);
  const leaves = useMemo<Leaf[]>(() => {
    const r = seeded(21);
    return Array.from({ length: 70 }, () => {
      // Points spread through a slightly flattened sphere above the trunk.
      const angle = r() * Math.PI * 2;
      const lift = r() * 2 - 1;
      const reach = Math.cbrt(r());
      const flat = Math.sqrt(1 - lift * lift) * reach;
      return {
        position: [
          Math.cos(angle) * flat * 0.15,
          0.63 + lift * reach * 0.1,
          Math.sin(angle) * flat * 0.15,
        ],
        rotation: [r() * Math.PI, r() * Math.PI, r() * Math.PI],
        scale: [0.026, 0.005, 0.009],
        light: r() > 0.6,
      };
    });
  }, []);
  return (
    <group position={[sceneX(DECOR.olive.x), 0, sceneZ(DECOR.olive.y)]}>
      <Pot material={pot} soil={soil} top={0.08} bottom={0.068} height={0.12} />
      <mesh
        position={[0.008, 0.32, 0]}
        rotation-z={-0.08}
        material={bark}
        castShadow
      >
        <cylinderGeometry args={[0.006, 0.01, 0.42, 10]} />
      </mesh>
      <mesh
        position={[-0.01, 0.52, 0.005]}
        rotation-z={0.35}
        material={bark}
        castShadow
      >
        <cylinderGeometry args={[0.003, 0.005, 0.14, 8]} />
      </mesh>
      <Leaves leaves={leaves} dark={dark} light={light} />
    </group>
  );
}

/** A little potted plant on the living-room window sill. */
export function SillPlant({ common }: { common: Shared }) {
  const pot = useDimMaterial(COLORS.stonePot, common, 0.95);
  const soil = useDimMaterial("#5b4a3c", common, 1);
  const dark = useDimMaterial(COLORS.leaf, common, 0.65);
  const light = useDimMaterial(COLORS.leafLight, common, 0.65);
  const leaves = useMemo<Leaf[]>(() => {
    const r = seeded(3);
    return Array.from({ length: 9 }, (_, i) => {
      const angle = i * 2.39996;
      return {
        position: [
          Math.cos(angle) * 0.014,
          0.062 + r() * 0.02,
          Math.sin(angle) * 0.014,
        ],
        rotation: [0, -angle, 0.9 + r() * 0.4],
        scale: [0.024, 0.004, 0.011],
        light: r() > 0.5,
      };
    });
  }, []);
  return (
    <group
      position={[
        sceneX(DECOR.sillPlant.x),
        SILL * S,
        sceneZ(DECOR.sillPlant.y),
      ]}
    >
      <Pot
        material={pot}
        soil={soil}
        top={0.03}
        bottom={0.024}
        height={0.045}
      />
      <Leaves leaves={leaves} dark={dark} light={light} />
    </group>
  );
}
