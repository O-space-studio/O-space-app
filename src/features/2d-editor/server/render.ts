"use server";
import "server-only";

import { generateImage } from "@/lib/llm";
import type { Lighting } from "../lighting";
import { JPEG_PREFIX, RenderRequest } from "../render";

export type RenderResult =
  { ok: true; image: string } | { ok: false; error: string };

const LIGHT: Record<Lighting, string> = {
  day: "bright, soft daylight coming in through the windows",
  sundown: "warm, low evening sunlight through the windows, lamps not yet on",
  night: "night outside, the rooms lit by warm ceiling lights",
};

/** Fixed but for the light: the image model must keep the plan as it is. */
const prompt = (lighting: Lighting) =>
  `Turn this 3D view of a Singapore HDB flat into a photorealistic interior photograph, as if taken by a real-estate photographer standing at the same spot.
Keep exactly: the camera position and angle, the room's shape, every wall, door, window and opening, and every piece of furniture in the same place, at the same size and in the same colours.
Make it real: painted plaster walls, real timber, fabric, tiles and metal, natural shadows and reflections, ${LIGHT[lighting]}. Keep the view out of the windows.
Do not add or remove furniture, decorations, people or text.`;

/** The walk-through's view, made into a realistic photo. Takes tens of seconds. */
export async function renderRealistic(input: unknown): Promise<RenderResult> {
  const parsed = RenderRequest.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "That view can't be rendered. Try again." };
  }
  const req = parsed.data;
  try {
    const out = await generateImage({
      prompt: prompt(req.lighting),
      image: {
        mimeType: "image/jpeg",
        data: req.image.slice(JPEG_PREFIX.length),
      },
      aspectRatio: req.aspect,
    });
    return { ok: true, image: `data:${out.mimeType};base64,${out.data}` };
  } catch (e) {
    console.error("Realistic render failed:", e);
    return {
      ok: false,
      error: "The realistic render didn't work this time. Try again shortly.",
    };
  }
}
