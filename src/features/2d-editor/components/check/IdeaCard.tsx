"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  TriangleAlert,
  X,
} from "lucide-react";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import type { Idea, Style, Variant } from "../../suggest";
import { Details } from "./Details";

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
        <span className="text-sm text-muted-foreground">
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
      <div className="flex flex-col gap-1">
        {idea.badge && <Badge className="self-start">{idea.badge}</Badge>}
        <p className="text-base font-medium">{idea.title}</p>
      </div>
      {idea.knock && (
        <p className="flex items-center gap-2 rounded-md border bg-muted px-2 py-1">
          <TriangleAlert
            aria-hidden="true"
            className="size-4 shrink-0 text-destructive"
          />
          Knocks down a wall (check HDB approval)
        </p>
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
                <Badge className="h-4 px-1.5 text-xs">Recommended</Badge>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <Details key={index}>
        {(idea.knock || idea.airChange !== undefined) && (
          <ul className="flex flex-col gap-0.5 text-sm">
            {idea.knock && (
              <li className="text-muted-foreground">
                Knocks down the non-structural wall between {idea.knock.joins}{" "}
                and {idea.knock.keeps} (dashed red): {idea.knock.joins} becomes
                part of {idea.knock.keeps}, about{" "}
                {idea.knock.gainedM2.toFixed(1)} m² more space to work with.
              </li>
            )}
            {idea.airChange !== undefined && (
              <li className="text-muted-foreground">
                Fresh air for the home:{" "}
                {Math.abs(idea.airChange) < 0.02
                  ? "about the same"
                  : `${idea.airChange > 0 ? "+" : "−"}${Math.round(Math.abs(idea.airChange) * 100)} % (airflow simulation)`}
              </li>
            )}
          </ul>
        )}
        {idea.parts?.map((p) => (
          <section key={p.name} className="flex flex-col gap-1 border-t pt-2">
            <span className="font-medium">{p.name}</span>
            {p.facts && (
              <>
                <span className="text-sm">
                  {p.facts.areaM2.toFixed(1)} m² · fits{" "}
                  {p.facts.fits.join(", ")}
                  {" · "}
                  {p.facts.window ? "window" : "no window"}
                </span>
                <span className="text-sm text-muted-foreground">
                  {p.facts.why}
                </span>
              </>
            )}
          </section>
        ))}
        {idea.facts && (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
              <dt className="text-muted-foreground">Size</dt>
              <dd>{idea.facts.areaM2.toFixed(1)} m²</dd>
              <dt className="text-muted-foreground">Fits</dt>
              <dd>{idea.facts.fits.join(", ")} (drawn on the plan)</dd>
              <dt className="text-muted-foreground">Window</dt>
              <dd>{idea.facts.window ? "Yes" : "No"}</dd>
              {/* Off while walking routes ignore furniture.
              <dt className="text-muted-foreground">Walking past</dt>
              <dd>About {idea.facts.passing} trips a day</dd>
              */}
              <dt className="text-muted-foreground">Seen from</dt>
              <dd>
                {idea.facts.seenFrom.length
                  ? idea.facts.seenFrom.join(", ")
                  : "Not the sofa, table or kitchen"}
              </dd>
              <dt className="text-muted-foreground">Panels</dt>
              <dd>{panels(variant.panelsDelta)}</dd>
            </dl>
            <p className="rounded-md bg-muted px-2 py-1.5 text-sm">
              <span className="font-medium">Why here: </span>
              {idea.facts.why}
            </p>
          </>
        )}
        {idea.room && !idea.facts && (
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
                  className="border-primary/40 text-primary"
                >
                  <Check /> {g}
                </Badge>
              </li>
            ))}
            {variant.goals.lost.map((g) => (
              <li key={`-${g}`}>
                <Badge
                  variant="outline"
                  className="border-destructive/40 text-destructive"
                >
                  <X /> No longer: {g.charAt(0).toLowerCase() + g.slice(1)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground">{variant.why}</p>
        <p className="text-muted-foreground">
          Shown on the plan. You can undo after applying.
        </p>
      </Details>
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
    </div>
  );
}
