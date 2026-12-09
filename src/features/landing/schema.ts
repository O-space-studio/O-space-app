import { z } from "zod";

/** Query params of the dev-only recorder page (/dev/record-landing). */
export const RecorderParams = z.object({
  clip: z.enum(["overview", "inside"]).default("overview"),
  theme: z.enum(["light", "dark"]).default("light"),
  w: z.coerce.number().int().min(320).max(4096).default(1920),
  h: z.coerce.number().int().min(320).max(4096).default(1080),
});

/** One recorded frame, posted by the recorder to /api/dev/landing-frames. */
export const FrameInput = z.object({
  // Strict pattern: it becomes a folder name on disk.
  name: z.string().regex(/^(overview-(light|dark)|inside)-(wide|tall)$/),
  index: z.coerce.number().int().min(0).max(99_999),
});
