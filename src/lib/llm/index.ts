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

/** Gemini's image model by default; set LLM_IMAGE_MODEL to use another. */
const DEFAULT_IMAGE_MODEL = "gemini-nano-banana-2.1";

/** An image as base64, with its type ("image/jpeg", "image/png"). */
export interface ImageData {
  mimeType: string;
  data: string;
}

/**
 * The ONLY way features should make an image with an LLM: a new image from
 * `prompt`, after `image` when given (to restyle or edit it). Slow: tens of
 * seconds.
 */
export async function generateImage(opts: {
  prompt: string;
  image?: ImageData;
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
}): Promise<ImageData> {
  const response = await getClient().models.generateContent({
    model: process.env.LLM_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
    contents: [
      { text: opts.prompt },
      ...(opts.image ? [{ inlineData: opts.image }] : []),
    ],
    config: {
      responseModalities: ["IMAGE"],
      ...(opts.aspectRatio && {
        imageConfig: { aspectRatio: opts.aspectRatio },
      }),
      httpOptions: { timeout: 90_000 },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const image = parts.find((p) => p.inlineData?.data)?.inlineData;
  if (!image?.data) throw new Error("LLM returned no image");
  return { mimeType: image.mimeType ?? "image/png", data: image.data };
}
