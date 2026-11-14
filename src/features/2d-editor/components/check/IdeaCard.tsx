"use client";

import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import type { Idea, Style, Variant } from "../../suggest";

export const STYLE_LABEL: Record<Style, string> = {
  door: "Wall with a door",
  screen: "Open screen",
  mark: "Just mark it",
  change: "This change",
};

const panels = (n: number) =>
  n === 0
    ? "No panels needed"
    : `${n > 0 ? "+" : "−"}${Math.abs(n)} panel${Math.abs(n) === 1 ? "" : "s"}`;

/**
 * One layout idea at a time, floating over the plan where it's drawn: the
 * room it makes, each way to build it with the recommended one marked, and
 * plain facts about what it gives and costs.
 */
export function IdeaCard({
  ideas,
  index,
  onIndex,
  style,
  onStyle,
  onApply,
  onClose,
}: {
  ideas: Idea[];
  index: number;
  onIndex: (index: number) => void;
  style: Style;
  onStyle: (style: Style) => void;
  onApply: (idea: Idea, variant: Variant) => void;
  onClose: () => void;
}) {
  const idea = ideas[index];
  const variant =
    idea.styles.find((v) => v.style === style) ??
    idea.styles.find((v) => v.style === idea.recommended)!;
  const roomStyles = idea.styles.filter((v) => v.style !== "change");
  return (
    <div className="flex w-full flex-col gap-2.5 rounded-xl bg-background/95 p-3 text-sm shadow-lg ring-1 ring-foreground/10 backdrop-blur">
      <div className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground">
          Idea {index + 1} of {ideas.length}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Previous idea"
          disabled={index === 0}
          onClick={() => onIndex(index - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Next idea"
          disabled={index === ideas.length - 1}
          onClick={() => onIndex(index + 1)}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Close ideas"
          className="ml-auto"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <p className="text-base font-medium">{idea.title}</p>
      {idea.room && (
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">{idea.room.areaM2.toFixed(1)} m²</Badge>
          <Badge variant="secondary">
            {idea.room.hasWindow ? "Has a window" : "No window"}
          </Badge>
          <Badge variant="secondary">{panels(variant.panelsDelta)}</Badge>
        </div>
      )}
      {(variant.goals.gained.length > 0 || variant.goals.lost.length > 0) && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Room goals">
          {variant.goals.gained.map((g) => (
            <li key={`+${g}`}>
              <Badge
                variant="outline"
                className="border-emerald-600/40 text-emerald-800 dark:text-emerald-300"
              >
                <Check /> {g}
              </Badge>
            </li>
          ))}
          {variant.goals.lost.map((g) => (
            <li key={`-${g}`}>
              <Badge
                variant="outline"
                className="border-amber-600/40 text-amber-800 dark:text-amber-300"
              >
                <X /> No longer: {g.charAt(0).toLowerCase() + g.slice(1)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {roomStyles.length > 1 && (
        <ToggleGroup
          value={[variant.style]}
          onValueChange={(v) => v[0] && onStyle(v[0] as Style)}
          aria-label="How to build it"
          orientation="vertical"
          className="w-full items-stretch"
        >
          {roomStyles.map((v) => (
            <ToggleGroupItem
              key={v.style}
              value={v.style}
              size="sm"
              className="justify-start gap-1.5"
            >
              {STYLE_LABEL[v.style]}
              {v.style === idea.recommended && (
                <Badge className="h-4 px-1.5 text-[10px]">Recommended</Badge>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <p className="text-muted-foreground">{variant.why}</p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="flex-1"
          onClick={() => onApply(idea, variant)}
        >
          Apply
        </Button>
        <Button variant="outline" size="sm" onClick={onClose}>
          Not now
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Shown on the plan. You can undo after applying.
      </p>
    </div>
  );
}
