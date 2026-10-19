import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import plansJson from "../plans.json";
import { VectorPlans } from "../schema";

const plans = VectorPlans.parse(plansJson);
export const bundledPlanNames = Object.keys(plans).sort((a, b) =>
  a.localeCompare(b, undefined, { numeric: true }),
);

const PlanName = z.enum(bundledPlanNames as [string, ...string[]]);

// One of the PNGs in src/lib/plans with its vectors from plans.json. The image is inlined as a
// data URL because src/lib isn't served; only the selected plan is sent, not all 13.
export async function loadBundledPlan(name: unknown) {
  const key = PlanName.catch(bundledPlanNames[0]).parse(name);
  const png = await readFile(
    path.join(process.cwd(), "src/lib/plans", `${key}.png`),
  );
  return {
    name: key,
    plan: plans[key],
    imageUrl: `data:image/png;base64,${png.toString("base64")}`,
  };
}
