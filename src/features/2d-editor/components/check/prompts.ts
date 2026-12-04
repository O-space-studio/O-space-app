import type { Fix } from "../../fixes";

/**
 * A fix's title, from `fixesFor`, as one short line. A title that doesn't
 * match is shown as it is.
 */
const LINES: Record<string, [RegExp, (room: string) => string]> = {
  air: [/^(.+) doesn’t get fresh air$/, (r) => `${r} is stuffy`],
  cool: [/^(.+) doesn’t stay cool$/, (r) => `${r} is too warm`],
  space: [/^(.+) doesn’t feel open$/, (r) => `${r} feels closed in`],
  daylight: [/^(.+) doesn’t get daylight$/, (r) => `${r} has no window`],
  merged: [
    /^Is part of (.+) really a bedroom or study\?$/,
    (r) => `Hidden room in ${r}?`,
  ],
};

export function shortTitle(fix: Fix) {
  const kind = fix.id.split("-")[0];
  if (kind === "privacy") {
    const unseen = /^You can't see into (.+) from the living room$/.exec(
      fix.title,
    );
    if (unseen) return `${unseen[1]} is out of view`;
    const seen = / can see into (.+)$/.exec(fix.title);
    return seen ? `${seen[1]} can be seen into` : fix.title;
  }
  const line = LINES[kind];
  const room = line?.[0].exec(fix.title)?.[1];
  return room ? line[1](room) : fix.title;
}

/** The button's few words; null when there's nothing to press. */
export function shortAction({ action }: Fix) {
  if (!action) return null;
  if (action.kind === "open-window") return "Open window";
  if (action.kind === "fan") return "Suggest fan";
  if (action.kind === "boundary" && !action.then) return "Mark it";
  return action.kind === "ideas" && action.knockDown ? "Show me" : "Try this";
}
