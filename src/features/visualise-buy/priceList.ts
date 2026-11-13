import catalogue from "@/lib/materials.json";
import type { PriceList } from "./pricing";

/**
 * Skin prices come from the catalogue: SGD per sqm for the finish's series.
 * A series with no price ("on request") is quoted.
 */
function skinPrices(): PriceList["skinPerSqm"] {
  const bySeries = new Map(
    Object.entries(catalogue.series).map(([id, s]) => [id, s.priceFrom]),
  );
  return Object.fromEntries(
    catalogue.materials.map((m) => [m.id, bySeries.get(m.series) ?? null]),
  );
}

/**
 * Hardware rates aren't confirmed yet, so every part is quoted for now: it is
 * listed on the price page but left out of the total. Add a rate here once
 * the O.space price list is in.
 */
export const PRICE_LIST: PriceList = {
  panelMm: { 900: null, 600: null, 300: null, 150: null, 100: null, 50: null },
  adaptor: null,
  tJoint: null,
  door: null,
  powerTrack: null,
  threePinSocket: null,
  usbSocket: null,
  skinPerSqm: skinPrices(),
};

/** The name shown for a finish on the price page. */
export function materialName(id: string) {
  return catalogue.materials.find((m) => m.id === id)?.name ?? id;
}
