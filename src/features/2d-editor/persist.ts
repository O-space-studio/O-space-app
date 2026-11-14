import { z } from "zod";
import type { Layout } from "@/lib/schema";
import { parseEditorFile } from "./schema";
import { docToLayout } from "./state";
import type { Doc } from "./types";

/**
 * The plan is kept in this browser tab while the user visits other steps
 * (the style quiz), so the editor can pick up where they left off.
 */
const KEY = "ospace:plan";

/** Save a confirmed plan. Drops the traced image if the tab runs out of room. */
export function savePlan(doc: Doc) {
  try {
    const layout = docToLayout(doc);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(layout));
    } catch {
      sessionStorage.setItem(
        KEY,
        JSON.stringify({ ...layout, underlay: undefined }),
      );
    }
  } catch {
    // Storage blocked, or a layout that doesn't save yet: keep editing without it.
  }
}

/** The saved plan, or null when there is none or it no longer parses. */
export function loadPlan(): Layout | null {
  try {
    const text = sessionStorage.getItem(KEY);
    if (!text) return null;
    const file = parseEditorFile(text);
    return file.kind === "layout" ? file.layout : null;
  } catch {
    return null;
  }
}

/** What another step can ask for in the editor's URL. */
const Arrival = z.object({
  view: z.enum(["2d", "analyse", "3d"]).optional().catch(undefined),
  look: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional()
    .catch(undefined),
});
export type Arrival = z.infer<typeof Arrival>;

/** Read `?view=3d|analyse&look=<id>` and take it off the URL, so a refresh doesn't repeat it. */
export function takeArrival(): Arrival {
  const params = new URLSearchParams(window.location.search);
  const arrival = Arrival.parse({
    view: params.get("view") ?? undefined,
    look: params.get("look") ?? undefined,
  });
  if (params.has("view") || params.has("look")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
  return arrival;
}
