"use client";

import { ChevronUp, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { cn } from "@/lib/utils";
import { OPENING_PANEL_MM } from "../geometry";
import { GLASS_WIDTHS_MM } from "../glass";
import {
  PANEL_WIDTHS_MM,
  STARTER_MAX_MM,
  STARTER_MIN_MM,
  countPanels,
} from "../panels";
import type { Doc } from "../types";
import { Section } from "./Section";

/**
 * The ö.Wall summary pinned at the foot of New walls' panel: one line of
 * panel counts, always in view, opening to the full breakdown.
 */
export function WallSummary({ doc }: { doc: Doc }) {
  const [open, setOpen] = useState(false);
  const count = useMemo(() => countPanels(doc), [doc]);
  const warn = !!count && count.gapMm > 0;
  return (
    <div className="flex flex-col">
      {open && (
        <div className="max-h-72 overflow-y-auto border-b p-5">
          <PanelCard doc={doc} />
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 px-5 py-3 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
      >
        <span className="font-medium">ö.Wall</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground tabular-nums">
          {count
            ? [
                ...PANEL_WIDTHS_MM.map((w) => `${w} × ${count.panels[w] ?? 0}`),
                ...(count.starters ? [`starter × ${count.starters}`] : []),
              ].join(" · ")
            : "Set the scale to count panels"}
        </span>
        {warn && (
          <TriangleAlert
            aria-label="Something to check"
            className="size-4 shrink-0 text-amber-600"
          />
        )}
        <ChevronUp
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 transition-transform",
            !open && "rotate-180",
          )}
        />
      </button>
    </div>
  );
}

/** What it takes to build the walls the user drew: panels, openings and joints. */
export function PanelCard({ doc }: { doc: Doc }) {
  const count = useMemo(() => countPanels(doc), [doc]);

  const rows: [string, number][] = count
    ? [
        ...PANEL_WIDTHS_MM.map((w): [string, number] => [
          `${w} mm panel`,
          count.panels[w] ?? 0,
        ]),
        [
          `Starter panel (${STARTER_MIN_MM}–${STARTER_MAX_MM} mm)`,
          count.starters,
        ],
        [`Door panel (${OPENING_PANEL_MM} mm)`, count.doors],
        ...GLASS_WIDTHS_MM.map((w): [string, number] => [
          `Glass panel (${w} mm)`,
          count.glass[w] ?? 0,
        ]),
        ["90° adaptor", count.adaptors],
        ["T joint", count.tJoints],
        ["Cross joint", count.crosses],
        ["End cap", count.caps],
      ]
    : [];

  return (
    <Section
      title="ö.Wall summary"
      description="Panels for your partitions, counted as you draw."
    >
      <div className="flex flex-col gap-2 text-sm">
        {!count ? (
          <p className="text-muted-foreground">
            Set the scale first to count panels.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              {rows
                // The panel sizes always show, from 0; the rest once used.
                .filter(([label, n]) => n > 0 || label.endsWith("mm panel"))
                .map(([label, n]) => (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-right font-medium tabular-nums">{n}</dd>
                  </div>
                ))}
            </dl>
            {count.gapMm > 0 && (
              <Alert>
                <TriangleAlert />
                <AlertDescription>
                  {count.gapMm} mm isn&apos;t covered by panels: a wall&apos;s
                  length can&apos;t be built as it is. Select it and change its
                  length to fix it.
                </AlertDescription>
              </Alert>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
