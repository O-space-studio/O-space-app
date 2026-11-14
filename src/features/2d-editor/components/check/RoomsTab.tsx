"use client";

import { Button } from "@/lib/ui/button";
import { Separator } from "@/lib/ui/separator";
import { cn } from "@/lib/utils";
import type { RoomScore } from "../../analysis";
import {
  ROOM_LABEL,
  ROOM_TYPES,
  VISIBILITY_LABEL,
  VISIBILITY_LEVELS,
  type RoomInfo,
  type RoomTag,
} from "../../roomTypes";

/** How a room compares with how private it should be: close enough, too exposed, or could be more open. */
export function visibilityStatus(s: RoomScore): "ok" | "more" | "less" | null {
  if (s.exposure === null || s.target === null) return null;
  const off = s.exposure - s.target;
  return Math.abs(off) <= 0.2 ? "ok" : off > 0 ? "less" : "more";
}

/** The room's privacy in a few words, for the list. */
function privacyNote(s: RoomScore | undefined, info: RoomInfo) {
  if (info.type === "living") return { text: "Main living space", tone: "" };
  if (info.type === "storage") return { text: "Storage", tone: "" };
  if (info.type === "corridor") return { text: "Walkway", tone: "" };
  if (!s) return { text: "…", tone: "" };
  const status = visibilityStatus(s);
  if (status === "ok") {
    return { text: "✓ As private as you want", tone: "text-emerald-700" };
  }
  if (status === "less") {
    return {
      text: `⚠ Visitors can see in (${Math.round((s.exposure ?? 0) * 100)} %)`,
      tone: "text-amber-700",
    };
  }
  if (status === "more") {
    return { text: "↑ Could be more open", tone: "text-sky-700" };
  }
  return { text: "", tone: "" };
}

/**
 * The rooms as people know them: what each is for and whether it's as
 * private as wanted. A room the plan merged with another can be marked off
 * with a boundary, and the flat's own walls corrected if the plan was read
 * wrong.
 */
export function RoomsTab({
  infos,
  scores,
  selected,
  onSelect,
  onChange,
  dividers,
  drawing,
  onSplit,
  onRemoveDivider,
  onFixWalls,
}: {
  infos: RoomInfo[];
  scores: RoomScore[] | null;
  selected: number | null;
  onSelect: (room: number | null) => void;
  onChange: (
    room: number,
    change: Partial<Pick<RoomTag, "type" | "visibility">>,
  ) => void;
  dividers: number;
  drawing: boolean;
  onSplit: () => void;
  onRemoveDivider: (index: number) => void;
  onFixWalls: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted-foreground">
        Click a room to say what it&rsquo;s for and how private it should be.
        Grey stripes on the plan are walkways we keep clear.
      </p>
      <ul className="flex flex-col">
        {infos.map((info) => {
          const s = scores?.[info.room];
          const note = privacyNote(s, info);
          const open = selected === info.room;
          return (
            <li key={info.room} className="flex flex-col">
              <button
                type="button"
                aria-expanded={open}
                className={cn(
                  "flex items-baseline gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-muted",
                  open && "bg-muted",
                )}
                onClick={() => onSelect(open ? null : info.room)}
              >
                <span className="font-medium">{info.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {s ? `${s.areaM2.toFixed(1)} m²` : ""}
                </span>
                <span className={cn("ml-auto text-xs", note.tone)}>
                  {note.text}
                </span>
              </button>
              {open && (
                <div className="mt-1 mb-2 flex flex-col gap-2 rounded-lg border p-2">
                  <span className="text-muted-foreground">
                    What is this room?
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {ROOM_TYPES.map((t) => (
                      <Button
                        key={t}
                        size="sm"
                        variant={info.type === t ? "secondary" : "outline"}
                        aria-pressed={info.type === t}
                        onClick={() => onChange(info.room, { type: t })}
                      >
                        {t === "other" ? "Other" : ROOM_LABEL[t]}
                      </Button>
                    ))}
                  </div>
                  {!["living", "storage", "corridor"].includes(info.type) && (
                    <>
                      <span className="text-muted-foreground">
                        How private should it be?
                      </span>
                      <div className="flex flex-col gap-1">
                        {VISIBILITY_LEVELS.map((v) => (
                          <Button
                            key={v}
                            size="sm"
                            className="justify-start"
                            variant={
                              info.visibility === v ? "secondary" : "ghost"
                            }
                            aria-pressed={info.visibility === v}
                            onClick={() =>
                              onChange(info.room, { visibility: v })
                            }
                          >
                            {VISIBILITY_LABEL[v]}
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Pick &ldquo;Open to the living room&rdquo; to keep an
                        eye on kids.
                      </p>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Separator />
      <section className="flex flex-col gap-1.5">
        <h3 className="font-medium">Missing a room?</h3>
        <p className="text-xs text-muted-foreground">
          {drawing
            ? "Click where the room starts, then where it ends. Esc cancels."
            : "If two spaces show as one (like a bedroom or kitchen open to the living room), draw a line across the opening. It only marks the room; it isn’t a wall."}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={drawing ? "secondary" : "outline"}
            aria-pressed={drawing}
            onClick={onSplit}
          >
            {drawing ? "Cancel" : "Draw a room boundary"}
          </Button>
          {Array.from({ length: dividers }, (_, i) => (
            <Button
              key={i}
              size="sm"
              variant="ghost"
              aria-label={`Remove boundary ${i + 1}`}
              onClick={() => onRemoveDivider(i)}
            >
              Boundary {i + 1} ✕
            </Button>
          ))}
        </div>
      </section>

      <Separator />
      <section className="flex flex-col gap-1.5">
        <h3 className="font-medium">Plan read wrong?</h3>
        <p className="text-xs text-muted-foreground">
          If one of the flat&rsquo;s own walls, doors or windows is in the wrong
          place, you can correct it. Your panel walls stay as they are.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={onFixWalls}
        >
          Fix the flat&rsquo;s walls
        </Button>
      </section>
    </div>
  );
}
