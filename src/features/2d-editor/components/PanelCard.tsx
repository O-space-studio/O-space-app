"use client";

import { TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { OPENING_PANEL_MM, PANEL_STEP_MM } from "../geometry";
import { PANEL_WIDTHS_MM, countPanels } from "../panels";
import type { Doc } from "../types";
import { Section } from "./Section";

/** What it takes to build the walls the user drew: panels, openings and joints. */
export function PanelCard({ doc }: { doc: Doc }) {
  const count = useMemo(() => countPanels(doc), [doc]);

  const rows: [string, number][] = count
    ? [
        ...PANEL_WIDTHS_MM.map((w): [string, number] => [
          `${w} mm panel`,
          count.panels[w] ?? 0,
        ]),
        [`Door panel (${OPENING_PANEL_MM} mm)`, count.doors],
        [`Glass panel (${OPENING_PANEL_MM} mm)`, count.glass],
        ["90° adaptor", count.adaptors],
        ["T joint", count.tJoints],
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
                  {count.gapMm} mm isn&apos;t covered by panels, where walls end
                  off the {PANEL_STEP_MM} mm grid.
                </AlertDescription>
              </Alert>
            )}
            {count.crosses > 0 && (
              <Alert>
                <TriangleAlert />
                <AlertDescription>
                  {count.crosses} place{count.crosses > 1 ? "s" : ""} where four
                  walls cross. Check those joints by hand.
                </AlertDescription>
              </Alert>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
