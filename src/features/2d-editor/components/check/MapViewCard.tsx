"use client";

import { useMemo, type ComponentProps } from "react";
import { Card, CardContent } from "@/lib/ui/card";
import { openness, type Airflow } from "../../airflow";
import type { CoolMode } from "../../analysis";
import type { Selection } from "../../types";
import { OpeningCard } from "../OpeningCard";
import { ViewDescription, type RoomTemp, type View } from "../ViewDescription";
import { ColourKey } from "./ColourKey";
import { ViewButtons, ViewOptions, type Overlay } from "./ViewSwitcher";

/**
 * The plan's view buttons at its top right, styled like the 3D view's, with
 * a card under them for that view's options and description. Both are
 * anchored at the top, so the buttons never move.
 */
export function MapViewCard({
  onOverlay,
  coolMode,
  onCoolMode,
  airflow,
  roomTemps,
  isovist,
  homeM2,
  hint,
  doc,
  dispatch,
  selection,
  onSelect,
  ...options
}: ComponentProps<typeof ViewOptions> &
  ComponentProps<typeof ColourKey> & {
    onOverlay: (overlay: Overlay) => void;
    coolMode: CoolMode;
    onCoolMode: (mode: CoolMode) => void;
    airflow: Airflow | null;
    roomTemps: RoomTemp[] | null;
    selection: Selection;
    onSelect: (selection: Selection) => void;
  } & Pick<ComponentProps<typeof ViewDescription>, "doc" | "dispatch">) {
  const { overlay } = options;
  const view: View =
    overlay === "airflow"
      ? "speed"
      : overlay === "coolness"
        ? coolMode === "air"
          ? "temp"
          : "feels"
        : overlay === "seen"
          ? "seen"
          : "none";
  const openingId = selection?.kind === "opening" ? selection.id : null;
  const opened = useMemo(
    () => (openingId ? openness(doc) : null),
    [openingId, doc],
  );
  return (
    // Stops short of the zoom buttons and toolbar, and scrolls past that.
    <div className="pointer-events-none absolute top-3 right-3 z-10 flex max-h-[calc(100%-9rem)] max-w-[calc(100%-1.5rem)] flex-col items-end gap-2 @3xl:max-h-[calc(100%-5rem)]">
      <div className="pointer-events-auto">
        <ViewButtons overlay={overlay} onOverlay={onOverlay} />
      </div>
      {openingId && opened && (
        <div className="pointer-events-auto w-72 max-w-full shrink-0">
          <OpeningCard
            doc={doc}
            open={opened}
            picked={{ kind: "opening", id: openingId }}
            dispatch={dispatch}
            onClose={() => onSelect(null)}
          />
        </div>
      )}
      <Card
        size="sm"
        className="pointer-events-auto min-h-0 w-72 max-w-full overflow-y-auto shadow-md"
      >
        <CardContent className="flex flex-col gap-3 text-sm">
          <ViewOptions {...options} />
          <ViewDescription
            view={view}
            onCoolMode={onCoolMode}
            airflow={airflow}
            roomTemps={roomTemps}
            doc={doc}
            dispatch={dispatch}
          >
            <ColourKey isovist={isovist} homeM2={homeM2} hint={hint} />
          </ViewDescription>
        </CardContent>
      </Card>
    </div>
  );
}
