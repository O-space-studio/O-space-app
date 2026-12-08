"use client";

import { AirVent, Fan } from "lucide-react";
import { cloneElement } from "react";
import type { Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { APPLIANCE_NAMES } from "./ApplianceCard";
import { BUTTON } from "./ToolPalette";

const FANS = ["ceiling-fan", "floor-fan"] as const;

/**
 * Add an aircon or fan. `palette` looks like the editor's toolbar; else it's
 * compact, to sit inside a card.
 */
export function ApplianceBar({
  placing,
  onPlacing,
  palette = false,
}: {
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
  palette?: boolean;
}) {
  const fan = placing !== null && placing !== "aircon";
  const button = (pressed?: boolean) =>
    palette ? (
      <button type="button" aria-pressed={pressed} className={BUTTON} />
    ) : (
      <Button
        size="sm"
        variant={pressed ? "secondary" : "ghost"}
        aria-pressed={pressed}
      />
    );
  return (
    <div
      role="toolbar"
      aria-label="Aircon and fans"
      className={cn(
        "flex items-center",
        palette ? "gap-0.5 rounded-xl border bg-card p-1.5 shadow-md" : "gap-1",
      )}
    >
      {cloneElement(
        button(placing === "aircon"),
        { onClick: () => onPlacing(placing === "aircon" ? null : "aircon") },
        <AirVent data-icon="inline-start" />,
        "Add aircon",
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={button(fan)}>
          <Fan data-icon="inline-start" />
          Add fan
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="w-40">
          {FANS.map((type) => (
            <DropdownMenuItem key={type} onClick={() => onPlacing(type)}>
              {APPLIANCE_NAMES[type]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** What to do on the canvas while adding one; empty otherwise. */
export function placingHint(placing: Appliance["type"] | null) {
  if (!placing) return "";
  return `${placing === "aircon" ? "Click a wall" : "Click the floor"} (Esc cancels)`;
}
