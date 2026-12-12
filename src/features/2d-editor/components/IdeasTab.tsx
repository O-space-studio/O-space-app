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
import { ReplaceFinishesDialog } from "./ReplaceFinishesDialog";
import {
  makeIdeas,
  styleAction,
  type AnalysisRooms,
  type Idea,
  type Ideas,
} from "../ideas";
import {
  applyLook,
  finishedLookFaces,
  roleFromPlaces,
  surfaceSig,
} from "../ops";
import type { Rooms } from "../rooms";
import type { RoomInfo } from "../roomTypes";
import { materialById } from "../schema";
import type { Action } from "../state";
import type { RoomBrief } from "../style";
import type { Doc } from "../types";
import type { Furniture } from "@/lib/schema";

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
  ideas,
  onIdeas,
  added,
  onAdded,
  applied,
  onApplied,
  onSeeWalls,
  onBusy,
}: {
  dispatch: Dispatch<Action>;
  doc: Doc;
  /** The 3D view's rooms, what each is for, and the rooms walking routes use. */
  found: Rooms | null;
  of: readonly (RoomInfo | null)[];
  analysis: AnalysisRooms | null;
  /** The looks styled so far, kept while other tabs are open. */
  ideas: Ideas | null;
  onIdeas: (ideas: Ideas) => void;
  /** The pieces the last applied idea added, to swap out for the next one. */
  added: Furniture[];
  onAdded: (added: Furniture[]) => void;
  /**
   * The wall finishes the last look left, as `surfaceSig` says: while the
   * walls still match, nothing of the user's is about to be replaced.
   */
  applied: string | null;
  onApplied: (sig: string | null) => void;
  /** Opens the Walls tab on this look's finishes, applying nothing. */
  onSeeWalls: (lookId: string) => void;
  /** While the AI is styling, so the 3D view can say so. */
  onBusy: (busy: boolean) => void;
}) {
  const journey = useJourney();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** The look being styled, whose button shows the wait. */
  const [styling, setStyling] = useState<string | null>(null);
  /** A look waiting on the answer to "Replace your wall finishes?". */
  const [asking, setAsking] = useState<{ look: Look; go: () => void } | null>(
    null,
  );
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
      let made: Awaited<ReturnType<typeof makeIdeas>>;
      try {
        made = await makeIdeas(doc, found, of, journey.quiz, picks);
      } catch {
        // Offline, or the server didn't answer: let them try again.
        setError(
          "Couldn't reach the stylist. Check your connection and try again.",
        );
        return;
      }
      if ("error" in made) {
        setError(made.error);
        return;
      }
      onIdeas(made);
      // Walls changed while it was styling: these rooms aren't the plan's now.
      if (latest.current.found !== found) {
        setError("Your rooms changed while styling. Apply again.");
        return;
      }
      const idea = made.byLook[look.id];
      if (idea) apply(look, idea, made.rooms);
      else setError(`${look.name} couldn't be styled. Try again.`);
    });
  };

  const choose = (look: Look) =>
    updateJourney((j) => ({ ...j, look: look.id }));

  /**
   * Runs `go`, first asking if it would replace finishes the user put on
   * the walls (not ones the last look left there).
   */
  const unlessFinished = (look: Look, go: () => void) => {
    if (finishedLookFaces(doc) > 0 && surfaceSig(doc) !== applied) {
      setAsking({ look, go });
    } else go();
  };

  const apply = (look: Look, idea: Idea, rooms: RoomBrief[]) => {
    const { style } = idea;
    const { doc, found } = latest.current;
    const { action, placed } = styleAction(
      idea,
      rooms,
      doc,
      found,
      of,
      analysis,
      added,
    );
    dispatch(action);
    choose(look);
    onAdded(placed.added);
    const painted = applyLook(doc, look, roleFromPlaces(action.faceRoles));
    onApplied(painted.ok ? surfaceSig(painted.doc) : null);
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
                "rounded-xl border bg-card pb-2",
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
                      unlessFinished(look, () =>
                        idea && current
                          ? apply(look, idea, current.rooms)
                          : generate(look),
                      )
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
                    onClick={() =>
                      unlessFinished(look, () => {
                        dispatch({ type: "apply-look", lookId: look.id });
                        choose(look);
                        const painted = applyLook(doc, look);
                        onApplied(painted.ok ? surfaceSig(painted.doc) : null);
                      })
                    }
                  >
                    Finishes only
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => onSeeWalls(look.id)}
                  >
                    See walls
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
      <ReplaceFinishesDialog
        look={asking?.look.name ?? null}
        faces={finishedLookFaces(doc)}
        onCancel={() => setAsking(null)}
        onReplace={() => {
          asking?.go();
          setAsking(null);
        }}
      />
    </div>
  );
}
