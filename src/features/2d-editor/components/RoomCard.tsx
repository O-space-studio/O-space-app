"use client";

import { ChevronDown, Info, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/lib/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { Input } from "@/lib/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { USES, type LayoutUse } from "../layoutTemplates";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import {
  ROOM_LABEL,
  ROOM_TYPES,
  visibilityChoice,
  type RoomChange,
  type RoomInfo,
  type RoomType,
  type Visibility,
} from "../roomTypes";

const PRIVACY: { value: Visibility; label: string }[] = [
  { value: "hidden", label: "Private" },
  { value: "either", label: "Don’t mind" },
  { value: "in-full-view", label: "Open" },
];

const typeName = (t: RoomType) => (t === "other" ? "Other" : ROOM_LABEL[t]);

/** Rooms where being seen into isn't a choice: the view is from or past them. */
const NO_PRIVACY = ["living", "storage", "corridor"];

/**
 * A room's name, what it's for and how private it should be, under its label
 * on the Walls plan.
 */
export function RoomCard({
  info,
  onChange,
  onClose,
  onMake,
}: {
  info: RoomInfo;
  onChange: (change: RoomChange) => void;
  onClose: () => void;
  /** Turn the whole room into a study, guest room and so on (Advanced mode). */
  onMake?: (use: LayoutUse) => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const privacy = visibilityChoice(info.visibility);
  const rename = (value: string) => {
    if (value.trim() !== info.name) onChange({ name: value });
  };
  // What had focus when the card opened, read once: effects can run twice.
  const [from] = useState(() => document.activeElement);
  // Move focus in, for keyboard users, and back to the room's label after.
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    return () => {
      const at = document.activeElement;
      if (from instanceof SVGElement && (!at || at === document.body)) {
        from.focus({ preventScroll: true });
      }
    };
  }, [from]);
  return (
    <div
      ref={card}
      role="dialog"
      aria-label={`Room: ${info.name}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
      className="flex w-64 flex-col gap-3 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
    >
      <div className="flex items-center gap-1">
        <h3 className="font-heading text-h4">Room details</h3>
        <Tooltip>
          <TooltipTrigger
            render={<Button size="icon-xs" variant="ghost" />}
            aria-label="How these are used"
          >
            <Info />
          </TooltipTrigger>
          <TooltipContent className="flex max-w-64 flex-col items-start gap-1">
            <p>Check &amp; improve uses this.</p>
            <p>
              Type sets how much fresh air the room needs. A storage room needs
              little; a living room needs a lot.
            </p>
            <p>
              Private warns if people can see into the room. Bedrooms and
              bathrooms are usually private.
            </p>
          </TooltipContent>
        </Tooltip>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close"
          className="ml-auto"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-medium">Type</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" />}
            aria-label={`Room type: ${typeName(info.type)}`}
          >
            <span className="mr-auto">{typeName(info.type)}</span>
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup
              value={info.type}
              onValueChange={(v) => onChange({ type: v as RoomType })}
            >
              {ROOM_TYPES.map((t) => (
                <DropdownMenuRadioItem key={t} value={t} closeOnClick>
                  {typeName(t)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Name</span>
        <Input
          // A fresh field when the name changes from elsewhere (its type).
          key={info.name}
          defaultValue={info.name}
          maxLength={40}
          onBlur={(e) => rename(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
      {!NO_PRIVACY.includes(info.type) && (
        <div className="flex flex-col gap-1">
          <span className="font-medium">How private is this room?</span>
          <ToggleGroup
            value={[privacy]}
            onValueChange={(v) =>
              v[0] && onChange({ visibility: v[0] as Visibility })
            }
            aria-label="How private is this room?"
            className="w-full"
          >
            {PRIVACY.map((p) => (
              <ToggleGroupItem
                key={p.value}
                value={p.value}
                size="sm"
                className="flex-1"
              >
                {p.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      {onMake && (
        <div className="flex flex-col gap-1">
          <span className="font-medium">Make this a…</span>
          <div className="flex flex-wrap gap-1.5">
            {USES.map((u) => (
              <Button
                key={u.id}
                variant="outline"
                size="sm"
                onClick={() => onMake(u.id)}
              >
                {u.room}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Renames it and lays out the furniture.
          </p>
        </div>
      )}
      {info.planMerged && info.alsoMarked && (
        <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-amber-950 ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-50">
          Your plan shows several rooms in this one space. Check its walls.
        </p>
      )}
    </div>
  );
}
