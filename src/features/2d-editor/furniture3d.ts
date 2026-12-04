import type { Furniture, FurnitureType } from "@/lib/schema";

/**
 * The furniture the 3D view can place: a size, a starting colour, and a model
 * built from boxes and balls. A model sits on the floor with its middle at the
 * origin; its back is at -z and its front at +z. Sizes are in metres.
 */

export interface FurnitureKind {
  name: string;
  /** Footprint across (x) and deep (z), metres. */
  w: number;
  d: number;
  color: string;
}

export const FURNITURE: Record<FurnitureType, FurnitureKind> = {
  sofa: { name: "Sofa", w: 2.2, d: 0.9, color: "#8a9a6a" },
  rug: { name: "Rug", w: 2.6, d: 1.5, color: "#d9cdb8" },
  "coffee-table": { name: "Coffee table", w: 1.2, d: 0.6, color: "#8a5a47" },
  plant: { name: "Plant", w: 0.4, d: 0.4, color: "#6f8a55" },
  "double-bed": { name: "Double bed", w: 1.6, d: 2.0, color: "#b9c2cf" },
  "kids-bed": { name: "Kid's bed", w: 1.0, d: 1.8, color: "#e2c7a4" },
  wardrobe: { name: "Wardrobe", w: 1.5, d: 0.6, color: "#b8aa98" },
  desk: { name: "Desk", w: 1.6, d: 0.7, color: "#b8a98d" },
  armchair: { name: "Armchair", w: 0.85, d: 0.85, color: "#a08a72" },
  "tv-console": { name: "TV console", w: 1.8, d: 0.45, color: "#5a4a3c" },
  sideboard: { name: "Sideboard", w: 1.6, d: 0.45, color: "#8a6a4f" },
  "floor-lamp": { name: "Floor lamp", w: 0.4, d: 0.4, color: "#efe6d6" },
  bookshelf: { name: "Bookshelf", w: 1.0, d: 0.35, color: "#a88f72" },
  // The table with a pair of chairs on each long side.
  "dining-table": { name: "Dining table", w: 1.6, d: 1.9, color: "#8a6a4f" },
  "bar-stools": { name: "Bar stools", w: 1.2, d: 0.45, color: "#4a4440" },
  "bedside-table": { name: "Bedside table", w: 0.5, d: 0.4, color: "#a88f72" },
  dresser: { name: "Dresser", w: 1.2, d: 0.5, color: "#b8aa98" },
  "single-bed": { name: "Single bed", w: 0.95, d: 1.95, color: "#c4ccd6" },
  "filing-cabinet": {
    name: "Filing cabinet",
    w: 0.45,
    d: 0.6,
    color: "#8f949a",
  },
  toilet: { name: "Toilet", w: 0.4, d: 0.7, color: "#f4f2ee" },
  vanity: { name: "Vanity sink", w: 0.8, d: 0.5, color: "#b8aa98" },
  shower: { name: "Shower", w: 0.9, d: 0.9, color: "#9a9a96" },
  bathtub: { name: "Bathtub", w: 1.7, d: 0.75, color: "#e8e4dc" },
  "kitchen-counter": {
    name: "Kitchen counter",
    w: 1.8,
    d: 0.6,
    color: "#d9d4cc",
  },
  stove: { name: "Stove", w: 0.6, d: 0.6, color: "#2f2f2d" },
  fridge: { name: "Fridge", w: 0.7, d: 0.7, color: "#c9ccd0" },
};

export const FURNITURE_TYPES = Object.keys(FURNITURE) as FurnitureType[];

/** Colours a piece can be changed to. */
export const FURNITURE_COLOURS = [
  "#8a9a6a",
  "#c9b79c",
  "#8a5a47",
  "#4f5b68",
  "#b8a98d",
  "#d9d4cc",
  "#2f2f2d",
  "#a65f4a",
];

export type Part =
  | {
      shape: "box";
      size: [number, number, number];
      at: [number, number, number];
      color: string;
    }
  | {
      shape: "ball";
      radius: number;
      at: [number, number, number];
      color: string;
    };

