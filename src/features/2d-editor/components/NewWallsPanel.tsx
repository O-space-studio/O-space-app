"use client";

import { Button } from "@/lib/ui/button";

/**
 * Walls' rooms panel while nothing is selected: naming rooms and their
 * boundaries. Rooms are named on the plan (`RoomCard`).
 */
export function NewWallsPanel({
  dividers,
  drawing,
  unchecked,
  onCheckNext,
}: {
  dividers: number;
  drawing: boolean;
  /** Rooms whose type we only guessed. */
  unchecked: number;
  onCheckNext: () => void;
}) {
  return (
    <section
      id="rooms-panel"
      className="flex flex-col gap-1.5 text-sm"
      aria-label="Rooms"
    >
      <h3 className="text-h4">Rooms</h3>
      {drawing && <DividerExplainer />}
      <p className="text-sm text-muted-foreground">
        {unchecked > 0
          ? `${unchecked} ${unchecked === 1 ? "room" : "rooms"} to check. We guessed what ${unchecked === 1 ? "it is" : "they are"}: click each one marked ? to confirm it.`
          : "Click a room on the plan to change what it is."}
      </p>
      {unchecked > 0 && (
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={onCheckNext}
        >
          Check next room
        </Button>
      )}
      <p className="text-sm text-muted-foreground">
        Drag a set of furniture to move it. Delete removes it.
      </p>
      {dividers > 0 && !drawing && (
        <p className="text-sm text-muted-foreground">
          Click a zone divider on the plan to delete it.
        </p>
      )}
    </section>
  );
}

/**
 * What a zone divider is, while one is being drawn: testers took it for a way
 * to outline a whole room. One open space, split in two.
 */
function DividerExplainer() {
  return (
    <div className="mb-1 flex flex-col gap-2 rounded-lg bg-muted p-3">
      <svg
        viewBox="0 0 120 56"
        aria-hidden="true"
        className="h-14 w-full text-muted-foreground"
      >
        <rect
          x="2"
          y="2"
          width="116"
          height="52"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        {/* The divider's own dashed violet, as on the plan and its key. */}
        <path
          d="M64 2v52"
          strokeWidth="2"
          strokeDasharray="5 3"
          className="stroke-violet-500"
        />
        <text
          x="33"
          y="32"
          textAnchor="middle"
          fontSize="10"
          fill="currentColor"
        >
          Kitchen
        </text>
        <text
          x="91"
          y="32"
          textAnchor="middle"
          fontSize="10"
          fill="currentColor"
        >
          Living
        </text>
      </svg>
      <p className="text-sm text-muted-foreground">
        Splits one open space into two rooms. Draw across the floor where one
        ends and the next begins. No need to draw around a room: its walls
        already do that.
      </p>
    </div>
  );
}
