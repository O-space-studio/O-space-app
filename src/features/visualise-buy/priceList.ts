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
 * TODO(pricing): the hardware rates below are the ones used in the design
 * prototype. Check them against the O.space price list before launch. Parts
 * set to null are shown as "quote needed" until a rate is added.
 */
export const PRICE_LIST: PriceList = {
  panelMm: { 900: 780, 600: 580, 300: 580, 150: null, 100: null, 50: null },
  adaptor: 95,
  tJoint: null,
  door: 980,
  powerTrack: 180,
  threePinSocket: 40,
  usbSocket: 60,
  skinPerSqm: skinPrices(),
};
