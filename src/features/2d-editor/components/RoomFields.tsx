"use client";

import { Button } from "@/lib/ui/button";
import { FieldRequirement } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import {
  ROOM_LABEL,
  ROOM_TYPES,
  type RoomChange,
  type RoomInfo,
} from "../roomTypes";

/**
 * A room's name and what it's for. Shared by Check & improve and the 3D
 * visualiser, so a room is called the same in both.
 */
export function RoomFields({
  info,
  onChange,
}: {
  info: RoomInfo;
  onChange: (change: RoomChange) => void;
}) {
  const rename = (value: string) => {
    if (value.trim() !== info.name) onChange({ name: value });
  };
  return (
    <>
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">
          Name <FieldRequirement required={false} />
        </span>
        <Input
          // A fresh field when the name changes from elsewhere (type, reset).
          key={info.name}
          defaultValue={info.name}
          maxLength={40}
          onBlur={(e) => rename(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
      {info.fromPlan && (
        <p className="text-sm text-muted-foreground">
          Named from the label on your plan.
        </p>
      )}
      <span className="text-muted-foreground">
        What is this room? <FieldRequirement required={false} />
      </span>
      <div className="flex flex-wrap gap-1">
        {ROOM_TYPES.map((t) => (
          <Button
            key={t}
            size="sm"
            variant={info.type === t ? "secondary" : "outline"}
            aria-pressed={info.type === t}
            onClick={() => onChange({ type: t })}
          >
            {t === "other" ? "Other" : ROOM_LABEL[t]}
          </Button>
        ))}
      </div>
    </>
  );
}
