"use client";

import type { Dispatch } from "react";
import type { Socket } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

export const SOCKET_NAMES = {
  "3-pin": "3-pin 13A",
  usb: "USB A+C 21W",
} as const;

/**
 * Choose sockets for the walls, only in the 3D view. Pick a kind, then click
 * a wall face to put one there; click a placed socket to remove it. They are
 * priced in the buy step.
 */
export function SocketCard({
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
    <Card size="sm">
      <CardHeader>
        <CardTitle>Sockets</CardTitle>
        <CardDescription>
          {placing
            ? `Click a wall to place a ${SOCKET_NAMES[placing]} socket.`
            : sockets.length
              ? `${sockets.length} placed. Sockets share a 600 mm power track.`
              : "Choose a kind, then click a wall where you want it."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {(Object.keys(SOCKET_NAMES) as Socket["type"][]).map((type) => (
          <Button
            key={type}
            variant={placing === type ? "secondary" : "outline"}
            size="sm"
            aria-pressed={placing === type}
            onClick={() => onPlacing(placing === type ? null : type)}
          >
            {SOCKET_NAMES[type]} ·{" "}
            {sockets.filter((s) => s.type === type).length} placed
          </Button>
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
            Remove {SOCKET_NAMES[chosen.type]} socket
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
