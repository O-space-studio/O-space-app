"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type Dispatch,
} from "react";
import { updateJourney, useJourney } from "@/lib/journey";
import { LOOKS, type Look } from "@/lib/looks";
import { rank } from "@/lib/rank";
import { Button } from "@/lib/ui/button";
import { Spinner } from "@/lib/ui/link-pending";
import { cn } from "@/lib/utils";
import { furnish } from "../furnish";
import { applyLook } from "../ops";
import { roomSeed, type describeFound, type Rooms } from "../rooms";
import type { RoomInfo } from "../roomTypes";
import { materialById } from "../schema";
import { generateStyle } from "../server/style";
import type { Action } from "../state";
import {
  faceRoles,
  roomBrief,
  type RoomBrief,
  type Style,
  type StyleRequest,
} from "../style";
import type { Doc } from "../types";
import type { Furniture } from "@/lib/schema";

type AnalysisRooms = ReturnType<typeof describeFound>["analysis"];

/** One look styled by the AI, for the rooms it was asked about. */
interface Idea {
  style: Style;
  fallback: boolean;
}

/** Ideas for the three looks, made for one set of rooms. */
interface Ideas {
  found: Rooms | null;
  rooms: RoomBrief[];
  byLook: Record<string, Idea>;
}

interface Outcome {
  name: string;
  why: string;
  added: number;
  recoloured: number;
  tight: string[];
  /** When there are no O.space walls for the look to go on. */
  walls: string | null;
  fallback: boolean;
}

