import { z } from "zod";
import { parseJourney, type Journey } from "@/lib/journey";
import { Layout } from "@/lib/schema";
import { SavedRooms } from "./persist";

/**
 * A whole project in one file, to hand to someone else: the plan with its
 * design (finishes, furniture, image), the room tags, and the journey (quiz
 * answers, look, how far each step got).
 */
const ProjectFile = z.object({
  kind: z.literal("ospace-project"),
  version: z.literal(1),
  plan: Layout,
  rooms: SavedRooms,
  // An object, so parseJourney (which defaults each bad field) never throws.
  journey: z.record(z.string(), z.unknown()).transform(parseJourney),
});
export type ProjectFile = z.infer<typeof ProjectFile>;

/** The project as the text of a file. */
export function writeProjectFile(
  plan: Layout,
  rooms: SavedRooms,
  journey: Journey,
): string {
  const file: ProjectFile = {
    kind: "ospace-project",
    version: 1,
    plan,
    rooms,
    journey,
  };
  return JSON.stringify(file);
}

/** Parse a user-supplied project file. Throws an Error with a readable message. */
export function parseProjectFile(text: string): ProjectFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const file = ProjectFile.safeParse(json);
  if (file.success) return file.data;
  if ((json as { kind?: unknown } | null)?.kind !== "ospace-project") {
    throw new Error("That isn't an O.space project file.");
  }
  const issues = file.error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "file"}: ${i.message}`);
  throw new Error(`That project file can't be opened. ${issues.join("; ")}`);
}
