"use client";

import type { Dispatch } from "react";
import type { Socket } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

export const SOCKET_NAMES = {
  "3-pin": "3-pin 13A",
  usb: "USB A+C 21W",
} as const;

/**
 * Sockets on the power track. Pick a kind, then click a wall face in the 3D
 * view; click a placed one to take it off again. They are priced in the buy
 * step.
 */
export function PlugsTab({
  doc,
  picked,
  placing,
  onPlacing,
  dispatch,
  onRemoved,
}: {
  doc: Doc;
  picked: Picked;
  placing: Socket["type"] | null;
  onPlacing: (type: Socket["type"] | null) => void;
  dispatch: Dispatch<Action>;
  onRemoved: () => void;
}) {
  const sockets = doc.sockets ?? [];
  const chosen =
    picked?.kind === "socket"
      ? sockets.find((s) => s.id === picked.id)
      : undefined;
  return (
    <>
      <h3 className="mb-2.5 text-[17px] font-semibold">Plugs</h3>
      <p className="mb-3 text-[13px] text-muted-foreground">
        {placing
          ? `Now click a wall to place a ${SOCKET_NAMES[placing]} socket.`
          : "Tap one, then tap a wall. Tap a placed socket to select it."}
      </p>
      {(Object.keys(SOCKET_NAMES) as Socket["type"][]).map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={placing === type}
          onClick={() => onPlacing(placing === type ? null : type)}
          className={cn(
            "mb-2 flex w-full items-center justify-between gap-2.5 rounded-xl border bg-card px-3.5 py-3 text-left",
            placing === type && "border-2 border-ring",
          )}
        >
          <span>
            {SOCKET_NAMES[type]}
            <small className="block text-muted-foreground">
              {sockets.filter((s) => s.type === type).length} placed
            </small>
          </span>
          <span aria-hidden="true">⏚</span>
        </button>
      ))}
      {chosen && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            dispatch({ type: "delete-socket", id: chosen.id });
            onRemoved();
          }}
        >
          Remove this {SOCKET_NAMES[chosen.type]} socket
        </Button>
      )}
      <p className="mt-3 text-[13px] text-muted-foreground">
        {sockets.length
          ? "Sockets share one 600mm power track, which is added to your price."
          : "Sockets need a 600mm power track, which is added to your price when you place the first one."}
      </p>
    </>
  );
}