/** A starting look: its three finishes side by side. */
function Swatches({ ids }: { ids: string[] }) {
  return (
    <span className="m-1.5 mb-2 flex h-12 overflow-hidden rounded-lg ring-1 ring-foreground/5">
      {ids.map((id) => {
        const m = materialById.get(id);
        return (
          <span
            key={id}
            className="relative flex-1"
            style={{ backgroundColor: m?.color }}
          >
            {m && (
              <Image
                src={`/${m.swatch}`}
                alt=""
                fill
                sizes="40px"
                className="object-cover"
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * AI suggestions: the quiz's three looks, each styled for the whole home by
 * the AI (finishes on the O.space walls by room, paint, floors, furniture and
 * colours). Applying any look styles all three at once, so the others then
 * apply straight away; applying one swaps out the one before. "Finishes
 * only" puts just the look on the O.space walls, without the AI.
 */
export function IdeasTab({
  dispatch,
  doc,
  found,
  of,
  analysis,
  onBusy,
}: {
  dispatch: Dispatch<Action>;
  doc: Doc;
  /** The 3D view's rooms, what each is for, and the rooms walking routes use. */
  found: Rooms | null;
  of: readonly (RoomInfo | null)[];
  analysis: AnalysisRooms | null;
  /** While the AI is styling, so the 3D view can say so. */
  onBusy: (busy: boolean) => void;
}) {
  const journey = useJourney();
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  /** The pieces the last applied idea added, to swap out for the next one. */
  const [added, setAdded] = useState<Furniture[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** The look being styled, whose button shows the wait. */
  const [styling, setStyling] = useState<string | null>(null);
  // The plan as it is now, for when the AI answers: it may have changed.
  const latest = useRef({ doc, found });
  useEffect(() => {
    latest.current = { doc, found };
  });
  useEffect(() => {
    onBusy(pending);
    return () => onBusy(false);
  }, [pending, onBusy]);

  if (!LOOKS.some((l) => l.id === journey.look)) {
    return (
      <div className="rounded-xl border bg-card p-3">
        <h3 className="mb-1 text-h4">AI suggestions</h3>
        <p className="text-sm text-muted-foreground">
          Take the quiz first, and we&apos;ll style your home around the three
          looks it picks.{" "}
          <Link
            href="/quiz"
            className="text-primary underline-offset-4 hover:underline"
          >
            Take the quiz
          </Link>
        </p>
      </div>
    );
  }

  const picks = rank(journey.quiz);
  // Ideas are for the rooms they were made for; changed walls need new ones.
  const current = ideas?.found === found ? ideas : null;

  /** Style all three looks for the rooms as they are, then apply `look`. */
  const generate = (look: Look) => {
    // Outside the transition, so the button says so straight away.
    setStyling(look.id);
    start(async () => {
      setError(null);
      setOutcome(null);
      const rooms = roomBrief(doc, found, of);
      const quiz = {
        floor: journey.quiz.floor ?? "none",
        sofa: journey.quiz.sofa ?? "none",
        liked: journey.quiz.liked
          .filter((id) => LOOKS.some((l) => l.id === id))
          .slice(0, 3),
      } as const;
      let results: Awaited<ReturnType<typeof generateStyle>>[];
      try {
        results = await Promise.all(
          picks.map((pick) => {
            const req: StyleRequest = {
              quiz: { lookId: pick.id, ...quiz },
              rooms,
            };
            return generateStyle(req);
          }),
        );
      } catch {
        // Offline, or the server didn't answer: let them try again.
        setError(
          "Couldn't reach the stylist. Check your connection and try again.",
        );
        return;
      }
      const byLook: Record<string, Idea> = {};
      results.forEach((r, i) => {
        if (r.ok) {
          byLook[picks[i].id] = {
            style: r.style,
            fallback: r.source === "fallback",
          };
        }
      });
      if (Object.keys(byLook).length === 0) {
        setError(
          results.find((r) => !r.ok)?.error ??
            "Something went wrong. Try again.",
        );
        return;
      }
      setIdeas({ found, rooms, byLook });
      // Walls changed while it was styling: these rooms aren't the plan's now.
      if (latest.current.found !== found) {
        setError("Your rooms changed while styling. Apply again.");
        return;
      }
      const idea = byLook[look.id];
      if (idea) apply(look, idea, rooms);
      else setError(`${look.name} couldn't be styled. Try again.`);
    });
  };

  const choose = (look: Look) =>
    updateJourney((j) => ({ ...j, look: look.id }));

  const apply = (look: Look, idea: Idea, rooms: RoomBrief[]) => {
    const { style } = idea;
    const { doc, found } = latest.current;
    // Only the last idea's pieces still where it put them: any the user has
    // moved are theirs now, and an id reused after an undo isn't the idea's.
    const replaces = added
      .filter((a) =>
        (doc.furniture ?? []).some(
          (f) =>
            f.id === a.id && f.type === a.type && f.x === a.x && f.y === a.y,
        ),
      )
      .map((a) => a.id);
    const base = {
      ...doc,
      furniture: (doc.furniture ?? []).filter((f) => !replaces.includes(f.id)),
    };
    // Rooms are by position in the brief; the layout code needs the 3D
    // view's room index.
    const placed = furnish(
      base,
      found,
      of,
      analysis,
      style.add.flatMap((p) => {
        const i = rooms[p.room]?.room ?? -1;
        return i >= 0 ? [{ ...p, room: i }] : [];
      }),
    );
    const seed = (room: number) => {
      const i = rooms[room]?.room ?? -1;
      return found && i >= 0 ? roomSeed(doc, found, i) : null;
    };
    dispatch({
      type: "apply-style",
      lookId: style.lookId,
      wallPaint: style.wallPaint,
      floor: style.floor,
      roomFloors: style.roomFloors.flatMap(({ room, floor }) => {
        const point = seed(room);
        return point ? [{ point, floor }] : [];
      }),
      faceRoles: faceRoles(doc, found, rooms, style),
      roomPaints: style.roomPaints.flatMap(({ room, color }) => {
        const point = seed(room);
        return point ? [{ point, color }] : [];
      }),
      add: placed.added,
      pieces: style.pieces,
      replaces,
    });
    choose(look);
    setAdded(placed.added);
    setOutcome({
      name: style.name,
      why: style.why,
      added: placed.added.length,
      recoloured: style.pieces.length,
      tight: placed.tight.map(
        (t) => `No room for a ${t.pieces.join(" or ")} in ${t.room}.`,
      ),
      walls: applyLook(doc, look).ok
        ? null
        : `Your walls are painted to suit. Draw your O.space walls in the Editor to put ${look.name} panels on them.`,
      fallback: idea.fallback,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="mb-1 text-h4">AI suggestions</h3>
        <p className="mb-2.5 text-sm text-muted-foreground">
          Your three looks from the quiz, each styled for your whole home:
          finishes on your O.space walls to suit each room, wall paint, floors,
          and the furniture each room is missing. Your own pieces stay. Apply
          one to see it; the first takes a moment while all three are styled.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>

      <ul aria-label="Your looks" className="flex flex-col gap-2">
        {picks.map((look) => {
          const on = journey.look === look.id;
          const idea = current?.byLook[look.id];
          const paints = [
            ...new Set(idea?.style.roomPaints.map((p) => p.color) ?? []),
          ].slice(0, 5);
          return (
            <li
              key={look.id}
              className={cn(
                "rounded-xl border bg-muted/50 pb-2",
                on
                  ? "border-primary ring-1 ring-primary"
                  : "border-transparent",
              )}
            >
              <Swatches ids={[look.main, look.highlight, look.accent]} />
              <div className="px-2.5">
                <p className="flex items-center gap-2 text-sm">
                  <b className="font-medium">{look.name}</b>
                  {on && (
                    <span className="text-xs text-muted-foreground">
                      ✓ On your walls
                    </span>
                  )}
                </p>
                {idea && (
                  <>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {idea.style.why}
                    </p>
                    {paints.length > 0 && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        Paint
                        {paints.map((c) => (
                          <span
                            key={c}
                            title={c}
                            className="size-4 rounded-full ring-1 ring-foreground/10"
                            // A paint colour from the AI: data, not a theme colour.
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </p>
                    )}
                  </>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      idea && current
                        ? apply(look, idea, current.rooms)
                        : generate(look)
                    }
                  >
                    {pending && styling === look.id ? (
                      <>
                        Styling your home… <Spinner />
                      </>
                    ) : (
                      "Apply"
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      dispatch({ type: "apply-look", lookId: look.id });
                      choose(look);
                    }}
                  >
                    Finishes only
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {outcome && !pending && (
        <div className="text-sm text-muted-foreground" aria-live="polite">
          <p>
            <b className="font-medium text-foreground">{outcome.name}</b>
            {" · "}
            {outcome.why}
          </p>
          <p className="mt-1">
            {outcome.added > 0
              ? `Added ${count(outcome.added, "piece")}`
              : "Nothing to add: every room has what it needs"}
            {outcome.recoloured > 0 &&
              `, recoloured ${count(outcome.recoloured, "piece")}`}
            . Undo takes it all off.
          </p>
          {outcome.walls && <p className="mt-1">{outcome.walls}</p>}
          {outcome.tight.map((t) => (
            <p key={t} className="mt-1">
              {t}
            </p>
          ))}
          {outcome.fallback && (
            <p className="mt-1">
              AI styling is unavailable right now, so this look follows its tone
              instead.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
