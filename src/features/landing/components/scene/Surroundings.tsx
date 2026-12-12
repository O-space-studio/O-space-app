import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { COLORS, FLOOR, T } from "../../story";
import {
  METRES_PER_UNIT,
  S,
  SUN,
  useFade,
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
  // Shadows fade out with the daylight while a wall is opened.
  const material = useFade<THREE.ShadowMaterial>(0.2 * (1 - dim), instant);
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
  const material = useFade<THREE.LineBasicMaterial>(
    show ? 0.38 : 0,
    instant,
    1.2,
  );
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

  const metres = (units: number) => `${(units * METRES_PER_UNIT).toFixed(1)} m`;
  const ox = halfW + edge + 0.22;
  const oz = halfD + edge + 0.22;
  const labels = { show, instant };
  return (
    <>
      <lineSegments geometry={geometry}>
        <lineBasicMaterial
          ref={material}
          color={INK}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </lineSegments>
      <PaperLabel {...labels} text={metres(halfW * 2)} x={0} z={oz + 0.42} />
      {/* Turned to run along the east dimension line, as on a drawing */}
      <PaperLabel
        {...labels}
        text={metres(halfD * 2)}
        x={ox + 0.42}
        z={0}
        turn={Math.PI / 2}
      />
      <PaperLabel {...labels} text="N" x={-ox - 0.3} z={-oz - 0.6} />
    </>
  );
}

/** The brown of the drafting marks and labels. */
const INK = "#482c25";
/** Height of a label's letters on the paper, in scene units. */
const LABEL_HEIGHT = 0.17;

/**
 * Draw a label into its canvas in the page's body font, sized to fit, and
 * flag the texture for upload. Returns the label's width over its height.
 */
function drawLabel(
  canvas: HTMLCanvasElement,
  texture: THREE.Texture,
  text: string,
) {
  const context = canvas.getContext("2d");
  if (!context) return 1;
  const px = 64;
  const font = `500 ${px}px ${getComputedStyle(document.body).fontFamily}`;
  const style = () => {
    context.font = font;
    context.letterSpacing = "0.16em";
    context.fillStyle = INK;
    context.textAlign = "center";
    context.textBaseline = "middle";
  };
  style();
  const width = Math.ceil(context.measureText(text).width + px);
  const height = Math.ceil(px * 1.5);
  // Resizing clears the canvas and its settings, so set them again after.
  canvas.width = width;
  canvas.height = height;
  style();
  context.fillText(text, width / 2, height / 2);
  texture.needsUpdate = true;
  return width / height;
}

/**
 * Text printed flat on the paper, like a dimension on a drawing. Drawn into a
 * canvas texture in the page's body font, so it belongs to the scene itself
 * (no separate DOM layer). `turn` rotates it on the paper.
 */
function PaperLabel({
  text,
  x,
  z,
  turn = 0,
  show,
  instant,
}: {
  text: string;
  x: number;
  z: number;
  turn?: number;
  show: boolean;
  instant: boolean;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  const material = useFade<THREE.MeshBasicMaterial>(
    show ? 0.75 : 0,
    instant,
    1.2,
  );
  const label = useMemo(() => {
    const canvas = document.createElement("canvas");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return { canvas, texture };
  }, []);

  useEffect(() => {
    const draw = () => {
      const aspect = drawLabel(label.canvas, label.texture, text);
      mesh.current?.scale.set(LABEL_HEIGHT * aspect, LABEL_HEIGHT, 1);
      invalidate();
    };
    draw();
    // Redraw once the web font has loaded, in case the first pass used a fallback.
    document.fonts.ready.then(draw);
  }, [label, text, invalidate]);
  useEffect(() => () => label.texture.dispose(), [label]);

  return (
    <mesh
      ref={mesh}
      position={[x, PAPER_Y + 0.002, z]}
      rotation={[-Math.PI / 2, 0, turn]}
    >
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        ref={material}
        map={label.texture}
        transparent
        opacity={0}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

/**
 * Points on the floor the dappled light should fall across: the open floor by
 * the dining table. Not the paper, where leaf shadows with no tree look like
 * stains, nor the pale rug and sofa, where they look like marks.
 */
const DAPPLE_AT = [new THREE.Vector3(-1.5, 0, 1.0)];

/**
 * Sprigs of leaves between the sun and the flat. They are never drawn, only
 * their shadows are, so it looks like afternoon light through a tree outside.
 */
export function LeafShadows() {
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

  return (
    <>
      {sprigs.map((sprig, i) => (
        <group key={i} position={sprig.centre}>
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
