import { LOOKS, type FloorId, type Look, type SofaId } from "@/lib/looks";

export interface Answers {
  floor: FloorId | null;
  sofa: SofaId | null;
  liked: string[];
}

/** How well a look sits with the floor and sofa the home already has. */
function fitsHome(look: Look, { floor, sofa }: Answers) {
  const dark = look.tone === "dark";
  const light = look.tone === "light";
  let score = 0;
  // A dark floor wants a light wall to balance it; a light floor takes a dark one.
  if (floor === "dark") score += light ? 1.5 : dark ? -1.5 : 0;
  if (floor === "light" || floor === "tile") score += dark ? 1 : 0;
  if (sofa === "dark") score += dark ? -1 : 0.5;
  if (sofa === "colour") score += look.tags.includes("calm") ? 1 : 0;
  return score;
}

/**
 * The three best starting looks: the rooms picked first, then looks sharing
 * their tags, nudged by the home's floor and sofa. Ties keep catalogue order.
 */
export function rank(answers: Answers): Look[] {
  const tags = LOOKS.filter((l) => answers.liked.includes(l.id)).flatMap(
    (l) => l.tags,
  );
  return LOOKS.map((look, i) => ({
    look,
    score:
      (answers.liked.includes(look.id) ? 6 : 0) +
      look.tags.filter((t) => tags.includes(t)).length +
      fitsHome(look, answers) -
      i * 0.01,
  }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.look);
}
