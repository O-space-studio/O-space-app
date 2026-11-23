"use client";

import { Compass, Redo2, Undo2, Wind as WindIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import type { Appliance, Socket } from "@/lib/schema";
import { LOOKS } from "@/lib/looks";
import { updateJourney, useJourney } from "@/lib/journey";
import { Button } from "@/lib/ui/button";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { StepNav } from "@/lib/ui/step-nav";
import { cn } from "@/lib/utils";
import { openness, placed, type Wind } from "../airflow";
import { chartFor, fengShuiYear, remedy } from "../fengshui";
import { LIGHTINGS, type Lighting } from "../lighting";
import { describeFound, detectRooms, nameRooms } from "../rooms";
import {
  dividerEnd,
  retag,
  untag,
  type RoomChange,
  type RoomDivider,
  type RoomTag,
} from "../roomTypes";
import type { Vec } from "../geometry";
import { fromFloor } from "../walls3d";
import { type Action } from "../state";
import type { Doc, Picked } from "../types";
import { AirflowCard, type RoomTemp } from "./AirflowCard";
import { ApplianceCard, type Tuning } from "./ApplianceCard";
import { FengShuiCard, lastFace, sectorOfFace } from "./FengShuiCard";
import { FloorsTab, type FloorRoom } from "./FloorsTab";
import { FurnitureTab } from "./FurnitureTab";
import { OpeningCard } from "./OpeningCard";
import { PanelCard } from "./PanelCard";
import { PlugsTab } from "./PlugsTab";
import { RoomMinimap } from "./RoomMinimap";
import { RoomsTab } from "./RoomsTab";
import { useAirflow } from "./useAirflow";
import type { FengShuiView, Heat } from "./View3D";
import { WallsTab } from "./WallsTab";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => (
    <p className="p-4 text-sm text-muted-foreground">Loading 3D view…</p>
  ),
});

const TABS = ["Walls", "Rooms", "Floors", "Plugs", "Furniture"] as const;
type Tab = (typeof TABS)[number];

/**
 * The 3D visualiser step: the home in 3D with a panel to finish the walls and
 * floors, place sockets and add furniture. Owns all the 3D-only state.
 */
