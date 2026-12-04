import { z } from "zod";
import type { Lighting } from "./lighting";

/**
 * A realistic render: the walk-through's view, as a JPEG, made into a photo
 * by an image model. The request the view sends the server.
 */

/** The shapes the image model makes, as width over height. */
export const ASPECTS = {
  "16:9": 16 / 9,
  "4:3": 4 / 3,
  "1:1": 1,
  "3:4": 3 / 4,
  "9:16": 9 / 16,
} as const;
export type Aspect = keyof typeof ASPECTS;

/** The model's shape nearest a view `width` by `height`. */
export function nearestAspect(width: number, height: number): Aspect {
  const want = Math.log(width / height);
  const names = Object.keys(ASPECTS) as Aspect[];
  return names.reduce((best, a) =>
    Math.abs(Math.log(ASPECTS[a]) - want) <
    Math.abs(Math.log(ASPECTS[best]) - want)
      ? a
      : best,
  );
}

/** "data:image/jpeg;base64," and the rest. */
export const JPEG_PREFIX = "data:image/jpeg;base64,";

export const RenderRequest = z.object({
  // Under the server actions' 1 MB body limit.
  image: z
    .string()
    .max(900_000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/),
  aspect: z.enum(Object.keys(ASPECTS) as [Aspect, ...Aspect[]]),
  lighting: z.enum(["day", "sundown", "night"] satisfies Lighting[]),
});
export type RenderRequest = z.infer<typeof RenderRequest>;
