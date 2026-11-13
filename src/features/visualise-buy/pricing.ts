import type { Surface } from "@/lib/schema";

/**
 * Prices the parts a design needs. Pure: it takes plain counts and a price
 * list and returns a quote, so the same code can serve the price page, the
 * confirm page and the checkout summary.
 *
 * Money is whole cents internally, so totals never drift by a fraction of a
 * cent. A part with no price is listed as "quote needed" and left out of the
 * total, never counted as free.
 */

/** What the design needs, counted. Panel widths are in mm. */
export interface PriceInput {
  /** Panel width in mm -> how many. */
  panels: Record<number, number>;
  doors: number;
  /** Glazed panels. Always quoted separately. */
  glass: number;
  /** 90° corners between two walls. */
  adaptors: number;
  /** Where three walls meet. */
  tJoints: number;
  /** Where four walls meet. Always quoted separately. */
  crosses: number;
  /** Finished wall area per catalogue material id, in square metres. */
  finishes: { material: string; areaSqm: number }[];
  /** Sockets on the power track. */
  outlets: { threePin: number; usb: number };
}

/** Prices in SGD. `null` means the part has to be quoted. */
export interface PriceList {
  panelMm: Record<number, number | null>;
  adaptor: number | null;
  tJoint: number | null;
  door: number | null;
  /** One 600 mm power track, needed once any socket is placed. */
  powerTrack: number | null;
  threePinSocket: number | null;
  usbSocket: number | null;
  /** SGD per sqm, by catalogue material id. */
  skinPerSqm: Record<string, number | null>;
}

export type GroupId = "wallcore" | "skins" | "power" | "accessories";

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
  /** How many parts are left out of the total because they need a quote. */
  quotedCount: number;
}

/** Cents for `qty` of something at `rate` SGD. */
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
  const lines = all.filter((l) => l.subtotalCents !== null && l.qty > 0);
  const quoted = all.filter((l) => l.subtotalCents === null && l.qty > 0);
  return {
    id,
    name,
    lines,
    quoted,
    totalCents: lines.reduce((sum, l) => sum + (l.subtotalCents ?? 0), 0),
  };
}

/** Square metres of finish per material, from the surfaces the user finished. */
export function finishAreas(surfaces: readonly Surface[]) {
  const byMaterial = new Map<string, number>();
  for (const surface of surfaces) {
    for (const f of surface.finishes) {
      const area = (f.to - f.from) * (f.top - f.bottom);
      byMaterial.set(f.material, (byMaterial.get(f.material) ?? 0) + area);
    }
  }
  return [...byMaterial].map(([material, areaSqm]) => ({
    material,
    areaSqm: Math.round(areaSqm * 100) / 100,
  }));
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
  const wallcore = group("wallcore", "WallCore", [
    ...widths.map((w) =>
      line(
        `${w}mm core panel`,
        input.panels[w],
        "each",
        prices.panelMm[w] ?? null,
      ),
    ),
    line("90° adaptor, corners", input.adaptors, "each", prices.adaptor),
    line("T-joint", input.tJoints, "each", prices.tJoint),
    line("4-way joint", input.crosses, "each", null),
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

  const sockets = input.outlets.threePin + input.outlets.usb;
  const power = group("power", "Power track outlets", [
    line("Power track, 600mm", sockets > 0 ? 1 : 0, "each", prices.powerTrack),
    line(
      "Socket, 3-pin 13A",
      input.outlets.threePin,
      "each",
      prices.threePinSocket,
    ),
    line("Socket, USB A+C 21W", input.outlets.usb, "each", prices.usbSocket),
  ]);

  const accessories = group("accessories", "Accessories", [
    line("Door, 900 × 2200mm, self-closing", input.doors, "each", prices.door),
    line("Glazed panel", input.glass, "each", null),
  ]);

  const groups = [wallcore, skins, power, accessories];
  return {
    groups,
    totalCents: groups.reduce((sum, g) => sum + g.totalCents, 0),
    quotedCount: groups.reduce((sum, g) => sum + g.quoted.length, 0),
  };
}

/** "SGD 13,044.00" */
export function formatSgd(totalCents: number) {
  return `SGD ${(totalCents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
