import { PlanVisualizer } from "@/features/plan-vectorizer/components/plan-visualizer";
import {
  bundledPlanNames,
  loadBundledPlan,
} from "@/features/plan-vectorizer/server/bundled-plan";

export default async function PlansPage({ searchParams }: PageProps<"/plans">) {
  const bundled = await loadBundledPlan((await searchParams).plan);
  return (
    <PlanVisualizer
      key={bundled.name}
      names={bundledPlanNames}
      initial={bundled}
    />
  );
}
