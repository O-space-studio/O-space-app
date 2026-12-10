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
import { APPLIANCE_NAMES } from "./ApplianceCard";

const FANS = ["ceiling-fan", "floor-fan"] as const;

/** Add an aircon or fan: two buttons that share the width of their card or panel. */
export function ApplianceBar({
  placing,
  onPlacing,
}: {
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
}) {
  const fan = placing !== null && placing !== "aircon";
  const button = (pressed?: boolean) => (
    <Button
      variant={pressed ? "secondary" : "outline"}
      aria-pressed={pressed}
      className="h-10 flex-1"
    />
  );
  return (
    <div role="toolbar" aria-label="Aircon and fans" className="flex gap-2">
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
        <DropdownMenuContent>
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
