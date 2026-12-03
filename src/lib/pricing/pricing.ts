import type { Surface } from "@/lib/schema";

/**
 * Prices the parts a design needs. Pure: it takes plain counts and a price
 * list and returns a quote, so the same code serves the price page, the
 * confirm page and the checkout summary.
 *
 * Money is whole cents internally, so totals never drift by a fraction of a
 * cent. A part with no price is listed as "quote needed" and left out of the
 * total, never counted as free.
 */

/** Cladding for a finish on an existing wall costs a third of the ö.Wall it stands in for. */
export const CLADDING_SHARE = 3;

/** A core panel is 2400 mm high; taller walls add a middle core on top. */
export const CORE_HEIGHT_M = 2.4;
/** Middle core heights in mm, smallest first. */
export const MIDDLE_CORE_MM = [300, 600] as const;

/** What the design needs, counted. Panel widths are in mm. */
export interface PriceInput {
  /** Core panel width in mm -> how many. */
  panels: Record<number, number>;
  /**
   * Cladding for finishes on the plan's own walls, as the core panels an
   * ö.Wall the same length would use (width in mm -> how many).
   */
  cladding?: Record<number, number>;
  /** Starter panels: each one piece that stretches to 50–100 mm. */
  starters: number;
  /** Floor to ceiling, metres. Walls go full height. */
  heightM: number;
  doors: number;
  /** Glazed panels. Always quoted separately. */
  glass: number;
  /** 90° corners between two walls. */
  adaptors: number;
  /** Where three walls meet. */
  tJoints: number;
  /** Where four walls meet. */
  crosses: number;
  /** End caps: a joint on the end of one wall. */
  caps: number;
  /** Finished wall area per catalogue material id, in square metres. */
  finishes: { material: string; areaSqm: number }[];
  /** 600 mm power tracks, and the outlets clipped into them. */
  tracks: number;
  outlets: { threePin: number; usb: number };
}

/** Prices in SGD. `null` means the part has to be quoted. */
export interface PriceList {
  /** 2400 mm high core panel, by width in mm. */
  coreMm: Record<number, number | null>;
  /** 2400 mm high starter core, whatever its width (50–100 mm). */
  starter: number | null;
  /** Middle core by height in mm, then width in mm. */
  middleCoreMm: Record<number, Record<number, number | null>>;
  adaptor: number | null;
  tJoint: number | null;
  crossJoint: number | null;
  cap: number | null;
  door: number | null;
  powerTrack: number | null;
  threePinSocket: number | null;
  usbSocket: number | null;
  /** SGD per sqm, by catalogue material id. */
  skinPerSqm: Record<string, number | null>;
}

export type GroupId =
  "wallcore" | "cladding" | "skins" | "power" | "accessories";

export interface PriceLine {
  name: string;
  qty: number;
  unit: "each" | "sqm";
  /** SGD per unit, or null when it has to be quoted. */
  rate: number | null;
  /** Cents, or null when it has to be quoted. */
  subtotalCents: number | null;
}

export interface PriceGroup {
  id: GroupId;
  name: string;
  /** Lines with a price. */
  lines: PriceLine[];
  /** Lines to be quoted. They are not in `totalCents`. */
  quoted: PriceLine[];
  totalCents: number;
}

export interface Quote {
  groups: PriceGroup[];
  totalCents: number;
  /** Parts left out of the total because they need a quote. */
  quoted: PriceLine[];
}

/** Cents for `qty` of something at `rate` SGD, rounded to the cent. */
function cents(qty: number, rate: number) {
  return Math.round(qty * rate * 100);
}

function line(
  name: string,
  qty: number,
  unit: PriceLine["unit"],
  rate: number | null,
): PriceLine {
  return {
    name,
    qty,
    unit,
    rate,
    subtotalCents: rate === null ? null : cents(qty, rate),
  };
}

function group(id: GroupId, name: string, all: PriceLine[]): PriceGroup {
  const used = all.filter((l) => l.qty > 0);
  const lines = used.filter((l) => l.subtotalCents !== null);
  return {
    id,
    name,
    lines,
    quoted: used.filter((l) => l.subtotalCents === null),
    totalCents: lines.reduce((sum, l) => sum + (l.subtotalCents ?? 0), 0),
  };
}

/**
 * Square metres of finish per material, from the surfaces the user finished.
 * Each material's area is rounded up to the next 0.1 sqm, so it's never short.
 */
export function finishAreas(surfaces: readonly Surface[]) {
  const byMaterial = new Map<string, number>();
  for (const surface of surfaces) {
    for (const f of surface.finishes) {
      const area = (f.to - f.from) * (f.top - f.bottom);
      byMaterial.set(f.material, (byMaterial.get(f.material) ?? 0) + area);
    }
  }
  return [...byMaterial]
    .filter(([, area]) => area > 0)
    .map(([material, area]) => ({
      material,
      // The tiny margin keeps 2.4 from becoming 2.5 through float error.
      areaSqm: Math.ceil(area * 10 - 1e-9) / 10,
    }));
}

