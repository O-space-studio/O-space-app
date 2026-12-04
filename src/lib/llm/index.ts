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
