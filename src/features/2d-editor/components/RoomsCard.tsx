"use client";

import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { cn } from "@/lib/utils";
import type { RoomScore } from "../analysis";
import {
  ROOM_LABEL,
  ROOM_TYPES,
  VISIBILITY,
  VISIBILITY_LABEL,
  VISIBILITY_LEVELS,
  type RoomInfo,
  type RoomTag,
} from "../roomTypes";

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** How a room compares with how visible it should be: close enough, or which way it's off. */
export function visibilityStatus(s: RoomScore): "ok" | "more" | "less" | null {
  if (s.exposure === null || s.target === null) return null;
  const off = s.exposure - s.target;
  return Math.abs(off) <= 0.2 ? "ok" : off > 0 ? "less" : "more";
}

const STATUS_TEXT = {
  ok: "as wanted",
  more: "wants to be more visible",
  less: "wants to be more hidden",
} as const;

/**
 * Every room with what it's for and how visible it is from the living area,
 * against what's wanted. The selected room's type and visibility can be
 * changed here; that's how a study can be kept in full view for the kids.
 */
export function RoomsCard({
  infos,
  scores,
  selected,
  onSelect,
  onChange,
  dividers,
  drawing,
  onSplit,
  onRemoveDivider,
}: {
  infos: RoomInfo[];
  scores: RoomScore[] | null;
  selected: number | null;
  onSelect: (room: number | null) => void;
  onChange: (
    room: number,
    change: Partial<Pick<RoomTag, "type" | "visibility">>,
  ) => void;
  /** How many room dividers there are, and whether one is being drawn. */
  dividers: number;
  drawing: boolean;
  onSplit: () => void;
  onRemoveDivider: (index: number) => void;
}) {
  const room = selected === null ? null : infos[selected];
  const score = selected === null ? null : scores?.[selected];
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Rooms</CardTitle>
        <CardDescription>
          How much of each room can be seen from the front door and living room,
          against how much you want.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <table className="w-full text-right tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="text-left font-normal">Room</th>
              <th className="font-normal">Floor</th>
              <th className="font-normal">Wanted</th>
              <th className="font-normal">Seen</th>
            </tr>
          </thead>
          <tbody>
            {infos.map((info) => {
              const s = scores?.[info.room];
              const status = s ? visibilityStatus(s) : null;
              return (
                <tr
                  key={info.room}
                  className={cn(
                    "cursor-pointer hover:bg-muted",
                    selected === info.room && "bg-muted",
                  )}
                  onClick={() =>
                    onSelect(selected === info.room ? null : info.room)
                  }
                >
                  <td className="text-left">{info.name}</td>
                  <td>{s ? `${s.areaM2.toFixed(1)} m²` : "…"}</td>
                  <td>
                    {info.type === "living"
                      ? "—"
                      : VISIBILITY_LABEL[info.visibility]}
                  </td>
                  <td>
                    {s?.exposure == null ? "—" : pct(s.exposure)}
                    {status === "ok"
                      ? " ✓"
                      : status === "more"
                        ? " ↑"
                        : status === "less"
                          ? " ↓"
                          : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={drawing ? "secondary" : "outline"}
              aria-pressed={drawing}
              onClick={onSplit}
            >
              {drawing ? "Cancel split" : "Split a room"}
            </Button>
            {Array.from({ length: dividers }, (_, i) => (
              <Button
                key={i}
                size="sm"
                variant="ghost"
                aria-label={`Remove divider ${i + 1}`}
                onClick={() => onRemoveDivider(i)}
              >
                Divider {i + 1} ✕
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {drawing
              ? "Click where the room should split, then click again."
              : "Two rooms found as one, like a kitchen open to the living room? Split them here. A divider isn’t a wall: sight and air still pass."}
          </p>
        </div>

        {room && (
          <div className="flex flex-col gap-2 rounded-lg border p-2">
            <p className="font-medium">
              {room.name}
              {score && visibilityStatus(score) && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · {STATUS_TEXT[visibilityStatus(score)!]}
                </span>
              )}
            </p>
            <div className="flex flex-wrap gap-1">
              {ROOM_TYPES.map((t) => (
                <Button
                  key={t}
                  size="sm"
                  variant={room.type === t ? "secondary" : "outline"}
                  aria-pressed={room.type === t}
                  onClick={() => onChange(room.room, { type: t })}
                >
                  {t === "other" ? "Other" : ROOM_LABEL[t]}
                </Button>
              ))}
            </div>
            {room.type !== "living" && (
              <>
                <span className="text-muted-foreground">
                  How visible from the living area?
                </span>
                <div className="flex flex-wrap rounded-lg border p-0.5">
                  {VISIBILITY_LEVELS.map((v) => (
                    <Button
                      key={v}
                      size="sm"
                      variant={room.visibility === v ? "secondary" : "ghost"}
                      aria-pressed={room.visibility === v}
                      onClick={() => onChange(room.room, { visibility: v })}
                      title={`${pct(VISIBILITY[v])} of the room seen`}
                    >
                      {VISIBILITY_LABEL[v]}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
