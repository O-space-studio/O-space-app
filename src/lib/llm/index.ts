import "server-only";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

/**
 * Small and fast by default (thinking is near-off on Flash-Lite); set
 * LLM_MODEL to use another Gemini model.
 */
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error("LLM_API_KEY is not set");
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

/**
 * The ONLY way features should call an LLM.
 * Keeps the API key server-side and validates output against a schema.
 * `system` is the fixed part of the prompt; `prompt` is what changes per request.
 */
export async function generateStructured<T extends z.ZodTypeAny>(opts: {
  prompt: string;
  schema: T;
  system?: string;
  maxTokens?: number;
}): Promise<z.infer<T>> {
  const response = await getClient().models.generateContent({
    model: process.env.LLM_MODEL || DEFAULT_MODEL,
    contents: opts.prompt,
    config: {
      ...(opts.system && { systemInstruction: opts.system }),
      maxOutputTokens: opts.maxTokens ?? 1024,
      responseMimeType: "application/json",
      // Gemini ignores some constraints (pattern, lengths); the parse below enforces them.
      responseJsonSchema: z.toJSONSchema(opts.schema, { io: "input" }),
      httpOptions: { timeout: 10_000 },
    },
  });

  const text = response.text;
  if (!text) throw new Error("LLM returned no text");
  return opts.schema.parse(JSON.parse(text)); // never return unvalidated model output
}

/**
 * Google's current pick for new projects; set LLM_IMAGE_MODEL to use another
 * Gemini image model, such as the cheaper gemini-3.1-flash-lite-image.
 */
const DEFAULT_IMAGE_MODEL = "gemini-nano-banana-3";

/** An image as base64, the way the model takes and gives it. */
export interface LlmImage {
  mimeType: "image/jpeg" | "image/png";
  data: string;
}

/**
 * The ONLY way features should make an image with an LLM: an edit of `image`
 * as `prompt` asks, or a new one without it. Throws if no image comes back.
 */
export async function generateImage(opts: {
  prompt: string;
  image?: LlmImage;
  aspectRatio?: "1:1" | "3:4" | "4:3" | "16:9" | "9:16";
  /** The output's size; the model's own default (1K) when left out. Bigger costs more. */
  imageSize?: "1K" | "2K" | "4K";
}): Promise<LlmImage> {
  const interaction = await getClient().interactions.create(
    {
      model: process.env.LLM_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
      input: [
        { type: "text", text: opts.prompt },
        ...(opts.image
          ? [
              {
                type: "image" as const,
                mime_type: opts.image.mimeType,
                data: opts.image.data,
              },
            ]
          : []),
      ],
      response_format: {
        type: "image",
        mime_type: "image/jpeg",
        ...(opts.aspectRatio && { aspect_ratio: opts.aspectRatio }),
        ...(opts.imageSize && { image_size: opts.imageSize }),
      },
    },
    // Images take far longer than text: tens of seconds.
    { timeout: 90_000 },
  );

  const out = interaction.output_image;
  // Never pass on anything but a JPEG or PNG.
  const mimeType = (["image/jpeg", "image/png"] as const).find(
    (t) => t === out?.mime_type,
  );
  if (!out?.data || !mimeType) {
    throw new Error("LLM returned no image");
  }
  return { mimeType, data: out.data };
}
