"use client";

import {
  Download,
  Footprints,
  LoaderCircle,
  Maximize,
  Minus,
  Plus,
  Sparkles,
  Wind as WindIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
} from "react";
import type { Appliance, Socket } from "@/lib/schema";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/lib/ui/tabs";
import { Toggle } from "@/lib/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { STEP_BAR_SPACE, StepNav } from "@/lib/ui/step-nav";
import { cn } from "@/lib/utils";
import { openness, placed, type Wind } from "../airflow";
import { LIGHTINGS, type Lighting } from "../lighting";
import { nearestAspect } from "../render";
import { renderRealistic } from "../server/render";
import { describeFound, detectRooms, nameRooms } from "../rooms";
import type { RoomDivider, RoomInfo, RoomTag } from "../roomTypes";
import { type Action } from "../state";
import type { Doc, Picked } from "../types";
import { AirflowCard, type RoomTemp } from "./AirflowCard";
import { ApplianceCard, type Tuning } from "./ApplianceCard";
import { FloorsTab, type FloorRoom } from "./FloorsTab";
import { FurnitureTab } from "./FurnitureTab";
import { OpeningCard } from "./OpeningCard";
import { SidePanel } from "./SidePanel";
import { StyleCard } from "./StyleCard";
// Only the type: the view itself loads lazily, below.
import type { Snapshot } from "./View3D";
import { PlugsTab } from "./PlugsTab";
import { RoomMinimap } from "./RoomMinimap";
import { useAirflow } from "./useAirflow";
import type { Heat } from "../scene3d";
import { WallsTab } from "./WallsTab";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => (
    <p className="p-4 text-sm text-muted-foreground">Loading 3D view…</p>
  ),
});

/** The floating bars over the 3D view, styled like Check & improve's. */
const STAGE_BAR =
  "rounded-xl bg-background/95 p-1 shadow-sm ring-1 ring-foreground/10 backdrop-blur";

/** No rooms described yet: a stable empty list for the style card. */
const NO_ROOM_INFO: readonly (RoomInfo | null)[] = [];

const TABS = ["Walls", "Floors", "Plugs", "Furniture"] as const;
type Tab = (typeof TABS)[number];

/**
 * The 3D visualiser step: the home in 3D with a panel to finish the walls and
 * floors, place sockets and add furniture. Owns all the 3D-only state.
 */
