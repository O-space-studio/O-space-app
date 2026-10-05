import flexiPlan from "@/lib/plans/p6_97.png";
import flexiDraftJson from "@/lib/schema/samples/draft-2room-flexi.json";
import noScaleDraftJson from "@/lib/schema/samples/draft-no-scale.json";
import flexiLayoutJson from "@/lib/schema/samples/layout-2room-flexi.json";
import { FloorplanDraft, Layout } from "@/lib/schema";
import type { EditorFile } from "./schema";

const flexiUnderlay = {
  src: flexiPlan.src,
  width: flexiPlan.width,
  height: flexiPlan.height,
  opacity: 0.4,
};

/** Hand-made inputs so the editor can be tried without a reader. */
export const SAMPLES: {
  id: string;
  label: string;
  description: string;
  load: () => EditorFile;
}[] = [
  {
    id: "flexi-draft",
    label: "2-room Flexi: review a draft",
    description:
      "A reader's output with confidence scores, over the original plan",
    load: () => ({
      kind: "draft",
      draft: FloorplanDraft.parse({
        ...flexiDraftJson,
        underlay: flexiUnderlay,
      }),
    }),
  },
  {
    id: "no-scale-draft",
    label: "Simple box: draft with no scale",
    description: "Scale missing, so measuring stays off until you set it",
    load: () => ({
      kind: "draft",
      draft: FloorplanDraft.parse(noScaleDraftJson),
    }),
  },
  {
    id: "flexi-layout",
    label: "2-room Flexi: confirmed layout",
    description: "Skips the review; imported walls are already frozen",
    load: () => ({
      kind: "layout",
      layout: Layout.parse({ ...flexiLayoutJson, underlay: flexiUnderlay }),
    }),
  },
];
