"use server";
import "server-only";

import { generateImage } from "@/lib/llm";
import { PhotoRequest, photoPrompt } from "../photo";
import { photoLimit, visitorId } from "./aiLimits";

export type PhotoResult =
  { ok: true; image: string } | { ok: false; error: string };

/** A walk-through photo of the 3D view, made photorealistic by the AI. */
export async function makePhotoReal(input: unknown): Promise<PhotoResult> {
  const parsed = PhotoRequest.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "That photo can't be used. Take another." };
  }
  const req = parsed.data;
  // Each photo costs us money, so visitors and the whole app have limits (see aiLimits.ts).
  const use = photoLimit.take(await visitorId());
  if (!use.ok) return use;
  try {
    const image = await generateImage({
      prompt: photoPrompt(req),
      // 2K: the photo is shown large, and 1K looks soft there.
      imageSize: "2K",
      image: {
        mimeType: "image/jpeg",
        data: req.shot.slice(req.shot.indexOf(",") + 1),
      },
    });
    return { ok: true, image: `data:${image.mimeType};base64,${image.data}` };
  } catch (e) {
    console.warn("makePhotoReal: no image.", e);
    use.giveBack();
    return {
      ok: false,
      error: "The realistic photo couldn't be made right now. Try again.",
    };
  }
}
