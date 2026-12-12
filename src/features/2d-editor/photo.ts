import { z } from "zod";
import { LIGHTINGS, type Lighting } from "./lighting";
import { materialById } from "./schema";
import { textureWord } from "./style";

/** Where the camera stood and looked for a walk-through photo, to take it again. */
export interface CameraPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

/** The largest photo the server takes, as base64: under the 1 MB request limit. */
export const MAX_PHOTO_CHARS = 900_000;

const JPEG = "data:image/jpeg;base64,";

/** A walk-through photo to make realistic: what the browser sends. */
export const PhotoRequest = z.object({
  /** A JPEG data URL, as the 3D view takes it. */
  shot: z
    .string()
    .startsWith(JPEG)
    .max(JPEG.length + MAX_PHOTO_CHARS)
    .refine((s) => /^[A-Za-z0-9+/]+={0,2}$/.test(s.slice(JPEG.length)), {
      message: "Not base64",
    }),
  /** Catalogue ids of the O.space finishes on the walls. */
  finishes: z.array(z.string().max(80)).max(20),
  lighting: z.enum(Object.keys(LIGHTINGS) as [Lighting, ...Lighting[]]),
});
export type PhotoRequest = z.infer<typeof PhotoRequest>;

const LIGHT: Record<Lighting, string> = {
  day: "bright natural daylight through the windows",
  sundown: "warm low evening sun through the windows",
  night: "night outside, the room lit by its ceiling lights",
};

/** What to ask the image model: the same room, photographed for real. */
export function photoPrompt(req: PhotoRequest): string {
  const finishes = [...new Set(req.finishes)].flatMap((id) => {
    const m = materialById.get(id);
    return m ? [`${m.name} (${m.color}, ${textureWord(m.series)})`] : [];
  });
  return [
    "Turn this 3D render of a room into a photorealistic interior photograph, as an architectural photographer would take it.",
    "Make each shape in the render look like the real, well-made piece it stands for, and the surfaces like real materials, with natural light, soft shadows and reflections.",
    ...(finishes.length
      ? [
          `The wall panels are real O.space finishes; keep each wall's colour and pattern. These are for the walls only, not the furniture: ${finishes.join("; ")}.`,
        ]
      : []),
    `Lighting: ${LIGHT[req.lighting]}.`,
    "No people, text, watermarks or borders.",
    // Last, where the model weighs it most: looks with many finishes drifted into restyling the room.
    "Keep exactly the same camera position, angle and framing, the same room shape, and every wall, door, window and piece of furniture where it is, at its size and in its colour. Every piece of furniture in the render must be in the photo, even one partly hidden or at the edge of the frame. Do not restyle, replace or remove any furniture; only make it look real. Add nothing and take nothing away.",
    // The model likes to dress a room: it kept adding lamps and plants.
    "Do not add any object that is not in the render: no extra lamps, plants, vases, cushions, throws, rugs, artwork, books or decor. Empty floor, walls and surfaces stay empty.",
  ].join("\n");
}
