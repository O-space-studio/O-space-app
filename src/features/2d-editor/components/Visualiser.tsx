"use client";

import { Camera, Footprints, Magnet } from "lucide-react";
import dynamic from "next/dynamic";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";
import { useAdvanced } from "@/lib/mode";
import type { Appliance, Furniture, Light, Socket } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/lib/ui/tabs";
import { Toggle } from "@/lib/ui/toggle";
import { withCover } from "@/lib/ui/loading-cover";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { JourneyNav, NAV_SPACE } from "@/lib/ui/journey-nav";
import { GLASS } from "@/lib/ui/glass";
import { StepNav } from "@/lib/ui/step-nav";
import { useFlatCanvas } from "./useFlatCanvas";
import { cn } from "@/lib/utils";
import { openness, placed, type Wind } from "../airflow";
import type { Ideas } from "../ideas";
import { LIGHTINGS, type Lighting } from "../lighting";
import { describeFound, detectRooms, nameRooms } from "../rooms";
import type { RoomDivider, RoomInfo, RoomTag } from "../roomTypes";
import { type Action } from "../state";
import type { Doc, Picked } from "../types";
import { AirflowCard } from "./AirflowCard";
import type { RoomTemp } from "./ViewDescription";
import { ApplianceCard } from "./ApplianceCard";
import { FloorsTab, type FloorRoom } from "./FloorsTab";
import { FurnitureTab } from "./FurnitureTab";
import { OpeningCard } from "./OpeningCard";
import { SidePanel } from "./SidePanel";
import { IdeasTab } from "./IdeasTab";
import { LightsTab } from "./LightsTab";
import { PlugsTab } from "./PlugsTab";
import { RoomMinimap } from "./RoomMinimap";
import { useAirflow } from "./useAirflow";
import { hasHeat, type CoolMode, type Heat } from "../analysis";
import { WallLegend } from "./WallLegend";
import { STAGE_BAR } from "./check/ViewSwitcher";
import type { PhotoCamera } from "./View3D";
import { ViewBusy } from "./ViewBusy";
import { PhotoViewer } from "./PhotoViewer";
import { PhotosTab } from "./PhotosTab";
import { useTryLooks } from "./useTryLooks";
import {
  compareWith,
  pickVersion,
  type useWalkPhotos,
  versionMaking,
} from "./useWalkPhotos";
import { Tour } from "./Tour";
import { ZoomControl } from "./ZoomControl";
import { WallsTab } from "./WallsTab";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => <ViewBusy cover label="Building your home in 3D…" />,
});

/** No rooms described yet: a stable empty list for the style card. */
const NO_ROOM_INFO: readonly (RoomInfo | null)[] = [];

