import catalogue from "@/lib/materials.json";
import type { PriceList } from "./pricing";

/**
 * Skin prices come from the catalogue: SGD per sqm for the finish's series.
 * A series with no price ("on request") is quoted.
 */
function skinPrices(): PriceList["skinPerSqm"] {
  const bySeries = new Map<string, number | null>(
    Object.entries(catalogue.series).map(([id, s]) => [id, s.priceFrom]),
  );
  return Object.fromEntries(
    catalogue.materials.map((m) => [m.id, bySeries.get(m.series) ?? null]),
  );
}

/**
 * The O.space price list, in SGD before GST. `null` means it isn't on the
 * list, so the part is quoted separately.
 */
export const PRICE_LIST: PriceList = {
  coreMm: {
    900: 780,
    // TODO: 600mm and 300mm cores are both SGD 580 on the price list.
    // Confirm with Aaron that this isn't a typo.
    600: 580,
    300: 580,
    150: 380,
  },
  // One piece that stretches to any width from 50 to 100 mm, one price.
  starter: 140,
  // No middle core for starters on the list, so those are quoted.
  middleCoreMm: {
    300: { 900: 110, 600: 85, 300: 60, 150: 45 },
    600: { 900: 135, 600: 110, 300: 85, 150: 70 },
  },
  // Every joint is priced as the 90° adaptor for now.
  adaptor: 95,
  tJoint: 95,
  crossJoint: 95,
  cap: 95,
  door: 980,
  powerTrack: 180,
  threePinSocket: 40,
  usbSocket: 60,
  skinPerSqm: skinPrices(),
};

/** The name shown for a finish on the price page. */
export function materialName(id: string) {
  return catalogue.materials.find((m) => m.id === id)?.name ?? id;
}
