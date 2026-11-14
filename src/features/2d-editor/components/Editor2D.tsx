"use client";

import {
  Compass,
  FilePlus,
  Layers,
  Upload,
  Wind as WindIcon,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { FloorplanDraft, Layout, type Appliance } from "@/lib/schema";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { updateJourney } from "@/lib/journey";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { TooltipProvider } from "@/lib/ui/tooltip";
import { openness, type Wind } from "../airflow";
import { cn } from "@/lib/utils";
import { computeFaces } from "../faces";
import { chartFor, fengShuiYear, remedy } from "../fengshui";
import { LIGHTINGS, type Lighting } from "../lighting";
import { deleteNode, deleteOpening, deleteWall } from "../ops";
import { placeFromMeasurement } from "../partition";
import { loadPlan, savePlan, takeArrival } from "../persist";
import { parseEditorFile, type EditorFile } from "../schema";
import { SAMPLES } from "../samples";
import { docToLayout, initialState, reducer } from "../state";
import {
  emptyDoc,
  type Anchor,
  type Picked,
  type Ruler,
  type Selection,
  type Settings,
  type Tool,
} from "../types";
import { EditorCanvas, type CanvasHandle } from "./EditorCanvas";
import { AirflowCard } from "./AirflowCard";
import { FengShuiCard, sectorOfFace } from "./FengShuiCard";
import { ApplianceCard, type Tuning } from "./ApplianceCard";
import { LengthBox } from "./LengthBox";
import { MaterialCard } from "./MaterialCard";
import { MeasureCard } from "./MeasureCard";
import { OpeningCard } from "./OpeningCard";
import { PanelCard } from "./PanelCard";
import { RoomCard } from "./RoomCard";
import { SelectionCard } from "./SelectionCard";
import { SidePanel } from "./SidePanel";
import { Toolbar, type View } from "./Toolbar";
import { ToolPalette } from "./ToolPalette";
import { useAirflow } from "./useAirflow";
import type { FengShuiView, Heat } from "./View3D";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => (
    <p className="p-4 text-sm text-muted-foreground">Loading 3D view…</p>
  ),
});

const HINT_3D =
  "Drag to turn the view, right-drag to pan, scroll to zoom. Click a face of a wall you drew to choose its finish, or a door or window to open it.";

const INITIAL_SETTINGS: Settings = {
  showDimensions: false,
  thickness: 8,
  showUnderlay: true,
};

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  w: "wall",
  d: "door",
  n: "window",
  p: "node",
  m: "measure",
  c: "calibrate",
};

