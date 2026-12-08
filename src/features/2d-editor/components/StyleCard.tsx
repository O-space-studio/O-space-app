"use client";

import Link from "next/link";
import { useState, useTransition, type Dispatch } from "react";
import { useJourney } from "@/lib/journey";
import { FLOORS, LOOKS, SOFAS } from "@/lib/looks";
import { Button } from "@/lib/ui/button";
import { furnish } from "../furnish";
import { applyLook } from "../ops";
import { roomSeed, type describeFound, type Rooms } from "../rooms";
import type { RoomInfo } from "../roomTypes";
import { generateStyle } from "../server/style";
import type { Action } from "../state";
import { faceRoles, roomBrief, type StyleRequest } from "../style";
import type { Doc } from "../types";

type AnalysisRooms = ReturnType<typeof describeFound>["analysis"];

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

/**
 * Furnish & style my rooms: the quiz's look goes on the walls, each room gets
 * what it's missing for its type, and every piece is coloured to suit the look
 * and its room. The user's own pieces, floor and sofa stay as they are.
 */
export function StyleCard({
  dispatch,
  doc,
  found,
  of,
  analysis,
}: {
  dispatch: Dispatch<Action>;
  doc: Doc;
  /** The 3D view's rooms, what each is for, and the rooms walking routes use. */
  found: Rooms | null;
  of: readonly (RoomInfo | null)[];
  analysis: AnalysisRooms | null;
}) {
  const journey = useJourney();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const look = LOOKS.find((l) => l.id === journey.look);
  if (!look) {
    return (
      <div className="mb-4 rounded-xl border bg-card p-3">
        <h3 className="mb-1 text-h4">Furnish &amp; style my rooms</h3>
        <p className="text-sm text-muted-foreground">
          Take the quiz first, and we&apos;ll furnish and style your rooms
          around the look it picks.{" "}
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

  const floor = journey.quiz.floor ?? "none";
  const sofa = journey.quiz.sofa ?? "none";

  const style = () =>
    start(async () => {
      setError(null);
      const rooms = roomBrief(doc, found, of);
      const req: StyleRequest = {
        quiz: {
          lookId: look.id,
          floor,
          sofa,
          liked: journey.quiz.liked
            .filter((id) => LOOKS.some((l) => l.id === id))
            .slice(0, 3),
        },
        rooms,
      };
      const r = await generateStyle(req);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      // Place what the model chose for each room (rooms are by position in
      // the brief; the layout code needs the 3D view's room index).
      const { added, tight } = furnish(
        doc,
        found,
        of,
        analysis,
        r.style.add.flatMap((p) => {
          const i = rooms[p.room]?.room ?? -1;
          return i >= 0 ? [{ ...p, room: i }] : [];
        }),
      );
      // A point inside each room, to save its floor and paint against.
      const seed = (room: number) => {
        const i = rooms[room]?.room ?? -1;
        return found && i >= 0 ? roomSeed(doc, found, i) : null;
      };
      const roomFloors = r.style.roomFloors.flatMap(({ room, floor }) => {
        const point = seed(room);
        return point ? [{ point, floor }] : [];
      });
      const roomPaints = r.style.roomPaints.flatMap(({ room, color }) => {
        const point = seed(room);
        return point ? [{ point, color }] : [];
      });
      dispatch({
        type: "apply-style",
        lookId: r.style.lookId,
        wallPaint: r.style.wallPaint,
        floor: r.style.floor,
        roomFloors,
        faceRoles: faceRoles(doc, found, rooms, r.style),
        roomPaints,
        add: added,
        pieces: r.style.pieces,
      });
      setOutcome({
        name: r.style.name,
        why: r.style.why,
        added: added.length,
        recoloured: r.style.pieces.length,
        tight: tight.map(
          (t) => `No room for a ${t.pieces.join(" or ")} in ${t.room}.`,
        ),
        walls: applyLook(doc, look).ok
          ? null
          : `Your walls are painted to suit. Draw your O.space walls in the Editor to put ${look.name} panels on them.`,
        fallback: r.source === "fallback",
      });
    });

  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

  return (
    <div className="mb-4 rounded-xl border bg-card p-3">
      <h3 className="mb-1 text-h4">Furnish &amp; style my rooms</h3>
      <p className="mb-2.5 text-sm text-muted-foreground">
        {look.name} on your walls, on your{" "}
        {floor === "none"
          ? "floor of our choosing"
          : `${FLOORS[floor].name.toLowerCase()} floor`}
        {sofa === "none"
          ? ""
          : ` with your ${SOFAS[sofa].name.toLowerCase()} sofa`}
        . We&apos;ll add what each room is missing for its type and colour
        everything to suit, keeping the pieces you placed.
      </p>
      <Button type="button" onClick={style} disabled={pending}>
        {pending ? "Furnishing…" : "Furnish & style my rooms"}
      </Button>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      {outcome && !pending && (
        <div className="mt-2 text-sm text-muted-foreground" aria-live="polite">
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
            .{outcome.added > 0 && " Undo takes it all off."}
          </p>
          {outcome.walls && <p className="mt-1">{outcome.walls}</p>}
          {outcome.tight.map((t) => (
            <p key={t} className="mt-1">
              {t}
            </p>
          ))}
          {outcome.fallback && (
            <p className="mt-1">
              AI styling is unavailable right now, so the colours follow your
              look&apos;s tone.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