export function Visualiser({
  doc,
  dispatch,
  canUndo,
  canRedo,
  onBack,
  onAnalyse,
  startWithAir = false,
  tags,
  onTags,
  dividers,
  onDividers,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  canUndo: boolean;
  canRedo: boolean;
  /** Back to the 2D editor. */
  onBack: () => void;
  /** On to the Analyse step. */
  onAnalyse: () => void;
  /** Open with the airflow showing (from the Check panel's fan fix). */
  startWithAir?: boolean;
  /** Room names and types, shared with Check & improve. */
  tags: RoomTag[];
  onTags: (change: (tags: RoomTag[]) => RoomTag[]) => void;
  /** Room boundaries, shared with Check & improve. */
  dividers: RoomDivider[];
  onDividers: (change: (dividers: RoomDivider[]) => RoomDivider[]) => void;
}) {
  const journey = useJourney();
  const [tab, setTabState] = useState<Tab>("Walls");
  // The furthest tab opened, kept with the journey so it outlasts the page.
  const reachedTab = journey.visualiserReached;
  const setTab = (next: Tab) => {
    setTabState(next);
    const at = TABS.indexOf(next);
    updateJourney((j) =>
      j.visualiserReached >= at ? j : { ...j, visualiserReached: at },
    );
  };
  const [picked, setPicked] = useState<Picked>(null);
  const [lowPlan, setLowPlan] = useState(false);
  const [lighting, setLighting] = useState<Lighting>("day");
  const [showAir, setShowAir] = useState(startWithAir);
  const [wind, setWind] = useState<Wind>("N");
  const [heat, setHeat] = useState<Heat>("speed");
  const [showFengShui, setShowFengShui] = useState(false);
  // Only read in the 3D view, which never renders on the server.
  const [fsYear, setFsYear] = useState(() => fengShuiYear(new Date()));
  const [fsSlot, setFsSlot] = useState<number | null>(null);
  const [changingNorth, setChangingNorth] = useState(false);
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
  // The room opened in the Rooms tab, and a boundary being drawn.
  const [openRoom, setOpenRoom] = useState<number | null>(null);
  const [drawing, setDrawing] = useState<{ from: Vec | null } | null>(null);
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
  const { northDeg } = doc;
  const chart = useMemo(
    () => (showFengShui ? chartFor(geometry, northDeg ?? 0, fsYear) : null),
    [showFengShui, geometry, northDeg, fsYear],
  );
  const known = northDeg !== undefined;
  const aimingNorth = showFengShui && (changingNorth || !known);
  const fengShui = useMemo<FengShuiView | null>(
    () => chart && { chart, known, selected: known ? fsSlot : null },
    [chart, known, fsSlot],
  );
  const pickedFace = lastFace(picked);
  // Finishes that suit the part of the grid the clicked wall face is in.
  const suggest = useMemo(() => {
    if (!chart || !known || !pickedFace) return null;
    const sector = sectorOfFace(chart, pickedFace);
    if (!sector || sector.missing || !sector.roomy) return null;
    return { palace: sector.palace, ...remedy(sector.star) };
  }, [chart, known, pickedFace]);
  /** With the feng shui lens on, a click on the floor picks the part of the grid under it. */
  const pickZone =
    chart && known && !aimingNorth
      ? (at: { x: number; y: number }) => {
          const zone = chart.sectors.find(
            ({ rect: r }) =>
              at.x >= r.x0 && at.x < r.x1 && at.y >= r.z0 && at.y < r.z1,
          );
          setFsSlot((slot) =>
            !zone ? slot : zone.slot === slot ? null : zone.slot,
          );
        }
      : undefined;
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

  /** Change a room's name or type: a tag at the room, as in Check & improve. */
  const changeRoom = (i: number, change: RoomChange) => {
    const info = described?.of[i];
    const at =
      info && fromFloor(geometry, { x: info.anchor.x, y: info.anchor.z });
    if (!unnamed || !described || !info || !at) return;
    onTags((t) =>
      retag(
        unnamed.grid,
        geometry,
        described.analysis,
        t,
        info.room,
        at,
        change,
        info,
      ),
    );
  };
  const resetRoom = (i: number) => {
    const info = described?.of[i];
    if (!unnamed || !described || !info) return;
    onTags((t) =>
      untag(unnamed.grid, geometry, described.analysis, t, info.room),
    );
  };
  /** A floor click while drawing a boundary: its start, then its end. */
  const boundaryPoint = (at: Vec) => {
    const from = drawing?.from;
    if (!from) return setDrawing({ from: at });
    const end = dividerEnd(from, at);
    if (end.x !== from.x || end.y !== from.y) {
      onDividers((ds) => {
        const used = new Set(ds.map((d) => d.id));
        let n = 1;
        while (used.has(`d${n}`)) n++;
        return [...ds, { id: `d${n}`, a: from, b: end }];
      });
    }
    setDrawing(null);
  };

  const tabAt = TABS.indexOf(tab);
  const choose = (next: Tab) => {
    setTab(next);
    setDrawing(null);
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
        setDrawing(null);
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
    <div className="flex h-dvh flex-col bg-background">
      <JourneyNav
        current="3d"
        parts={{
          labels: [...TABS],
          at: tabAt,
          reached: reachedTab,
          onSelect: (i) => choose(TABS[i]),
        }}
        actions={{ editor: onBack, analyse: onAnalyse }}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 lg:flex-row">
        <section className="flex min-h-96 min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-h2 mr-auto">
              Explore your space in 3D
            </h1>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Undo"
              disabled={!canUndo}
              onClick={() => dispatch({ type: "undo" })}
            >
              <Undo2 />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Redo"
              disabled={!canRedo}
              onClick={() => dispatch({ type: "redo" })}
            >
              <Redo2 />
            </Button>
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Starting look"
          >
            {LOOKS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={journey.look === l.id}
                onClick={() => {
                  dispatch({ type: "apply-look", lookId: l.id });
                  updateJourney((j) => ({ ...j, look: l.id }));
                }}
                className={cn(
                  "rounded-full border bg-background px-3 py-1.5 text-[13px]",
                  journey.look === l.id &&
                    "border-ring bg-ring text-primary-foreground",
                )}
              >
                {l.name}
              </button>
            ))}
          </div>
          <div className="relative min-h-80 flex-1 overflow-hidden rounded-2xl border bg-card">
            <View3D
              doc={shown}
              open={opened}
              picked={picked}
              onPick={(p) => {
                setPicked(p);
                // With the feng shui lens on, a wall face also picks its part of the grid.
                const face = lastFace(p);
                if (chart && known && !aimingNorth && face) {
                  const sector = sectorOfFace(chart, face);
                  if (sector) setFsSlot(sector.slot);
                }
                if (p?.kind === "furniture") choose("Furniture");
                else if (p?.kind === "socket") choose("Plugs");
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
                // With the feng shui lens on, floor clicks pick its areas instead.
                if (r < 0 || showFengShui) return;
                setRoom(r);
                // On the Rooms tab, a floor click opens that room's name and type.
                if (tab === "Rooms") return setOpenRoom(r);
                setFloorRoom(r);
                setTab("Floors");
              }}
              onMoveFurniture={(id, at, done) => {
                // One undo step for the whole drag.
                if (!dragging.current) {
                  dispatch({ type: "checkpoint" });
                  dragging.current = true;
                }
                dispatch({ type: "set-furniture", id, change: at, live: true });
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
              lowPlan={lowPlan}
              socketPads={tab === "Plugs"}
              dividers={dividers}
              drawing={drawing}
              onFloorPoint={boundaryPoint}
              lighting={lighting}
              airflow={airflow?.current ?? null}
              heat={shownHeat}
              fengShui={fengShui}
              aim={aimingNorth ? pickedFace : null}
              onSectionSelect={pickZone}
            />
            <div className="absolute top-3 right-3 flex flex-wrap justify-end gap-2">
              <div className="flex items-center rounded-lg border bg-background p-0.5 shadow-sm">
                {Object.entries(LIGHTINGS).map(([id, preset]) => (
                  <Button
                    key={id}
                    variant={lighting === id ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={lighting === id}
                    onClick={() => setLighting(id as Lighting)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <Button
                variant={lowPlan ? "secondary" : "outline"}
                size="sm"
                aria-pressed={lowPlan}
                className="shadow-sm"
                onClick={() => setLowPlan((on) => !on)}
              >
                {lowPlan ? "Full-height plan walls" : "Lower plan walls"}
              </Button>
              <Button
                variant={showAir ? "secondary" : "outline"}
                size="sm"
                aria-pressed={showAir}
                className="shadow-sm"
                onClick={() => {
                  setShowAir((on) => !on);
                  setPlacing(null);
                }}
              >
                <WindIcon className="size-4" />
                Airflow
              </Button>
              <Button
                variant={showFengShui ? "secondary" : "outline"}
                size="sm"
                aria-pressed={showFengShui}
                className="shadow-sm"
                onClick={() => {
                  setShowFengShui((on) => !on);
                  setChangingNorth(false);
                  setPlacing(null);
                }}
              >
                <Compass className="size-4" />
                Feng shui
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="shadow-sm"
                onClick={() => goTo(null)}
              >
                All rooms
              </Button>
            </div>
            {found && found.rooms.length > 1 && (
              <RoomMinimap
                found={found}
                size={size}
                room={room}
                onRoom={goTo}
              />
            )}
          </div>
        </section>

        <aside className="flex max-h-[50vh] w-full shrink-0 flex-col gap-3 overflow-y-auto pb-24 lg:max-h-none lg:w-96 [&>*]:shrink-0">
          <div
            role="tablist"
            aria-label="Customise"
            className="flex gap-1 rounded-full border bg-card p-1"
          >
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => choose(t)}
                className={cn(
                  "flex-1 rounded-full px-3 py-1.5 text-sm",
                  tab === t && "bg-ring text-primary-foreground",
                )}
              >
                {t}
              </button>
            ))}
          </div>
          {showFengShui && (
            <FengShuiCard
              doc={doc}
              picked={picked}
              chart={chart}
              aiming={aimingNorth}
              onAim={setChangingNorth}
              year={fsYear}
              onYear={setFsYear}
              slot={fsSlot}
              onSlot={setFsSlot}
              dispatch={dispatch}
            />
          )}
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
          <OpeningCard
            doc={doc}
            open={opened}
            picked={picked}
            dispatch={dispatch}
          />
          <ApplianceCard
            doc={shown}
            picked={picked}
            dispatch={dispatch}
            onTune={setTuning}
            onRemoved={() => setPicked(null)}
          />
          <div className="flex min-h-0 flex-col rounded-2xl border bg-card p-4">
            {tab === "Walls" && (
              <WallsTab
                doc={doc}
                picked={picked}
                onPick={setPicked}
                dispatch={dispatch}
                suggest={suggest}
              />
            )}
            {tab === "Rooms" && (
              <RoomsTab
                found={found}
                infoOf={described?.of ?? []}
                room={
                  openRoom !== null && openRoom < roomCount ? openRoom : null
                }
                onRoom={(r) => {
                  setOpenRoom(r);
                  if (r !== null) goTo(r);
                }}
                onChange={changeRoom}
                onReset={resetRoom}
                dividers={dividers.length}
                drawing={drawing && { started: !!drawing.from }}
                onDraw={() => {
                  setDrawing((d) => (d ? null : { from: null }));
                  setPicked(null);
                }}
                onRemoveDivider={(i) =>
                  onDividers((ds) => ds.filter((_, n) => n !== i))
                }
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
              <FurnitureTab
                doc={doc}
                found={found}
                room={room}
                picked={picked}
                onPick={setPicked}
                dispatch={dispatch}
              />
            )}
          </div>
          {tab === "Walls" && <PanelCard doc={doc} />}
          {/* Back and Next step through the tabs, then on to the price. */}
          <StepNav
            back={
              tabAt === 0
                ? { href: "/quiz" }
                : { onClick: () => choose(TABS[tabAt - 1]) }
            }
            next={
              tabAt < TABS.length - 1
                ? {
                    label: `Next: ${TABS[tabAt + 1]}`,
                    onClick: () => choose(TABS[tabAt + 1]),
                  }
                : { label: "Next: Buy / price", href: "/buy" }
            }
          />
        </aside>
      </div>
    </div>
  );
}