function hintFor(tool: Tool, drawing: boolean, scaleKnown: boolean) {
  switch (tool) {
    case "select":
      return "Click to select. Drag a wall to slide it sideways (the gap to the next wall snaps to whole centimetres). Drag a point or a door/window to move it. Drag empty space to pan, scroll to zoom.";
    case "wall":
      return drawing
        ? "Click where the wall ends, or type its length. Lengths are measured from the wall surface it starts on. Ending on a wall finishes; Esc to stop."
        : "Click the wall surface a new wall should come out of (it lights up), or a point. Walls run straight across or straight up and down the plan.";
    case "node":
      return "Click on a wall to drop a point there. The wall is split in two, so you can start a new wall from it.";
    case "door":
    case "window":
      return "Hover a wall and click to place. Only walls you drew can take new openings.";
    case "measure":
      return scaleKnown
        ? "Click two points to measure. Points snap to wall surfaces and corners; the lit-up surface is the one you are measuring along."
        : "Set the scale to measure.";
    case "calibrate":
      return "Click two points a known distance apart, then type the real length in the panel.";
  }
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function Editor2D() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [drawFrom, setDrawFrom] = useState<Anchor | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // Which side of a measured mark a new wall goes; reset with each measurement.
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState<View>("2d");
  const [picked, setPicked] = useState<Picked>(null);
  const [lowPlan, setLowPlan] = useState(false);
  const [lighting, setLighting] = useState<Lighting>("day");
  const [showAir, setShowAir] = useState(false);
  const [wind, setWind] = useState<Wind>("N");
  const [placing, setPlacing] = useState<Appliance["type"] | null>(null);
  const [heat, setHeat] = useState<Heat>("speed");
  const [showFengShui, setShowFengShui] = useState(false);
  // Only read in the 3D view, which never renders on the server.
  const [fsYear, setFsYear] = useState(() => fengShuiYear(new Date()));
  const [fsSlot, setFsSlot] = useState<number | null>(null);
  const [changingNorth, setChangingNorth] = useState(false);
  // A floor fan's slider mid-drag: shown and simulated, not yet kept.
  const [tuning, setTuning] = useState<Tuning | null>(null);
  // Showing the start options again (from the nav bar) over the current plan.
  const [choosing, setChoosing] = useState(false);
  const canvas = useRef<CanvasHandle>(null);
  const lengthInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const planInput = useRef<HTMLInputElement>(null);

  const { doc, phase } = state;
  const message = state.error ?? notice;
  const no3d =
    phase !== "edit"
      ? "Confirm the plan first"
      : !doc.scale || doc.ceilingHeightM === null
        ? "Set the scale and ceiling height first"
        : null;
  // Undo can take the scale or height away again; then 2D is all there is.
  const in3d = view === "3d" && !no3d;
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
  const airDoc = useMemo(
    () => ({
      ...emptyDoc,
      walls,
      openings,
      nodes,
      scale,
      ceilingHeightM,
      appliances,
    }),
    [walls, openings, nodes, scale, ceilingHeightM, appliances],
  );
  const opened = useMemo(
    () => (in3d ? openness(airDoc) : new Map<string, number>()),
    [in3d, airDoc],
  );
  const airflow = useAirflow(airDoc, wind, in3d && showAir);
  const { northDeg } = doc;
  const chart = useMemo(
    () =>
      in3d && showFengShui ? chartFor(airDoc, northDeg ?? 0, fsYear) : null,
    [in3d, showFengShui, airDoc, northDeg, fsYear],
  );
  const known = northDeg !== undefined;
  const aimingNorth = showFengShui && (changingNorth || !known);
  const fengShui = useMemo<FengShuiView | null>(
    () => chart && { chart, known, selected: known ? fsSlot : null },
    [chart, known, fsSlot],
  );
  const pickedFace = picked?.kind === "face" ? picked.surface : null;
  // Finishes that suit the part of the grid the clicked wall face is in.
  const suggest = useMemo(() => {
    if (!chart || !known || !pickedFace) return null;
    const sector = sectorOfFace(chart, pickedFace);
    if (!sector || sector.missing || !sector.roomy) return null;
    return { palace: sector.palace, ...remedy(sector.star) };
  }, [chart, known, pickedFace]);
  /** A click in 3D. With the feng shui lens on, a wall face also picks its part of the grid. */
  const pick = (next: Picked) => {
    setPicked(next);
    if (chart && known && !aimingNorth && next?.kind === "face") {
      const sector = sectorOfFace(chart, next.surface);
      if (sector) setFsSlot(sector.slot);
    }
  };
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
  // Temperature only exists with an aircon.
  const shownHeat = airflow?.current.temp ? heat : "speed";
  // Where the plan is, as the parts of the Editor step in the nav bar.
  const planAt = phase === "empty" ? 0 : phase === "review" ? 1 : no3d ? 2 : 3;
  const editorParts = {
    labels: ["Plan", "Check", "Scale & height"],
    at: choosing ? 0 : planAt,
    // Plan reopens the start options; from there, the plan's own part goes back to it.
    canSelect: (i: number) =>
      choosing ? i === Math.min(planAt, 2) : i === 0 && phase !== "empty",
    onSelect: (i: number) => setChoosing(i === 0),
  };

  const updateRuler = (next: Ruler | null) => {
    setRuler(next);
    setFlipped(false);
  };

  const placement =
    tool === "measure" && ruler?.b
      ? placeFromMeasurement(
          doc,
          computeFaces(doc),
          ruler,
          settings.thickness,
          flipped,
        )
      : null;

  // A card shows in the bottom-right corner while measuring or typing a length.
  const bottomCard =
    (tool === "measure" && !!ruler?.b) ||
    (tool === "wall" && !!drawFrom && !!doc.scale);

  /** Switch to drawing a wall that starts where the measurement put it. */
  const startWallFromMeasurement = () => {
    if (!placement) return;
    setTool("wall");
    updateRuler(null);
    setDrawFrom({ x: placement.anchor.x, y: placement.anchor.y });
    setNotice(null);
  };

  const selectTool = useCallback(
    (next: Tool) => {
      if (next === "measure" && !doc.scale) {
        setNotice("Set the scale first, then measuring will work.");
        return;
      }
      setTool(next);
      setRuler(null);
      setDrawFrom(null);
      setNotice(null);
    },
    [doc.scale],
  );

  const open = (file: EditorFile) => {
    setChoosing(false);
    dispatch(
      file.kind === "draft"
        ? { type: "load-draft", draft: file.draft }
        : { type: "load-layout", layout: file.layout },
    );
    setSelection(null);
    setTool("select");
    setRuler(null);
    setDrawFrom(null);
    setNotice(null);
    setView("2d");
    setPicked(null);
    setSettings((s) => ({ ...s, showUnderlay: true }));
  };

  // Pick up the plan saved before visiting another step (the style quiz),
  // and open what that step asked for: 3D, with its look on the walls.
  // The tab's storage and URL can only be read after hydration, so this
  // effect sets state once on mount; that's what the rule below warns about.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const arrival = takeArrival();
    const saved = loadPlan();
    if (!saved) {
      if (arrival.view === "3d") {
        setNotice("Draw and confirm your plan first, then come back for 3D.");
      }
      return;
    }
    dispatch({ type: "load-layout", layout: saved });
    if (arrival.view !== "3d") return;
    if (!saved.scale || saved.ceilingHeightM === null) {
      setNotice("Set the scale and ceiling height first, then open 3D.");
      return;
    }
    if (arrival.look) dispatch({ type: "apply-look", lookId: arrival.look });
    setView("3d");
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Keep the confirmed plan in this tab, so it survives the other steps.
  useEffect(() => {
    if (phase === "edit") savePlan(doc);
  }, [doc, phase]);

  // Open the quiz in the nav bar once the plan is ready for it. Skipped until
  // the saved plan has had its chance to load, so it doesn't flicker shut.
  const planReady = !no3d;
  useEffect(() => {
    if (state.loadId === 0) return;
    updateJourney((j) => (j.planReady === planReady ? j : { ...j, planReady }));
  }, [planReady, state.loadId]);

  const switchView = (next: View) => {
    setView(next);
    setPicked(null);
    setPlacing(null);
    setSelection(null);
    setRuler(null);
    setDrawFrom(null);
  };

  const loadSample = (id: string) => {
    const sample = SAMPLES.find((s) => s.id === id);
    if (sample) open(sample.load());
  };

  const newBlank = () => {
    setChoosing(false);
    dispatch({ type: "new-blank" });
    setView("2d");
    setPicked(null);
    setSelection(null);
    setTool("select");
    setRuler(null);
    setDrawFrom(null);
    setNotice(null);
  };

  const openJson = async (file: File) => {
    try {
      open(parseEditorFile(await file.text()));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't open that file.");
    }
  };

  /** Send an image to the floor plan reader and open its draft for review. */
  const readPlan = async (file: File) => {
    setReading(true);
    setNotice(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/plans/vectorize", { method: "POST", body });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const error = (json as { error?: unknown } | null)?.error;
        setNotice(
          typeof error === "string"
            ? error
            : "Reading floor plans isn't available here.",
        );
        return;
      }
      open({ kind: "draft", draft: FloorplanDraft.parse(json) });
    } catch {
      setNotice("Couldn't read that floor plan.");
    } finally {
      setReading(false);
    }
  };

  const addUnderlay = (file: File) => {
    const reader = new FileReader();
    reader.onerror = () => setNotice("Couldn't read that image.");
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onerror = () => setNotice("That doesn't look like an image.");
      img.onload = () => {
        const underlay = {
          src,
          width: img.naturalWidth,
          height: img.naturalHeight,
          opacity: 0.4,
        };
        if (doc.walls.length === 0) {
          // Nothing drawn yet: start a fresh layout so the view fits the image.
          open({
            kind: "layout",
            layout: Layout.parse({
              version: 3,
              scale: doc.scale,
              ceilingHeightM: doc.ceilingHeightM,
              nodes: [],
              walls: [],
              openings: [],
              underlay,
            }),
          });
        } else {
          dispatch({ type: "set-underlay", underlay });
          setSettings((s) => ({ ...s, showUnderlay: true }));
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  const exportLayout = () => {
    try {
      download(
        "floor-plan-layout.json",
        JSON.stringify(docToLayout(doc), null, 2),
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't export the layout.");
    }
  };

  const deleteSelected = () => {
    if (!selection) return;
    const op =
      selection.kind === "wall"
        ? deleteWall(doc, phase, selection.id)
        : selection.kind === "node"
          ? deleteNode(doc, phase, selection.id)
          : deleteOpening(doc, phase, selection.id);
    if (!op.ok) {
      setNotice(op.error);
      return;
    }
    dispatch({ type: "delete", kind: selection.kind, id: selection.id });
    setSelection(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      } else if ((e.ctrlKey || e.metaKey) && key === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (in3d) {
        if (key === "escape") {
          setPicked(null);
          setPlacing(null);
        }
      } else if (key === "escape") {
        setNotice(null);
        dispatch({ type: "dismiss-error" });
        if (drawFrom) setDrawFrom(null);
        else if (ruler) updateRuler(null);
        else setSelection(null);
      } else if (key === "enter") {
        setDrawFrom(null);
      } else if (key === "delete" || key === "backspace") {
        deleteSelected();
      } else if (tool === "wall" && drawFrom && /^[0-9.]$/.test(key)) {
        // Typing a number while drawing goes straight into the length box.
        lengthInput.current?.focus();
      } else if (key === "x" && placement) {
        setFlipped((f) => !f);
      } else if (key === "f") {
        canvas.current?.fit();
      } else if (TOOL_KEYS[key]) {
        selectTool(TOOL_KEYS[key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col bg-background">
        {in3d ? (
          <JourneyNav
            current="3d"
            actions={{ editor: () => switchView("2d") }}
          />
        ) : (
          <JourneyNav
            current="editor"
            parts={editorParts}
            actions={{ "3d": () => switchView("3d") }}
          />
        )}
        <Toolbar
          phase={phase}
          canUndo={state.past.length > 0}
          canRedo={state.future.length > 0}
          onUndo={() => dispatch({ type: "undo" })}
          onRedo={() => dispatch({ type: "redo" })}
          onFit={() => canvas.current?.fit()}
          onZoomIn={() => canvas.current?.zoomIn()}
          onZoomOut={() => canvas.current?.zoomOut()}
          onLoadSample={loadSample}
          onOpenFile={() => jsonInput.current?.click()}
          onAddUnderlay={() => imageInput.current?.click()}
          onNewBlank={newBlank}
          onExport={exportLayout}
          view={in3d ? "3d" : "2d"}
          no3d={no3d}
          onView={switchView}
        />

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <main className="relative min-h-64 min-w-0 flex-1">
            {in3d ? (
              <>
                <View3D
                  doc={shown}
                  open={opened}
                  picked={picked}
                  onPick={pick}
                  placing={placing}
                  onPlace={(appliance) => {
                    dispatch({ type: "place-appliance", appliance });
                    setPlacing(null);
                  }}
                  lowPlan={lowPlan}
                  lighting={lighting}
                  airflow={airflow?.current ?? null}
                  heat={shownHeat}
                  fengShui={fengShui}
                  aim={aimingNorth ? pickedFace : null}
                  onFloor={pickZone}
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
                </div>
              </>
            ) : (
              <EditorCanvas
                key={state.loadId}
                ref={canvas}
                state={state}
                dispatch={dispatch}
                tool={tool}
                settings={settings}
                selection={selection}
                onSelect={setSelection}
                ruler={ruler}
                onRuler={updateRuler}
                drawFrom={drawFrom}
                onDrawFrom={setDrawFrom}
                partition={placement}
                onNotice={setNotice}
              />
            )}

            {(phase === "empty" || choosing) && (
              <div
                className={cn(
                  "pointer-events-none absolute inset-0 flex items-center justify-center p-6",
                  // Over a plan, veil it so the canvas can't be used underneath.
                  choosing &&
                    "pointer-events-auto z-10 bg-background/70 backdrop-blur-sm",
                )}
              >
                <Card className="pointer-events-auto w-full max-w-sm">
                  <CardHeader>
                    <CardTitle>Open a floor plan</CardTitle>
                    <CardDescription>
                      Upload a floor plan to trace, try the sample, or start
                      from scratch.
                      {choosing && " Picking one replaces your current plan."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <Button onClick={() => loadSample(SAMPLES[0].id)}>
                      <Layers /> Try the sample plan
                    </Button>
                    <Button
                      variant="outline"
                      disabled={reading}
                      onClick={() => planInput.current?.click()}
                    >
                      <Upload />{" "}
                      {reading ? "Reading floor plan…" : "Upload a floor plan"}
                    </Button>
                    <Button variant="outline" onClick={newBlank}>
                      <FilePlus /> Start blank
                    </Button>
                    {choosing && (
                      <Button
                        variant="ghost"
                        onClick={() => setChoosing(false)}
                      >
                        Keep my current plan
                      </Button>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {message && (
              <div className="absolute inset-x-3 top-3 mx-auto max-w-md">
                <Alert variant="destructive" className="pr-9 shadow-sm">
                  <AlertDescription className="text-destructive">
                    {message}
                  </AlertDescription>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Dismiss"
                    className="absolute top-1.5 right-1.5"
                    onClick={() => {
                      setNotice(null);
                      dispatch({ type: "dismiss-error" });
                    }}
                  >
                    <X />
                  </Button>
                </Alert>
              </div>
            )}

            {phase !== "empty" && !in3d && (
              <ToolPalette
                tool={tool}
                scaleKnown={!!doc.scale}
                onTool={selectTool}
              />
            )}

            {phase !== "empty" && !in3d && (
              <div className="absolute top-3 right-3 w-72 max-w-[calc(100%-5.5rem)] empty:hidden">
                <SelectionCard
                  doc={doc}
                  phase={phase}
                  selection={selection}
                  dispatch={dispatch}
                  onSelect={setSelection}
                />
              </div>
            )}

            {!in3d && tool === "measure" && ruler?.b && (
              <div className="absolute right-3 bottom-3">
                <MeasureCard
                  doc={doc}
                  ruler={ruler}
                  placement={placement}
                  onFlip={() => setFlipped((f) => !f)}
                  onStartWall={startWallFromMeasurement}
                  onClear={() => updateRuler(null)}
                />
              </div>
            )}

            {!in3d && tool === "wall" && drawFrom && doc.scale && (
              <div className="absolute right-3 bottom-3">
                <LengthBox
                  inputRef={lengthInput}
                  onPlace={(m) => {
                    const problem = canvas.current?.placeWall(m) ?? null;
                    // Back to the canvas, ready for the next wall in the chain.
                    if (!problem) lengthInput.current?.blur();
                    return problem;
                  }}
                />
              </div>
            )}

            {phase !== "empty" && (
              <p
                className={`pointer-events-none absolute bottom-3 left-3 rounded-md bg-background/85 px-2.5 py-1.5 text-xs text-muted-foreground ring-1 ring-foreground/10 ${bottomCard ? "max-w-[calc(100%-20rem)]" : "max-w-[70%]"}`}
              >
                {in3d ? HINT_3D : hintFor(tool, !!drawFrom, !!doc.scale)}
              </p>
            )}
          </main>

          <aside className="flex max-h-[45vh] w-full shrink-0 flex-col gap-3 overflow-y-auto border-t bg-sidebar p-3 [&>*]:shrink-0 md:max-h-none md:w-80 md:border-t-0 md:border-l">
            {in3d ? (
              <>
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
                <RoomCard doc={doc} dispatch={dispatch} />
                <MaterialCard
                  doc={doc}
                  picked={picked}
                  dispatch={dispatch}
                  suggest={suggest}
                />
                <PanelCard doc={doc} />
              </>
            ) : (
              <SidePanel
                state={state}
                dispatch={dispatch}
                tool={tool}
                settings={settings}
                selection={selection}
                ruler={ruler}
                onTool={selectTool}
                onSettings={(change) =>
                  setSettings((s) => ({ ...s, ...change }))
                }
                onSelect={setSelection}
                onRuler={updateRuler}
              />
            )}
          </aside>
        </div>

        <input
          ref={jsonInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void openJson(file);
            e.target.value = "";
          }}
        />
        <input
          ref={planInput}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void readPlan(file);
            e.target.value = "";
          }}
        />
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) addUnderlay(file);
            e.target.value = "";
          }}
        />
      </div>
    </TooltipProvider>
  );
}