/** A hex colour made lighter (f > 1) or darker (f < 1). */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  return (
    "#" +
    [16, 8, 0]
      .map((s) =>
        Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

type Box = [number, number, number, number, number, number, string];

/** A box from its size and where its bottom middle sits. */
const b = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: string,
): Box => [w, h, d, x, y, z, color];

function boxes(list: Box[]): Part[] {
  return list.map(([w, h, d, x, y, z, color]) => ({
    shape: "box",
    size: [w, h, d],
    at: [x, y + h / 2, z],
    color,
  }));
}

/** What a piece is built from, in the colour it was given. */
export function furnitureParts(type: FurnitureType, c: string): Part[] {
  const { w, d } = FURNITURE[type];
  const hw = w / 2;
  const hd = d / 2;
  switch (type) {
    case "sofa": {
      const cush = (w - 0.4) / 2 - 0.01;
      return boxes([
        b(w, 0.2, d, 0, 0.05, 0, shade(c, 0.8)),
        b(w, 0.4, 0.24, 0, 0.25, -hd + 0.12, c),
        b(0.2, 0.25, d - 0.24, -hw + 0.1, 0.25, 0.12, shade(c, 0.95)),
        b(0.2, 0.25, d - 0.24, hw - 0.1, 0.25, 0.12, shade(c, 0.95)),
        b(cush, 0.13, d - 0.24, -cush / 2 - 0.005, 0.25, 0.12, shade(c, 1.08)),
        b(cush, 0.13, d - 0.24, cush / 2 + 0.005, 0.25, 0.12, shade(c, 1.08)),
      ]);
    }
    case "rug":
      return boxes([
        b(w, 0.02, d, 0, 0, 0, c),
        b(w - 0.24, 0.005, d - 0.24, 0, 0.02, 0, shade(c, 0.93)),
      ]);
    case "coffee-table": {
      const leg = (x: number, z: number) =>
        b(0.07, 0.24, 0.07, x, 0, z, shade(c, 0.6));
      return boxes([
        leg(-hw + 0.04, -hd + 0.04),
        leg(hw - 0.04, -hd + 0.04),
        leg(-hw + 0.04, hd - 0.04),
        leg(hw - 0.04, hd - 0.04),
        b(w, 0.06, d, 0, 0.24, 0, c),
      ]);
    }
    case "plant":
      return [
        ...boxes([b(0.3, 0.3, 0.3, 0, 0, 0, "#b5a38c")]),
        { shape: "ball", radius: 0.17, at: [0, 0.62, 0], color: c },
        {
          shape: "ball",
          radius: 0.11,
          at: [-0.08, 0.5, 0.05],
          color: shade(c, 0.85),
        },
        {
          shape: "ball",
          radius: 0.12,
          at: [0.09, 0.52, 0.04],
          color: shade(c, 1.12),
        },
      ];
    case "double-bed":
    case "single-bed":
    case "kids-bed": {
      const frame = type === "kids-bed" ? "#c9a77c" : "#8a6a4f";
      const pillow = (w - 0.38) / 2;
      return boxes([
        b(w, 0.15, d, 0, 0, 0, frame),
        b(w, 0.55, 0.1, 0, 0.15, -hd + 0.05, shade(frame, 0.9)),
        b(w - 0.1, 0.17, d - 0.15, 0, 0.15, 0.025, "#f1ece4"),
        b(pillow, 0.09, 0.3, -pillow / 2 - 0.02, 0.32, -hd + 0.35, "#faf7f2"),
        b(pillow, 0.09, 0.3, pillow / 2 + 0.02, 0.32, -hd + 0.35, "#faf7f2"),
        b(w - 0.1, 0.06, d - 0.75, 0, 0.32, 0.3, c),
      ]);
    }
    case "wardrobe":
      return boxes([
        b(w, 2.1, d, 0, 0, 0, c),
        b(0.012, 1.9, 0.01, 0, 0.1, hd + 0.005, shade(c, 0.7)),
        b(0.025, 0.4, 0.03, -0.05, 0.9, hd + 0.02, "#6b5a45"),
        b(0.025, 0.4, 0.03, 0.05, 0.9, hd + 0.02, "#6b5a45"),
      ]);
    case "desk":
      return boxes([
        b(0.4, 0.72, d, -hw + 0.2, 0, 0, shade(c, 0.9)),
        b(0.05, 0.72, d, hw - 0.025, 0, 0, shade(c, 0.7)),
        b(w, 0.05, d, 0, 0.72, 0, c),
        b(0.5, 0.3, 0.04, 0.1, 0.77, -0.15, "#2c2c2a"),
        b(0.14, 0.05, 0.14, 0.1, 0.77, -0.12, "#444444"),
        // The chair, pulled up to the front of the desk.
        b(0.42, 0.05, 0.42, 0.1, 0.45, hd + 0.3, "#4a4a46"),
        b(0.42, 0.3, 0.05, 0.1, 0.5, hd + 0.5, "#4a4a46"),
        b(0.05, 0.45, 0.05, 0.1, 0, hd + 0.3, "#333333"),
      ]);
    case "armchair":
      return boxes([
        b(w, 0.18, d, 0, 0.05, 0, shade(c, 0.8)),
        b(w, 0.45, 0.18, 0, 0.23, -hd + 0.09, c),
        b(0.16, 0.25, d - 0.18, -hw + 0.08, 0.23, 0.09, shade(c, 0.95)),
        b(0.16, 0.25, d - 0.18, hw - 0.08, 0.23, 0.09, shade(c, 0.95)),
        b(w - 0.32, 0.12, d - 0.2, 0, 0.23, 0.1, shade(c, 1.08)),
      ]);
    case "tv-console":
      return boxes([
        b(w, 0.45, d, 0, 0.05, 0, c),
        b(w - 0.04, 0.005, 0.01, 0, 0.27, hd, shade(c, 0.7)),
        // The TV on its stand.
        b(0.3, 0.04, 0.2, 0, 0.5, -0.05, "#2a2a28"),
        b(0.06, 0.12, 0.04, 0, 0.54, -0.05, "#2a2a28"),
        b(1.25, 0.72, 0.05, 0, 0.62, -0.05, "#1c1c1b"),
      ]);
    case "sideboard":
      return boxes([
        b(w, 0.75, d, 0, 0.08, 0, c),
        b(0.01, 0.65, 0.01, -w / 4, 0.13, hd, shade(c, 0.7)),
        b(0.01, 0.65, 0.01, 0, 0.13, hd, shade(c, 0.7)),
        b(0.01, 0.65, 0.01, w / 4, 0.13, hd, shade(c, 0.7)),
        b(0.05, 0.08, 0.05, -hw + 0.06, 0, 0, shade(c, 0.6)),
        b(0.05, 0.08, 0.05, hw - 0.06, 0, 0, shade(c, 0.6)),
      ]);
    case "floor-lamp":
      return [
        ...boxes([
          b(0.3, 0.03, 0.3, 0, 0, 0, "#3a3a38"),
          b(0.03, 1.35, 0.03, 0, 0.03, 0, "#3a3a38"),
          b(0.36, 0.3, 0.36, 0, 1.3, 0, c),
        ]),
      ];
    case "bookshelf": {
      const books = ["#7d5a44", "#4f5b68", "#a65f4a", "#c9b79c", "#6f8a55"];
      const rows = [0.1, 0.55, 1.0, 1.45];
      return boxes([
        b(w, 1.9, 0.03, 0, 0, -hd + 0.015, shade(c, 0.85)),
        b(0.03, 1.9, d, -hw + 0.015, 0, 0, c),
        b(0.03, 1.9, d, hw - 0.015, 0, 0, c),
        ...[0, ...rows.map((r) => r + 0.4), 1.87].map((y) =>
          b(w, 0.03, d, 0, y, 0, c),
        ),
        ...rows.flatMap((y, i) =>
          [0, 1, 2].map((n) =>
            b(
              0.22,
              0.3,
              d - 0.08,
              -hw + 0.18 + n * 0.3,
              y + 0.03,
              0,
              books[(i + n) % books.length],
            ),
          ),
        ),
      ]);
    }
    case "dining-table": {
      const top = 0.9;
      const leg = (x: number, z: number) =>
        b(0.06, 0.72, 0.06, x, 0, z, shade(c, 0.7));
      const chair = (x: number, z: number, back: number) => [
        b(0.42, 0.04, 0.42, x, 0.44, z, shade(c, 1.1)),
        b(0.42, 0.42, 0.04, x, 0.48, z + back * 0.19, shade(c, 1.1)),
        b(0.04, 0.44, 0.04, x - 0.18, 0, z - 0.18, shade(c, 0.7)),
        b(0.04, 0.44, 0.04, x + 0.18, 0, z - 0.18, shade(c, 0.7)),
        b(0.04, 0.44, 0.04, x - 0.18, 0, z + 0.18, shade(c, 0.7)),
        b(0.04, 0.44, 0.04, x + 0.18, 0, z + 0.18, shade(c, 0.7)),
      ];
      const ht = top / 2;
      return boxes([
        leg(-hw + 0.08, -ht + 0.08),
        leg(hw - 0.08, -ht + 0.08),
        leg(-hw + 0.08, ht - 0.08),
        leg(hw - 0.08, ht - 0.08),
        b(w, 0.04, top, 0, 0.72, 0, c),
        ...chair(-0.4, -hd + 0.25, -1),
        ...chair(0.4, -hd + 0.25, -1),
        ...chair(-0.4, hd - 0.25, 1),
        ...chair(0.4, hd - 0.25, 1),
      ]);
    }
    case "bar-stools": {
      const stool = (x: number) => [
        b(0.36, 0.05, 0.36, x, 0.7, 0, c),
        b(0.05, 0.7, 0.05, x, 0, 0, "#3a3a38"),
        b(0.3, 0.02, 0.3, x, 0, 0, "#3a3a38"),
      ];
      return boxes([...stool(-w / 4), ...stool(w / 4)]);
    }
    case "bedside-table":
      return [
        ...boxes([
          b(w, 0.5, d, 0, 0.05, 0, c),
          b(w - 0.06, 0.005, 0.01, 0, 0.3, hd, shade(c, 0.7)),
          b(0.12, 0.03, 0.12, 0.08, 0.55, -0.04, "#3a3a38"),
          b(0.02, 0.22, 0.02, 0.08, 0.58, -0.04, "#3a3a38"),
        ]),
        {
          shape: "ball",
          radius: 0.1,
          at: [0.08, 0.86, -0.04],
          color: "#f3ead8",
        },
      ];
    case "dresser":
      return boxes([
        b(w, 0.8, d, 0, 0.05, 0, c),
        ...[0.3, 0.55].map((y) =>
          b(w - 0.06, 0.005, 0.01, 0, y, hd, shade(c, 0.7)),
        ),
        b(0.01, 0.75, 0.01, 0, 0.08, hd, shade(c, 0.7)),
        b(0.5, 0.6, 0.03, 0, 0.85, -hd + 0.05, "#c9d2d6"),
      ]);
    case "filing-cabinet":
      return boxes([
        b(w, 1.0, d, 0, 0, 0, c),
        ...[0.33, 0.66].map((y) =>
          b(w - 0.04, 0.005, 0.01, 0, y, hd, shade(c, 0.7)),
        ),
        ...[0.17, 0.5, 0.83].map((y) =>
          b(0.12, 0.02, 0.03, 0, y, hd + 0.015, shade(c, 0.6)),
        ),
      ]);
    case "toilet": {
      const white = "#f6f4f0";
      return boxes([
        // Cistern against the wall, bowl in front, seat lid in the colour.
        b(w, 0.4, 0.18, 0, 0.42, -hd + 0.09, white),
        b(0.32, 0.4, 0.45, 0, 0, 0.05, white),
        b(0.36, 0.03, 0.46, 0, 0.4, 0.06, c),
        b(0.05, 0.02, 0.05, 0.12, 0.82, -hd + 0.09, "#c0c4c8"),
      ]);
    }
    case "vanity": {
      const white = "#f6f4f0";
      return boxes([
        b(w, 0.55, d, 0, 0.25, 0, c),
        b(w - 0.04, 0.005, 0.01, 0, 0.52, hd, shade(c, 0.7)),
        b(w, 0.05, d, 0, 0.8, 0, white),
        b(0.42, 0.12, 0.32, 0, 0.85, 0.03, white),
        b(0.03, 0.18, 0.03, 0, 0.85, -hd + 0.06, "#c0c4c8"),
        b(0.03, 0.03, 0.12, 0, 1.0, -hd + 0.1, "#c0c4c8"),
        // The mirror on the wall above.
        b(w - 0.1, 0.7, 0.02, 0, 1.15, -hd + 0.01, "#cfd9de"),
      ]);
    }
    case "shower": {
      const glass = "#d6e4ea";
      return boxes([
        b(w, 0.06, d, 0, 0, 0, "#f6f4f0"),
        // Glass on the open sides, a thin frame in the colour.
        b(w, 1.95, 0.01, 0, 0.06, hd - 0.005, glass),
        b(0.01, 1.95, d, -hw + 0.005, 0.06, 0, glass),
        b(w, 0.03, 0.03, 0, 2.0, hd - 0.015, c),
        b(0.03, 0.03, d, -hw + 0.015, 2.0, 0, c),
        b(0.03, 1.95, 0.03, -hw + 0.015, 0.06, hd - 0.015, c),
        // The head and its arm on the back wall.
        b(0.02, 0.02, 0.3, 0.15, 1.95, -hd + 0.15, "#c0c4c8"),
        b(0.18, 0.02, 0.18, 0.15, 1.92, -hd + 0.3, "#c0c4c8"),
      ]);
    }
    case "bathtub":
      return boxes([
        b(w, 0.55, d, 0, 0, 0, "#f6f4f0"),
        b(w - 0.12, 0.02, d - 0.12, 0, 0.54, 0, "#e3eef2"),
        b(w, 0.5, 0.02, 0, 0.02, hd + 0.01, c),
        b(0.03, 0.15, 0.03, -hw + 0.15, 0.55, -hd + 0.06, "#c0c4c8"),
      ]);
    case "kitchen-counter": {
      const top = "#e6e2da";
      return boxes([
        b(w, 0.85, d, 0, 0.05, 0, c),
        ...[-w / 4, 0, w / 4].map((x) =>
          b(0.01, 0.8, 0.01, x, 0.08, hd, shade(c, 0.7)),
        ),
        b(w + 0.02, 0.04, d + 0.02, 0, 0.9, 0, top),
        // The sink and tap.
        b(0.5, 0.02, 0.38, -w / 4, 0.93, 0.02, "#b8bcc0"),
        b(0.03, 0.25, 0.03, -w / 4, 0.94, -hd + 0.08, "#c0c4c8"),
        b(0.03, 0.03, 0.15, -w / 4, 1.16, -hd + 0.15, "#c0c4c8"),
        // Upper cabinets on the wall.
        b(w, 0.7, 0.35, 0, 1.45, -hd + 0.175, c),
        b(0.01, 0.65, 0.01, 0, 1.47, -hd + 0.355, shade(c, 0.7)),
      ]);
    }
    case "stove": {
      const ring = (x: number, z: number) =>
        b(0.16, 0.01, 0.16, x, 0.93, z, "#555552");
      return boxes([
        b(w, 0.9, d, 0, 0.03, 0, c),
        b(w - 0.06, 0.45, 0.01, 0, 0.25, hd, "#1c1c1b"),
        b(w - 0.1, 0.02, 0.02, 0, 0.75, hd + 0.01, "#b8bcc0"),
        b(w, 0.01, d, 0, 0.93, 0, "#1c1c1b"),
        ring(-0.14, -0.13),
        ring(0.14, -0.13),
        ring(-0.14, 0.13),
        ring(0.14, 0.13),
        // The hood above.
        b(w, 0.15, 0.45, 0, 1.6, -hd + 0.225, "#b8bcc0"),
        b(0.25, 0.6, 0.25, 0, 1.75, -hd + 0.125, "#b8bcc0"),
      ]);
    }
    case "fridge":
      return boxes([
        b(w, 1.8, d, 0, 0, 0, c),
        b(w - 0.02, 0.01, 0.01, 0, 1.2, hd, shade(c, 0.7)),
        b(0.03, 0.4, 0.04, -hw + 0.08, 1.3, hd + 0.02, shade(c, 0.6)),
        b(0.03, 0.4, 0.04, -hw + 0.08, 0.7, hd + 0.02, shade(c, 0.6)),
      ]);
  }
}

/** The corners of a piece's footprint on the floor, metres, after it's turned. */
export function footprint(f: Pick<Furniture, "type" | "turnDeg">) {
  const { w, d } = FURNITURE[f.type];
  const t = (-f.turnDeg * Math.PI) / 180;
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, z]) => ({
    x: x * Math.cos(t) + z * Math.sin(t),
    y: -x * Math.sin(t) + z * Math.cos(t),
  }));
}
