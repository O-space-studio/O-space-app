import "server-only";
import type { z } from "zod";

/**
 * The ONLY way features should call an LLM.
 * Keeps the API key server-side and validates output against a schema.
 */
export async function generateStructured<T extends z.ZodTypeAny>(opts: {
  prompt: string;
  schema: T;
}): Promise<z.infer<T>> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error("LLM_API_KEY is not set");

  // TODO: call the provider here, with a timeout and a max-token limit
  const raw: unknown = await Promise.reject(
    new Error("LLM provider not wired up yet"),
  );

  return opts.schema.parse(raw); // never return unvalidated model output
}
