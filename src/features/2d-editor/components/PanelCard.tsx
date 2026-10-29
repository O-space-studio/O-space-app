"use client";

import { TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { OPENING_PANEL_MM } from "../geometry";
import { PANEL_WIDTHS_MM, countPanels } from "../panels";
import type { Doc } from "../types";

/** What it takes to build the walls the user drew: panels, openings and joints. */
export function PanelCard({ doc }: { doc: Doc }) {
  const count = useMemo(() => countPanels(doc), [doc]);
  if (!doc.walls.some((w) => w.origin === "user")) return null;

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
    <Card>
      <CardHeader>
        <CardTitle>Panels for new walls</CardTitle>
        <CardDescription>
          Counted from the walls you drew, largest panels first.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {!count ? (
          <p className="text-muted-foreground">
            Set the scale first to count panels.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              {rows
                .filter(([, n]) => n > 0)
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
                  off the 50 mm grid.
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
      </CardContent>
    </Card>
  );
}