/** The middle core height a wall of `heightM` needs: 0 for none, or null when it's too tall to price. */
export function middleCoreFor(heightM: number): number | null {
  const extraMm = Math.round((heightM - CORE_HEIGHT_M) * 1000);
  if (extraMm <= 0) return 0;
  return MIDDLE_CORE_MM.find((h) => extraMm <= h) ?? null;
}

/** The price of a design: its parts grouped the way the O.space price list is. */
export function priceDesign(
  input: PriceInput,
  prices: PriceList,
  /** Display names by material id; the id is shown when one is missing. */
  nameOf: (material: string) => string = (id) => id,
): Quote {
  const widths = Object.keys(input.panels)
    .map(Number)
    .sort((a, b) => b - a);
  const middle = middleCoreFor(input.heightM);
  const panelCount = widths.reduce((n, w) => n + input.panels[w], 0);
  const wallcore = group("wallcore", "WallCore", [
    ...widths.map((w) =>
      line(
        `${w}mm core panel (2400mm high)`,
        input.panels[w],
        "each",
        prices.coreMm[w] ?? null,
      ),
    ),
    line(
      "Starter core, 50–100mm (2400mm high)",
      input.starters,
      "each",
      prices.starter,
    ),
    ...(middle === null
      ? [
          line(
            `Extra height above 3000mm`,
            panelCount + input.starters,
            "each",
            null,
          ),
        ]
      : middle > 0
        ? [
            ...widths.map((w) =>
              line(
                `${w}mm middle core (${middle}mm high)`,
                input.panels[w],
                "each",
                prices.middleCoreMm[middle]?.[w] ?? null,
              ),
            ),
            // No middle core for starters on the price list: quoted.
            line(
              `Starter middle core (${middle}mm high)`,
              input.starters,
              "each",
              null,
            ),
          ]
        : []),
    line("90° adaptor, corners", input.adaptors, "each", prices.adaptor),
    line("T-joint", input.tJoints, "each", prices.tJoint),
    line("Cross joint", input.crosses, "each", prices.crossJoint),
    line("End cap", input.caps, "each", prices.cap),
  ]);

  // Finishes on the plan's own walls mount on cladding from O.space: a third
  // of what an ö.Wall the same size would cost, core and middle core.
  const clad = input.cladding ?? {};
  const cladWidths = Object.keys(clad)
    .map(Number)
    .sort((a, b) => b - a);
  const third = (rate: number | null | undefined) =>
    rate == null ? null : rate / CLADDING_SHARE;
  const cladding = group("cladding", "Cladding for existing walls", [
    ...cladWidths.map((w) =>
      line(
        `Cladding, ${w}mm (⅓ of a ${w}mm core panel)`,
        clad[w],
        "each",
        third(prices.coreMm[w]),
      ),
    ),
    ...(middle === null
      ? [
          line(
            "Cladding above 3000mm",
            cladWidths.reduce((n, w) => n + clad[w], 0),
            "each",
            null,
          ),
        ]
      : middle > 0
        ? cladWidths.map((w) =>
            line(
              `Cladding, ${w}mm middle core (⅓, ${middle}mm high)`,
              clad[w],
              "each",
              third(prices.middleCoreMm[middle]?.[w]),
            ),
          )
        : []),
  ]);

  const skins = group(
    "skins",
    "Skins",
    input.finishes.map((f) =>
      line(
        nameOf(f.material),
        f.areaSqm,
        "sqm",
        prices.skinPerSqm[f.material] ?? null,
      ),
    ),
  );

  const power = group("power", "Power track outlets", [
    line("Power track, 600mm", input.tracks, "each", prices.powerTrack),
    line(
      "Socket, 3-pin 13A",
      input.outlets.threePin,
      "each",
      prices.threePinSocket,
    ),
    line("Socket, USB A+C 21W", input.outlets.usb, "each", prices.usbSocket),
  ]);

  const accessories = group("accessories", "Accessories", [
    line("Door", input.doors, "each", prices.door),
    line("Glazed panel", input.glass, "each", null),
  ]);

  // Cladding only shows when there's some.
  const hasCladding = cladding.lines.length + cladding.quoted.length > 0;
  const groups = [
    wallcore,
    ...(hasCladding ? [cladding] : []),
    skins,
    power,
    accessories,
  ];
  return {
    groups,
    totalCents: groups.reduce((sum, g) => sum + g.totalCents, 0),
    quoted: groups.flatMap((g) => g.quoted),
  };
}

/** "SGD 13,044.00" */
export function formatSgd(totalCents: number) {
  return `SGD ${(totalCents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
