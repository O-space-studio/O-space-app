import { FloorplanDraft, Layout } from "@/lib/schema";

/** What the editor can open: a confirmed layout, or a reader's draft to review. */
export type EditorFile =
  { kind: "layout"; layout: Layout } | { kind: "draft"; draft: FloorplanDraft };

/** Parse a user-supplied JSON file. Throws an Error with a readable message. */
export function parseEditorFile(text: string): EditorFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const layout = Layout.safeParse(json);
  if (layout.success) return { kind: "layout", layout: layout.data };
  const draft = FloorplanDraft.safeParse(json);
  if (draft.success) return { kind: "draft", draft: draft.data };

  const version = (json as { version?: unknown } | null)?.version;
  const issues = (version === 2 ? layout : draft).error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "file"}: ${i.message}`);
  throw new Error(`Not a valid floor plan file. ${issues.join("; ")}`);
}
