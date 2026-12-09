"use server";
import "server-only";

import { generateStructured } from "@/lib/llm";
import { FLOORS, SOFAS } from "@/lib/looks";
import { ROOM_LABEL } from "../roomTypes";
import { materialById } from "../schema";
import {
  cleanPick,
  enforceAnswers,
  fallbackPick,
  lookOf,
  StylePickWire,
  StyleRequest,
  textureWord,
  type Style,
  type StylePick,
} from "../style";

export type StyleResult =
  | { ok: true; style: Style; source: "ai" | "fallback" }
  | { ok: false; error: string };

/** Fixed, so the provider can cache it; only the brief changes per request. */
const SYSTEM = `You are an interior stylist for O.space, a wall panel maker. The user's wall finishes, floor and sofa are fixed. Furnish and colour their home so every room looks coherent, lived-in and real.
- add: for each room, choose pieces from that room's "can add" list only, most important first. Fit the room's size and purpose: a small room (under 8 m²) gets 1-2 pieces, a medium one (8-14 m²) 2-4, a large one 3-6. Never crowd it. Bathrooms and kitchens are the exception: always fit them out (a toilet, a basin and a shower; a counter, a stove and a fridge), then add more only if roomy. At most one bed per room. A coffee table and rug go with a sofa; bedside tables with a bed. Rooms with nothing to add get nothing.
- Give every added piece and every listed piece (by id) a realistic colour: timber, linen, wool, leather, painted wood, green leaves for plants.
- Work with the finishes' colours, tone and texture: echo or complement them, don't clash. Bedrooms calm and soft, studies focused, living rooms welcoming, kitchens practical.
- Toilets, basins, showers and baths are white or near-white ceramic; their colour is the trim or cabinet. Appliances (stove, fridge) are stainless, black or white. A kitchen needs a counter before a stove; a bathroom a toilet and a basin first, then a shower or (if roomy) a bath.
- wallPaint: a paint colour for the home's plain walls that sits with the finishes, usually a soft, light neutral.
- floors: only when told the floor is undecided; one per room number, pattern plank, tile or plain. Kitchens and bathrooms usually tile.
- Colours are #rrggbb hex. room is the room's number from the list. Only use piece ids from the list. name: a short name for the style. why: one sentence, under 160 characters.`;

const ROLE = {
  main: "main walls",
  highlight: "feature wall",
  accent: "accent panel",
};

/** The brief as plain lines: the finishes, the user's answers and the rooms. */
function describe(req: StyleRequest): string {
  const look = lookOf(req.quiz.lookId);
  const finish = (role: keyof typeof ROLE) => {
    const m = materialById.get(look[role]);
    return m
      ? `- ${ROLE[role]}: ${m.name}, ${m.color}, ${textureWord(m.series)}`
      : `- ${ROLE[role]}: ${look[role]}`;
  };
  const liked = req.quiz.liked
    .filter((id) => id !== look.id)
    .map((id) => {
      const l = lookOf(id);
      return `${l.name} (${l.tone}; ${l.tags.join(", ")})`;
    });
  const floor =
    req.quiz.floor === "none"
      ? "Floor: undecided. Choose one per room."
      : `Floor (keep): ${FLOORS[req.quiz.floor].name}, ${FLOORS[req.quiz.floor].front}`;
  const sofa =
    req.quiz.sofa === "none"
      ? "Sofa: not bought yet. Choose its colour."
      : `Sofa (keep): ${SOFAS[req.quiz.sofa].name}, ${SOFAS[req.quiz.sofa].seat}`;
  const rooms = req.rooms.map((r, i) => {
    const pieces = r.pieces.map((p) => `${p.type} ${p.id}`).join(", ");
    const can = r.options.length ? r.options.join(", ") : "nothing";
    return `${i}. ${r.name} (${ROOM_LABEL[r.type]}, ${r.areaM2} m²). Has: ${pieces || "nothing"}. Can add: ${can}`;
  });
  return [
    `Look: ${look.name} (${look.tone} tone; ${look.tags.join(", ")})`,
    "Finishes:",
    finish("main"),
    finish("highlight"),
    finish("accent"),
    ...(liked.length ? [`Also liked: ${liked.join("; ")}`] : []),
    floor,
    sofa,
    "Rooms:",
    ...rooms,
  ].join("\n");
}

/** Repeat requests cost nothing. Bounded so it can't grow without limit. */
const cache = new Map<string, StylePick>();
const CACHE_LIMIT = 200;

/** Style the user's rooms from their quiz result and the furniture they placed. */
export async function generateStyle(input: unknown): Promise<StyleResult> {
  const parsed = StyleRequest.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "That room can't be styled. Try again." };
  }
  const req = parsed.data;

  const key = JSON.stringify(req);
  const hit = cache.get(key);
  if (hit) return { ok: true, style: enforceAnswers(req, hit), source: "ai" };

  try {
    const raw = await generateStructured({
      system: SYSTEM,
      prompt: describe(req),
      schema: StylePickWire,
      maxTokens: 2048,
    });
    const pick = cleanPick(req, raw);
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, pick);
    return { ok: true, style: enforceAnswers(req, pick), source: "ai" };
  } catch (e) {
    console.warn("generateStyle: using the fallback colours.", e);
    return {
      ok: true,
      style: enforceAnswers(req, fallbackPick(req)),
      source: "fallback",
    };
  }
}
