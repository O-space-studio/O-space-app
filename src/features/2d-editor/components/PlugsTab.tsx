"use client";

import { Trash2 } from "lucide-react";
import type { Dispatch } from "react";
import { packTracks } from "@/lib/power-track";
import type { Socket } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";
import { SOCKET_ICON } from "./icons";

export const SOCKET_NAMES = {
  "3-pin": "3-pin 13A",
  usb: "USB A+C 21W",
} as const;

/**
 * Sockets on the power track. Pick a kind, then click a wall face in the 3D
 * view. Drag a placed one to move it along the walls, or remove it here.
 */
export function PlugsTab({
  doc,
  picked,
  placing,
  onPlacing,
  onPick,
  dispatch,
}: {
  doc: Doc;
  picked: Picked;
  placing: Socket["type"] | null;
  onPlacing: (type: Socket["type"] | null) => void;
  onPick: (picked: Picked) => void;
  dispatch: Dispatch<Action>;
}) {
  const sockets = doc.sockets ?? [];
  const tracks = doc.scale
    ? packTracks(sockets, doc.scale.metresPerUnit).length
    : 0;
  const remove = (id: string) => {
    dispatch({ type: "delete-socket", id });
    if (picked?.kind === "socket" && picked.id === id) onPick(null);
  };
  return (
    <>
      <h3 className="mb-2.5 text-[17px] font-semibold">Plugs</h3>
      <p className="mb-3 text-[13px] text-muted-foreground">
        {placing
          ? `Now click a wall to place a ${SOCKET_NAMES[placing]} socket.`
          : "Tap a kind, then tap a wall to place it."}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-2">
        {(Object.keys(SOCKET_NAMES) as Socket["type"][]).map((type) => {
          const Icon = SOCKET_ICON[type];
          return (
            <button
              key={type}
              type="button"
              aria-pressed={placing === type}
              onClick={() => onPlacing(placing === type ? null : type)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border bg-card px-3 py-3 text-center text-sm",
                placing === type && "border-2 border-primary",
              )}
            >
              <Icon className="size-6" aria-hidden="true" />
              {SOCKET_NAMES[type]}
              <small className="text-muted-foreground">
                {sockets.filter((s) => s.type === type).length} placed
              </small>
            </button>
          );
        })}
      </div>

      <p className="mb-2 text-xs font-medium text-muted-foreground">
        On your walls · {sockets.length}
      </p>
      {sockets.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          None yet. While you are on this tab, placed sockets show with a green
          pad on the wall to make them easy to find.
        </p>
      )}
      {sockets.map((s) => {
        const Icon = SOCKET_ICON[s.type];
        const on = picked?.kind === "socket" && picked.id === s.id;
        return (
          <div
            key={s.id}
            className={cn(
              "mb-2 flex items-center gap-2 rounded-xl border bg-card py-1.5 pr-1.5 pl-3.5",
              on && "border-2 border-primary",
            )}
          >
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick({ kind: "socket", id: s.id })}
              className="flex flex-1 items-center gap-2.5 text-left"
            >
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span>
                {SOCKET_NAMES[s.type]}
                <small className="block text-muted-foreground">
                  {Math.round(s.heightM * 100)} cm up, {s.facing}-facing wall
                </small>
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${SOCKET_NAMES[s.type]} socket`}
              onClick={() => remove(s.id)}
            >
              <Trash2 />
            </Button>
          </div>
        );
      })}
      <p className="mt-3 text-[13px] text-muted-foreground">
        Drag a placed socket in the 3D view to move it along the walls.
        {sockets.length
          ? ` Sockets clip into 600mm power tracks: ${tracks} ${tracks === 1 ? "track" : "tracks"} so far. Sockets on the same wall, at about the same height and within 600mm of each other share one.`
          : " Sockets clip into a 600mm power track, which is added when you place the first one."}
      </p>
    </>
  );
}