const TABS = [
  "Ideas",
  "Walls",
  "Floors",
  "Plugs",
  "Furniture",
  "Lights",
  "Photos",
] as const;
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
  tour,
  extra,
  walkPhotos,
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
  /** The page's help button, beside the logo. */
  tour?: ReactNode;
  /** More buttons for the bar, like Export. */
  extra?: ReactNode;
  /** Photos taken while walking: kept by the editor, so going to 2D and back keeps them. */
  walkPhotos: ReturnType<typeof useWalkPhotos>;
}) {
  // The panel's tab: what's being finished. One step of the journey, not
  // a part of it, so the tabs can be used in any order.
  const [tab, setTab] = useState<Tab>("Ideas");
  const [picked, setPicked] = useState<Picked>(null);
  useFlatCanvas();
  const [lowPlan, setLowPlan] = useState(false);
  /** Walking through the home at eye height. */
  const [walking, setWalking] = useState(false);
  const [walkPaused, setWalkPaused] = useState(true);
  /** The Ideas tab's AI styles, and the pieces the last applied one added. */
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [ideaPieces, setIdeaPieces] = useState<Furniture[]>([]);
  /** A look whose walls the Walls tab shows without it being applied. */
  const [curated, setCurated] = useState<string | null>(null);
  /** The photo shown over the 3D view, or null for the view itself. */
  const [viewing, setViewing] = useState<number | null>(null);
  const viewingPhoto = walkPhotos.photos.find((p) => p.id === viewing);
  /** Which version of that photo: "3d", "real" or a look's id. */
  const [shown, setShown] = useState("real");
  /** The version compared with it on a slider, or null for none. */
  const [against, setAgainst] = useState<string | null>(null);
  const view = (id: number) => {
    setViewing(id);
    setShown("real");
    setAgainst(null);
  };
  /** A copy of the home in another look, shown while its photo is taken. */
  const [preview, setPreview] = useState<Doc | null>(null);
  /** Takes a photo of the walk-through, while walking. */
  const camera = useRef<PhotoCamera | null>(null);
  // The Ideas tab's AI styling, which takes a while.
  const [styling, setStyling] = useState(false);
  const [snapWalls, setSnapWalls] = useState(false);
  const [lighting, setLighting] = useState<Lighting>("day");
  // Which of Airflow and Temperature is on, if either, and Temperature's reading.
  const [lensOn, setLens] = useState<"speed" | "temp" | null>(
    startWithAir ? "speed" : null,
  );
  // Airflow and Temperature, and adding aircons and fans with them, are
  // Advanced mode tools; leaving it turns them off.
  const advanced = useAdvanced();
  const lens = advanced ? lensOn : null;
  const [coolMode, setCoolMode] = useState<CoolMode>("feels");
  const heat: Heat | null =
    lens === "temp" && coolMode === "feels" ? "feels" : lens;
  const [wind, setWind] = useState<Wind>("N");
  const [placingOn, setPlacing] = useState<Appliance["type"] | null>(null);
  const placing = advanced ? placingOn : null;
  const [placingLight, setPlacingLight] = useState<Light["type"] | null>(null);
  const [lightTone, setLightTone] = useState<Light["tone"]>("warm-white");
  const [placingSocket, setPlacingSocket] = useState<Socket["type"] | null>(
    null,
  );
  // A 3D drag in progress, so it makes one undo step.
  const dragging = useRef(false);
  // The room the Floors tab edits ("all" or one), and the one furniture goes in.
  const [floorAt, setFloorRoom] = useState<FloorRoom>("all");
  const [roomAt, setRoom] = useState(0);
  const [focus, setFocus] = useState<{
    key: number;
    room: { centre: { x: number; y: number }; radius: number } | null;
  } | null>(null);

  const { walls, openings, nodes, scale, ceilingHeightM, appliances } = doc;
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
  const tryLooks = useTryLooks({
    camera,
    doc,
    found,
    of: described?.of ?? NO_ROOM_INFO,
    analysis: described?.analysis ?? null,
    ideas,
    onIdeas: setIdeas,
    ideaPieces,
    walkPhotos,
    onPreview: setPreview,
  });
  const airOn = heat !== null;
  const airflow = useAirflow(geometry, wind, airOn);
  // With nothing to colour by, the floor stays plain.
  const blank = !!airflow && !!heat && !hasHeat(airflow.current, heat);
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

  const [zoom, setZoom] = useState<{ key: number; level: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomTo = (level: number) =>
    setZoom((z) => ({ key: (z?.key ?? 0) + 1, level }));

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

  // A pop-up over the legend, which then can't be clicked or tabbed to.
  const covered =
    airOn ||
    (picked?.kind === "opening" &&
      doc.openings.some((o) => o.id === picked.id));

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
    // A photo shows only while its tab is open.
    if (next !== "Photos") setViewing(null);
    setPicked(null);
    setPlacing(null);
    setPlacingSocket(null);
  };

  const pickedFurniture = picked?.kind === "furniture";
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
          t.isContentEditable ||
          // A dialog over the view, like the tour: Esc closes it, and
          // Backspace there mustn't delete the picked piece.
          t.closest('[role="dialog"]'))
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
    // The header and the Back and Next bar float over the page; the page's
    // padding keeps its content clear of them. Stacked on smaller screens,
    // the page grows with its content.
    <div
      className={cn(
        "relative flex min-h-dvh flex-col lg:h-dvh",
        // By day the 3D view is see-through, so this shows behind it. Glass
        // is nearly solid against the dark sky, so its text stays readable.
        lighting === "day"
          ? "[background:var(--canvas-bg-3d)]"
          : "bg-background [--panel-opacity:94%]",
      )}
      style={
        lighting === "day"
          ? undefined
          : { backgroundColor: LIGHTINGS[lighting].sky }
      }
    >
      <JourneyNav
        overlay
        current="3d"
        actions={{ editor: onBack, analyse: onAnalyse }}
        onSave={onSave}
        saved={saved}
        tour={tour}
        extra={extra}
      />
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-4 pb-20 lg:flex-row",
          NAV_SPACE,
        )}
      >
        <section className="flex min-h-96 min-w-0 flex-1 flex-col">
          {/* No heading or looks above: the 3D view runs the full height, level with the panel. */}
          <div id="view-3d" className="relative min-h-80 flex-1">
            <View3D
              doc={preview ?? doc}
              open={opened}
              picked={picked}
              onPick={(p) => {
                // The tab that edits what was clicked: a door or wall face
                // takes a finish, like furniture and plugs have their own tab.
                // Switch first: choose() clears the pick.
                const door =
                  p?.kind === "opening" &&
                  doc.openings.some((o) => o.id === p.id && o.type === "door");
                // With the airflow on, a door is opened or shut from its
                // card, so stay on this tab.
                const target: Tab | null =
                  p?.kind === "furniture"
                    ? "Furniture"
                    : p?.kind === "socket"
                      ? "Plugs"
                      : p?.kind === "face" || (door && !airOn)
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
              placingLight={tab === "Lights" && placingLight !== null}
              onPlaceLight={(at) => {
                if (!placingLight) return;
                dispatch({
                  type: "place-light",
                  light: { type: placingLight, ...at, tone: lightTone },
                });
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
              onZoomLevel={setZoomLevel}
              lowPlan={lowPlan}
              snapToWalls={snapWalls}
              socketPads={tab === "Plugs"}
              dividers={dividers}
              lighting={lighting}
              airflow={blank ? null : (airflow?.current ?? null)}
              heat={heat ?? "speed"}
              walking={walking}
              onStopWalking={() => setWalking(false)}
              onWalkPaused={setWalkPaused}
              onPhoto={(shot, pose) => {
                choose("Photos");
                view(walkPhotos.add(shot, pose, doc, lighting));
              }}
              cameraRef={camera}
            />
            {walking && (
              <div className="pointer-events-none absolute inset-x-3 bottom-16 z-10 mx-auto flex w-fit max-w-full items-center gap-2">
                <p
                  role="status"
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-center text-xs text-muted-foreground",
                    GLASS,
                  )}
                >
                  {walkPaused
                    ? "Click the view to walk · P to take a photo · Esc to stop"
                    : "Mouse to look around · WASD or arrows to walk · Shift to run · P to take a photo · Esc to pause"}
                </p>
                {/* With the mouse free, a button too; while looking, only P works. */}
                {walkPaused && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="pointer-events-auto rounded-full shadow-xs"
                    onClick={() => camera.current?.snap()}
                  >
                    <Camera />
                    Take photo
                  </Button>
                )}
              </div>
            )}
            {/* The worker's first frame takes a moment; the scene stays usable meanwhile. */}
            {airOn && !airflow && <ViewBusy label="Working out the airflow…" />}
            {styling && <ViewBusy label="Styling your home…" />}
            {/* Down the right: the view's buttons, then the legend, with any
                pop-up dropping over it. Clear of the zoom buttons. */}
            <div className="pointer-events-none absolute top-3 right-3 bottom-16 left-3 z-10 flex flex-col items-end gap-2">
              <div className="flex flex-wrap justify-end gap-1.5 *:pointer-events-auto *:shrink-0">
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
                  {advanced &&
                    (
                      [
                        ["speed", "Airflow"],
                        ["temp", "Temperature"],
                      ] as const
                    ).map(([id, label]) => (
                      <Toggle
                        key={id}
                        size="sm"
                        pressed={lens === id}
                        onPressedChange={(on) => {
                          setLens(on ? id : null);
                          setPlacing(null);
                        }}
                      >
                        {label}
                      </Toggle>
                    ))}
                </div>
                <div
                  role="group"
                  aria-label="Walk through"
                  className={cn("flex items-center gap-0.5", STAGE_BAR)}
                >
                  <Toggle
                    size="sm"
                    pressed={walking}
                    onPressedChange={(on) =>
                      withCover(() => {
                        setWalking(on);
                        setPicked(null);
                        setPlacing(null);
                        setPlacingSocket(null);
                      })
                    }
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
                </div>
                {/* Only furniture snaps, so only shown with a piece picked.
                    It stays on for drags while hidden. */}
                {pickedFurniture && (
                  <div id="snap-walls" className={STAGE_BAR}>
                    <Toggle
                      size="sm"
                      pressed={snapWalls}
                      onPressedChange={setSnapWalls}
                    >
                      <Magnet aria-hidden />
                      Snap to walls
                    </Toggle>
                  </div>
                )}
              </div>
              <div className="relative min-h-0 w-72 max-w-full flex-1">
                <div
                  inert={covered}
                  className="pointer-events-auto absolute top-0 right-0"
                >
                  {!walking && <WallLegend />}
                </div>
                {covered && (
                  <div className="relative flex max-h-full flex-col gap-2 overflow-y-auto *:pointer-events-auto *:shrink-0">
                    <OpeningCard
                      doc={doc}
                      open={opened}
                      picked={picked}
                      dispatch={dispatch}
                      onClose={() => setPicked(null)}
                    />
                    {heat && (
                      <AirflowCard
                        airflow={airflow}
                        wind={wind}
                        onWind={setWind}
                        placing={placing}
                        onPlacing={setPlacing}
                        heat={heat}
                        onCoolMode={setCoolMode}
                        roomTemps={roomTemps}
                        doc={doc}
                        dispatch={dispatch}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
            {preview && (
              // Hides the other look while its photo is taken.
              <div className="absolute inset-0 z-40">
                <ViewBusy cover label="Setting up your looks…" />
              </div>
            )}
            {viewingPhoto && (
              <PhotoViewer
                version={pickVersion(viewingPhoto, shown)}
                against={
                  compareWith(
                    viewingPhoto,
                    pickVersion(viewingPhoto, shown),
                    against,
                  ) ?? undefined
                }
                making={versionMaking(viewingPhoto, shown)}
                n={walkPhotos.photos.indexOf(viewingPhoto) + 1}
                of={walkPhotos.photos.length}
                onClose={() => setViewing(null)}
              />
            )}
            {/* No zooming while walking. */}
            {!walking && (
              <div className="absolute right-3 bottom-3 z-10">
                {/* The same controls as the plan's zoom. */}
                <ZoomControl
                  level={zoomLevel}
                  onLevel={zoomTo}
                  onFit={() => goTo(null)}
                  fitLabel="Show the whole home"
                />
              </div>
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
          rowAt="lg"
          label="Finish your design"
          className={cn("md:max-lg:max-h-[55vh]")}
          flushTop
        >
          {/* Stays in view while the panel scrolls, flush with the panel's
              rounded top. The blur band covers whatever scrolls under it,
              and the tabs sit on top of it. */}
          <div className="sticky top-0 z-10 -mx-5 overflow-hidden rounded-t-2xl px-5 pt-5 pb-4">
            <div
              aria-hidden
              className="absolute inset-0 -z-10 bg-background/(--panel-opacity) backdrop-blur-lg [mask-image:linear-gradient(to_bottom,black_80%,transparent)]"
            />
            <Tabs
              ref={tabBar}
              value={tab}
              onValueChange={(v) => choose(v as Tab)}
              // A box that hugs the tabs.
              className="relative rounded-xl bg-muted p-1 shadow-xs"
            >
              {/* On a narrow panel the tabs wrap onto a second row. */}
              <TabsList
                aria-label="Customise"
                className="w-full flex-wrap bg-transparent group-data-horizontal/tabs:h-auto"
              >
                {TABS.map((t) => (
                  <TabsTrigger key={t} value={t} className="h-7 flex-auto">
                    {t}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
          <ApplianceCard
            doc={doc}
            picked={picked}
            dispatch={dispatch}
            onRemoved={() => setPicked(null)}
          />
          <div ref={tabCard} className="flex grow flex-col">
            {tab === "Walls" && (
              <WallsTab
                doc={doc}
                picked={picked}
                onPick={setPicked}
                dispatch={dispatch}
                lookId={curated}
                onIdeas={() => {
                  setCurated(null);
                  choose("Ideas");
                }}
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
            {tab === "Ideas" && (
              <IdeasTab
                dispatch={dispatch}
                doc={doc}
                found={found}
                of={described?.of ?? NO_ROOM_INFO}
                analysis={described?.analysis ?? null}
                ideas={ideas}
                onIdeas={setIdeas}
                added={ideaPieces}
                onAdded={setIdeaPieces}
                onApplied={() => setCurated(null)}
                onSeeWalls={(id) => {
                  setCurated(id);
                  choose("Walls");
                }}
                onBusy={setStyling}
              />
            )}
            {tab === "Furniture" && (
              <FurnitureTab
                doc={doc}
                found={found}
                room={room}
                onRoom={goTo}
                picked={picked}
                onPick={setPicked}
                dispatch={dispatch}
              />
            )}
            {tab === "Photos" && (
              <PhotosTab
                photos={walkPhotos.photos}
                viewing={viewing}
                shown={shown}
                against={against}
                onView={view}
                onShow={setShown}
                onAgainst={setAgainst}
                onMakeReal={walkPhotos.makeReal}
                onTryLooks={tryLooks}
                canTry={walking && !preview}
              />
            )}
            {tab === "Lights" && (
              <LightsTab
                doc={doc}
                found={found}
                of={described?.of ?? NO_ROOM_INFO}
                placing={placingLight}
                onPlacing={(t) => {
                  setPlacingLight(t);
                  setPicked(null);
                }}
                tone={lightTone}
                onTone={setLightTone}
                dispatch={dispatch}
              />
            )}
          </div>
          {/* Back and Next step through the tabs, then on to the price. */}
          <StepNav
            back={{ href: "/quiz" }}
            next={{ label: "Next: Buy / price", href: "/buy" }}
          />
        </SidePanel>
      </div>
      {/* The first time a piece is picked: where Snap to walls is. */}
      {pickedFurniture && !walking && (
        <Tour id="furniture" replay={false} onClose={() => {}} />
      )}
    </div>
  );
}