export function Visualiser({
  doc,
  dispatch,
  onBack,
  onAnalyse,
  onSave,
  saved,
  startWithAir = false,
  tags,
  dividers,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  /** Back to the 2D editor. */
  onBack: () => void;
  /** On to the Analyse step. */
  onAnalyse: () => void;
  /** Save the plan now, and how saving is going, for the bar. */
  onSave: () => void;
  saved: boolean | string | { warn: string };
  /** Open with the airflow showing (from the Check panel's fan fix). */
  startWithAir?: boolean;
  /** Room names and types from Check & improve, where rooms are set up. */
  tags: RoomTag[];
  /** Room boundaries from Check & improve, which split rooms here too. */
  dividers: RoomDivider[];
}) {
  // The panel's tab: what's being finished. One step of the journey, not
  // a part of it, so the tabs can be used in any order.
  const [tab, setTab] = useState<Tab>("Walls");
  const [picked, setPicked] = useState<Picked>(null);
  const [lowPlan, setLowPlan] = useState(false);
  /** Walking through the home at eye height. */
  const [walking, setWalking] = useState(false);
  const [walkPaused, setWalkPaused] = useState(true);
  // A realistic render of the walk's view: {} while it's made, then the
  // photo or what went wrong; null when not shown.
  const snapshot = useRef<Snapshot | null>(null);
  const [render, setRender] = useState<{
    image?: string;
    error?: string;
  } | null>(null);
  const renderId = useRef(0);
  const closeRender = () => {
    renderId.current++; // a render still on its way is dropped
    setRender(null);
  };
  const makeRender = async () => {
    const shot = snapshot.current?.();
    if (!shot) return;
    const id = ++renderId.current;
    setRender({});
    const r = await renderRealistic({
      image: shot.image,
      aspect: nearestAspect(shot.width, shot.height),
      lighting,
    }).catch(() => ({
      ok: false as const,
      error: "The realistic render didn't work this time. Try again shortly.",
    }));
    if (id !== renderId.current) return;
    setRender(r.ok ? { image: r.image } : { error: r.error });
  };
  const stopWalking = () => {
    setWalking(false);
    closeRender();
  };
  const [lighting, setLighting] = useState<Lighting>("day");
  const [showAir, setShowAir] = useState(startWithAir);
  const [wind, setWind] = useState<Wind>("N");
  const [heat, setHeat] = useState<Heat>("speed");
  const [placing, setPlacing] = useState<Appliance["type"] | null>(null);
  const [placingSocket, setPlacingSocket] = useState<Socket["type"] | null>(
    null,
  );
  // A 3D drag in progress, so it makes one undo step.
  const dragging = useRef(false);
  const [tuning, setTuning] = useState<Tuning | null>(null);
  // The room the Floors tab edits ("all" or one), and the one furniture goes in.
  const [floorAt, setFloorRoom] = useState<FloorRoom>("all");
  const [roomAt, setRoom] = useState(0);
  const [focus, setFocus] = useState<{
    key: number;
    room: { centre: { x: number; y: number }; radius: number } | null;
  } | null>(null);

  const shown = useMemo(
    () =>
      tuning
        ? {
            ...doc,
            appliances: doc.appliances?.map((a) =>
              a.id === tuning.id ? { ...a, ...tuning } : a,
            ),
          }
        : doc,
    [doc, tuning],
  );
  const { walls, openings, nodes, scale, ceilingHeightM, appliances } = shown;
  // Only the geometry matters, so painting finishes doesn't re-run these.
  const geometry = useMemo(
    () => ({
      ...doc,
      walls,
      openings,
      nodes,
      scale,
      ceilingHeightM,
      appliances,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [walls, openings, nodes, scale, ceilingHeightM, appliances],
  );
  const unnamed = useMemo(
    () => detectRooms(geometry, dividers),
    [geometry, dividers],
  );
  // What Check & improve calls each room, from the user's tags or a guess.
  const described = useMemo(
    () => unnamed && describeFound(geometry, unnamed, tags, dividers),
    [geometry, unnamed, tags, dividers],
  );
  const found = useMemo(
    () => unnamed && described && nameRooms(unnamed, described.of),
    [unnamed, described],
  );
  const opened = useMemo(() => openness(geometry), [geometry]);
  const airflow = useAirflow(geometry, wind, showAir);
  const shownHeat = airflow?.current.temp ? heat : "speed";
  // Each room's mean temperature, so an aircon's shut room isn't lost in the
  // whole-home average.
  const roomTemps = useMemo((): RoomTemp[] | null => {
    const temp = airflow?.current.temp;
    if (!temp || !found || found.label.length !== temp.length) return null;
    const sum = new Float64Array(found.rooms.length);
    const count = new Uint32Array(found.rooms.length);
    for (let k = 0; k < temp.length; k++) {
      const r = found.label[k];
      if (r < 0) continue;
      sum[r] += temp[k];
      count[r]++;
    }
    const cooled = new Set(
      placed(geometry, found.grid)
        .filter((p) => p.a.type === "aircon")
        .map((p) => found.label[p.k]),
    );
    return found.rooms
      .map((r, i) => ({
        name: r.name,
        tempC: count[i] ? sum[i] / count[i] : 0,
        aircon: cooled.has(i),
      }))
      .filter((_, i) => count[i] > 0)
      .sort((a, b) => Number(b.aircon) - Number(a.aircon));
  }, [airflow, found, geometry]);
  const roomCount = found?.rooms.length ?? 0;
  // Rooms can come and go as walls change, so a stale choice falls back.
  const room = roomAt < roomCount ? roomAt : 0;
  const floorRoom: FloorRoom =
    floorAt === "all" || floorAt < roomCount ? floorAt : "all";

  const size = useMemo<[number, number]>(() => {
    const r = found?.rooms ?? [];
    if (!r.length) return [1, 1];
    // The plan's extent on the 3D floor, which the rooms' bounds are measured on.
    const half = (f: (b: (typeof r)[number]["bounds"]) => number) =>
      Math.max(...r.map((x) => Math.abs(f(x.bounds))));
    return [
      2 *
        Math.max(
          half((b) => b.minX),
          half((b) => b.maxX),
        ),
      2 *
        Math.max(
          half((b) => b.minY),
          half((b) => b.maxY),
        ),
    ];
  }, [found]);

  const [zoom, setZoom] = useState<{ key: number; factor: number } | null>(
    null,
  );
  const zoomBy = (factor: number) =>
    setZoom((z) => ({ key: (z?.key ?? 0) + 1, factor }));

  const goTo = (i: number | null) => {
    if (i !== null) setRoom(i);
    const r = i === null ? null : found?.rooms[i];
    setFocus({
      key: (focus?.key ?? 0) + 1,
      room: r
        ? {
            centre: r.centre,
            radius:
              Math.max(
                r.bounds.maxX - r.bounds.minX,
                r.bounds.maxY - r.bounds.minY,
              ) /
                2 +
              0.5,
          }
        : null,
    });
  };

  // A newly opened tab starts at its top, just under the tab bar, even when
  // the panel was scrolled well down the last one.
  const tabBar = useRef<HTMLDivElement>(null);
  const tabCard = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = tabBar.current;
    const card = tabCard.current;
    if (!bar?.parentElement || !card) return;
    const hidden =
      card.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (hidden < 0) bar.parentElement.scrollTop += hidden;
  }, [tab]);

  const choose = (next: Tab) => {
    setTab(next);
    setPicked(null);
    setPlacing(null);
    setPlacingSocket(null);
  };

  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        setPicked(null);
        setPlacing(null);
        setPlacingSocket(null);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        const p = pickedRef.current;
        if (p?.kind === "socket") dispatch({ type: "delete-socket", id: p.id });
        else if (p?.kind === "furniture") {
          dispatch({ type: "delete-furniture", id: p.id });
        } else return;
        setPicked(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);

  return (
    // The foot is kept clear for the Back and Next bar. Stacked on smaller
    // screens, the page grows with its content so none of it ends up under
    // that bar.
    <div
      className={cn(
        "flex min-h-dvh flex-col bg-background lg:h-dvh",
        STEP_BAR_SPACE,
      )}
    >
      <JourneyNav
        current="3d"
        actions={{ editor: onBack, analyse: onAnalyse }}
        onSave={onSave}
        saved={saved}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 lg:flex-row">
        <section className="flex min-h-96 min-w-0 flex-1 flex-col">
          {/* No heading or looks above: the 3D view runs the full height, level with the panel. */}
          <div className="relative min-h-80 flex-1 overflow-hidden rounded-xl border bg-card">
            <View3D
              doc={shown}
              open={opened}
              picked={picked}
              onPick={(p) => {
                // The tab that edits what was clicked: a door or wall face
                // takes a finish, like furniture and plugs have their own tab.
                // Switch first: choose() clears the pick.
                const door =
                  p?.kind === "opening" &&
                  doc.openings.some((o) => o.id === p.id && o.type === "door");
                const target: Tab | null =
                  p?.kind === "furniture"
                    ? "Furniture"
                    : p?.kind === "socket"
                      ? "Plugs"
                      : p?.kind === "face" || door
                        ? "Walls"
                        : null;
                if (target && target !== tab) choose(target);
                setPicked(p);
              }}
              placing={placing}
              onPlace={(appliance) => {
                dispatch({ type: "place-appliance", appliance });
                setPlacing(null);
              }}
              placingSocket={placingSocket}
              onPlaceSocket={(socket) => {
                dispatch({ type: "place-socket", socket });
                setPlacingSocket(null);
              }}
              onFloor={(r) => {
                if (r < 0) return;
                setRoom(r);
                setFloorRoom(r);
                setTab("Floors");
              }}
              onMoveFurniture={(id, change, done) => {
                // One undo step for the whole drag.
                if (!dragging.current) {
                  dispatch({ type: "checkpoint" });
                  dragging.current = true;
                }
                // It may pass over walls mid-drag; the 3D view puts it
                // somewhere it fits when it's let go.
                dispatch({
                  type: "set-furniture",
                  id,
                  change,
                  live: true,
                  free: true,
                });
                if (done) dragging.current = false;
              }}
              onMoveSocket={(id, to, done) => {
                if (!dragging.current) {
                  dispatch({ type: "checkpoint" });
                  dragging.current = true;
                }
                dispatch({ type: "set-socket", id, change: to, live: true });
                if (done) dragging.current = false;
              }}
              focus={focus}
              zoom={zoom}
              lowPlan={lowPlan}
              socketPads={tab === "Plugs"}
              dividers={dividers}
              lighting={lighting}
              airflow={airflow?.current ?? null}
              heat={shownHeat}
              walking={walking}
              onStopWalking={stopWalking}
              onWalkPaused={setWalkPaused}
              onSnapshot={(shoot) => (snapshot.current = shoot)}
            />
            {walking && (
              <p
                role="status"
                className="pointer-events-none absolute inset-x-3 top-3 z-10 mx-auto w-fit max-w-full rounded-full border bg-card px-3.5 py-1.5 text-center text-xs text-muted-foreground shadow-xs"
              >
                {walkPaused
                  ? "Click the view to walk · Esc to stop"
                  : "Mouse to look around · WASD or arrows to walk · Shift to run · Esc to pause"}
              </p>
            )}
            {render && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/95 p-4">
                {render.image ? (
                  <>
                    <div className="relative min-h-0 w-full flex-1">
                      <Image
                        src={render.image}
                        alt="A realistic photo of this view, made by AI"
                        fill
                        unoptimized
                        className="rounded-lg object-contain"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Made by AI from the 3D view: details may differ from the
                      plan.
                    </p>
                  </>
                ) : render.error ? (
                  <p role="alert" className="text-sm">
                    {render.error}
                  </p>
                ) : (
                  <div
                    role="status"
                    className="flex flex-col items-center gap-2 text-sm text-muted-foreground"
                  >
                    <LoaderCircle className="size-6 animate-spin" />
                    Making a realistic photo of this view. This takes up to half
                    a minute.
                  </div>
                )}
                <div className="flex gap-2">
                  <Button size="sm" onClick={closeRender}>
                    Back to walking
                  </Button>
                  {render.image && (
                    <a
                      href={render.image}
                      download="realistic-render"
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      <Download />
                      Download
                    </a>
                  )}
                </div>
              </div>
            )}
            {/* Same place and look as Check & improve's view switcher. */}
            <div className="absolute right-3 bottom-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-1.5">
              <ToggleGroup
                value={[lighting]}
                onValueChange={(v) => v[0] && setLighting(v[0] as Lighting)}
                aria-label="Time of day"
                className={STAGE_BAR}
              >
                {Object.entries(LIGHTINGS).map(([id, preset]) => (
                  <ToggleGroupItem key={id} value={id} size="sm">
                    {preset.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div
                role="group"
                aria-label="Show in 3D"
                className={cn("flex items-center gap-0.5", STAGE_BAR)}
              >
                <Toggle
                  size="sm"
                  pressed={lowPlan}
                  onPressedChange={setLowPlan}
                >
                  Lower plan walls
                </Toggle>
                <Toggle
                  size="sm"
                  pressed={showAir}
                  onPressedChange={(on) => {
                    setShowAir(on);
                    setPlacing(null);
                  }}
                >
                  <WindIcon />
                  Airflow
                </Toggle>
                <Toggle
                  size="sm"
                  pressed={walking}
                  onPressedChange={(on) => {
                    if (on) setWalking(true);
                    else stopWalking();
                    setPicked(null);
                    setPlacing(null);
                    setPlacingSocket(null);
                  }}
                  disabled={!doc.scale}
                  title={
                    doc.scale
                      ? "See the home as if you're standing in it"
                      : "Set the plan's scale first"
                  }
                >
                  <Footprints />
                  Walk through
                </Toggle>
                {walking && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void makeRender()}
                    disabled={render !== null}
                    title="Make a realistic photo of this view with AI"
                  >
                    <Sparkles />
                    Realistic render
                  </Button>
                )}
              </div>
              {/* The same controls as the 2D editor's zoom. */}
              <div
                role="group"
                aria-label="Zoom"
                className={cn("flex items-center gap-0.5", STAGE_BAR)}
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Zoom out"
                  title="Zoom out"
                  onClick={() => zoomBy(1.25)}
                >
                  <Minus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Zoom in"
                  title="Zoom in"
                  onClick={() => zoomBy(0.8)}
                >
                  <Plus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Show the whole home"
                  title="Show the whole home"
                  onClick={() => goTo(null)}
                >
                  <Maximize />
                </Button>
              </div>
            </div>
            {!walking && (
              <OpeningCard
                doc={doc}
                open={opened}
                picked={picked}
                dispatch={dispatch}
                onClose={() => setPicked(null)}
              />
            )}
            {!walking && found && found.rooms.length > 1 && (
              <RoomMinimap
                found={found}
                size={size}
                room={room}
                onRoom={goTo}
              />
            )}
          </div>
        </section>

        {/* Under the 3D view on mid-sized screens, it keeps to part of the
            height and scrolls, rather than running on down the page. */}
        <SidePanel
          label="Finish your design"
          className="md:max-lg:max-h-[55vh]"
        >
          {/* Stays in view while the panel scrolls. The negative margins let
              its background cover the panel's padding. */}
          <Tabs
            ref={tabBar}
            value={tab}
            onValueChange={(v) => choose(v as Tab)}
            className="sticky -top-5 z-10 -my-5 bg-card py-5"
          >
            {/* On a narrow panel the tabs wrap onto a second row. */}
            <TabsList
              aria-label="Customise"
              className="w-full flex-wrap group-data-horizontal/tabs:h-auto"
            >
              {TABS.map((t) => (
                <TabsTrigger key={t} value={t} className="h-7 flex-auto">
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {showAir && (
            <AirflowCard
              airflow={airflow}
              wind={wind}
              onWind={setWind}
              placing={placing}
              onPlacing={setPlacing}
              heat={shownHeat}
              onHeat={setHeat}
              roomTemps={roomTemps}
            />
          )}
          <ApplianceCard
            doc={shown}
            picked={picked}
            dispatch={dispatch}
            onTune={setTuning}
            onRemoved={() => setPicked(null)}
          />
          <div ref={tabCard} className="flex grow flex-col">
            {tab === "Walls" && (
              <WallsTab
                doc={doc}
                picked={picked}
                onPick={setPicked}
                dispatch={dispatch}
              />
            )}
            {tab === "Floors" && (
              <FloorsTab
                doc={doc}
                found={found}
                dividers={dividers}
                room={floorRoom}
                onRoom={(r) => {
                  setFloorRoom(r);
                  if (r !== "all") goTo(r);
                }}
                dispatch={dispatch}
              />
            )}
            {tab === "Plugs" && (
              <PlugsTab
                doc={doc}
                picked={picked}
                placing={placingSocket}
                onPlacing={(t) => {
                  setPlacingSocket(t);
                  setPicked(null);
                }}
                onPick={setPicked}
                dispatch={dispatch}
              />
            )}
            {tab === "Furniture" && (
              <>
                <StyleCard
                  dispatch={dispatch}
                  doc={doc}
                  found={found}
                  of={described?.of ?? NO_ROOM_INFO}
                  analysis={described?.analysis ?? null}
                />
                <FurnitureTab
                  doc={doc}
                  found={found}
                  room={room}
                  onRoom={goTo}
                  picked={picked}
                  onPick={setPicked}
                  dispatch={dispatch}
                />
              </>
            )}
          </div>
          {/* Back and Next step through the tabs, then on to the price. */}
          <StepNav
            back={{ href: "/quiz" }}
            next={{ label: "Next: Buy / price", href: "/buy" }}
          />
        </SidePanel>
      </div>
    </div>
  );
}
