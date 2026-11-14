"use client";

import { FilePlus, Layers, Upload, Wind as WindIcon } from "lucide-react";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { FloorplanDraft, Layout } from "@/lib/schema";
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
import { cn } from "cn";
import { simulateAirflow, type Wind } from "../airflow";
import { computeFaces, type SurfaceGeo } from "../faces";
import { wallEnds } from "../geometry";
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
  type Ruler,
  type Selection,
  type Settings,
  type Tool,
} from "../types";
import { AirflowCard } from "./AirflowCard";
import { CanvasChips } from "./CanvasChips";
import { EditorCanvas, type CanvasHandle } from "./EditorCanvas";
import { Inspector } from "./Inspector";
import { LengthBox } from "./LengthBox";
import { MaterialCard } from "./MaterialCard";
import { MeasureCard } from "./MeasureCard";
import { PanelCard } from "./PanelCard";
import { ScaleCard } from "./ScaleCard";
import { NothingSelected, SelectionCard } from "./SelectionCard";
import { Toast, type ToastMessage } from "./Toast";
import { Toolbar, type View } from "./Toolbar";
import { ToolPalette } from "./ToolPalette";
import { useUndoKeys } from "./useIsMac";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => (
    <p className="p-4 text-sm text-muted-foreground">Loading 3D view…</p>
  ),
});

const HINT_3D =
  "Drag to turn the view, right-drag to pan, scroll to zoom. Click a face of a wall you drew to choose its finish.";

const INITIAL_SETTINGS: Settings = {
  showDimensions: false,
  thickness: 8,
  showUnderlay: true,
};

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "move",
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
      return "Click a wall, door or window to edit it. Drag a wall to slide it, its ends to resize it. Drag empty space to pan, scroll to zoom.";
    case "move":
      return "Drag to move around the plan. Scroll to zoom.";
    case "wall":
      return drawing
        ? "Click where the wall ends, or type its length. It snaps to 90° and 150 mm panel steps. Ending on a wall finishes; Esc stops."
        : "Drag to draw a partition, or click where it starts. Start on a wall surface (it lights up) or a point, or out in the room.";
    case "node":
      return "Click on a wall to drop a point there. The wall is split in two, so you can start a new wall from it.";
    case "door":
      return "Click a dashed slot to add an ö.Wall door to a partition, or click a non-structural wall.";
    case "window":
      return "Hover a wall and click to place. Structural walls from your plan can't take new openings.";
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
  const [chosenTool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [drawFrom, setDrawFrom] = useState<Anchor | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [reading, setReading] = useState(false);
  // Which side of a measured mark a new wall goes; reset with each measurement.
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState<View>("2d");
  const [picked, setPicked] = useState<SurfaceGeo | null>(null);
  const [lowPlan, setLowPlan] = useState(false);
  const [lighting, setLighting] = useState<Lighting>("day");
  const [showAir, setShowAir] = useState(false);
  const [wind, setWind] = useState<Wind>("N");
  // Showing the start options again (from the nav bar) over the current plan.
  const [choosing, setChoosing] = useState(false);
  const canvas = useRef<CanvasHandle>(null);
  const lengthInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const planInput = useRef<HTMLInputElement>(null);
  const undoKeys = useUndoKeys();

  const { doc, phase } = state;
  // A plan read without a scale gets one before anything else, so its sizes
  // are right before it's confirmed. Until then, setting it is the only tool.
  const scaleFirst = phase === "review" && !doc.scale;
  const tool: Tool = scaleFirst ? "calibrate" : chosenTool;
  /**
   * Show a message, or clear it with null. Clearing leaves a message that
   * offers to undo, so a click on the canvas doesn't take that away.
   */
  const notify = useCallback((text: string | null, undo = false) => {
    setToast((current) =>
      text
        ? { id: (current?.id ?? 0) + 1, text, undo }
        : current?.undo
          ? current
          : null,
    );
  }, []);
  // A refused action says why until it times out or the next one goes through.
  // Memoised, so the toast's timer only restarts for a new message.
  const shownToast = useMemo<ToastMessage | null>(
    () => (state.error ? { id: 0, text: state.error } : toast),
    [state.error, toast],
  );
  const dismiss = useCallback(() => {
    setToast(null);
    dispatch({ type: "dismiss-error" });
  }, []);

  const no3d =
    phase !== "edit"
      ? "Confirm the plan first"
      : !doc.scale || doc.ceilingHeightM === null
        ? "Set the scale and ceiling height first"
        : null;
  // Undo can take the scale or height away again; then 2D is all there is.
  const in3d = view === "3d" && !no3d;
  const { walls, openings, nodes, scale, ceilingHeightM } = doc;
  // Only the geometry matters, so painting finishes doesn't re-run it.
  const airflow = useMemo(
    () =>
      in3d && showAir
        ? simulateAirflow(
            { ...emptyDoc, walls, openings, nodes, scale, ceilingHeightM },
            wind,
          )
        : null,
    [in3d, showAir, wind, walls, openings, nodes, scale, ceilingHeightM],
  );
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

  /** Switch to drawing a wall that starts where the measurement put it. */
  const startWallFromMeasurement = () => {
    if (!placement) return;
    setTool("wall");
    updateRuler(null);
    setDrawFrom({ x: placement.anchor.x, y: placement.anchor.y });
    notify(null);
  };

  const selectTool = useCallback(
    (next: Tool) => {
      if (scaleFirst && next !== "calibrate") {
        notify(
          "Please set the scale first. We couldn't read it from your plan.",
        );
        return;
      }
      if (next === "measure" && !doc.scale) {
        notify("Set the scale first, then measuring will work.");
        return;
      }
      setTool(next);
      setRuler(null);
      setDrawFrom(null);
      notify(null);
    },
    [doc.scale, scaleFirst, notify],
  );

  /** Set the scale from a wall: its two ends are the points, the user types its length. */
  const scaleFromWall = (wallId: string) => {
    const wall = doc.walls.find((w) => w.id === wallId);
    const ends = wall && wallEnds(doc, wall);
    if (!ends) return;
    selectTool("calibrate");
    setSelection(null);
    updateRuler({
      a: { x: ends[0].x, y: ends[0].y },
      b: { x: ends[1].x, y: ends[1].y },
    });
  };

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
    notify(null);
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
        notify("Draw and confirm your plan first, then come back for 3D.");
      }
      return;
    }
    dispatch({ type: "load-layout", layout: saved });
    if (arrival.view !== "3d") return;
    if (!saved.scale || saved.ceilingHeightM === null) {
      notify("Set the scale and ceiling height first, then open 3D.");
      return;
    }
    if (arrival.look) dispatch({ type: "apply-look", lookId: arrival.look });
    setView("3d");
  }, [notify]);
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
    notify(null);
  };

  const openJson = async (file: File) => {
    try {
      open(parseEditorFile(await file.text()));
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't open that file.");
    }
  };

  /** Send an image to the floor plan reader and open its draft for review. */
  const readPlan = async (file: File) => {
    setReading(true);
    notify(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/plans/vectorize", { method: "POST", body });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const error = (json as { error?: unknown } | null)?.error;
        notify(
          typeof error === "string"
            ? error
            : "Reading floor plans isn't available here.",
        );
        return;
      }
      open({ kind: "draft", draft: FloorplanDraft.parse(json) });
    } catch {
      notify("Couldn't read that floor plan.");
    } finally {
      setReading(false);
    }
  };

  const addUnderlay = (file: File) => {
    const reader = new FileReader();
    reader.onerror = () => notify("Couldn't read that image.");
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onerror = () => notify("That doesn't look like an image.");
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
      notify(e instanceof Error ? e.message : "Couldn't export the layout.");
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
      notify(op.error);
      return;
    }
    const what =
      selection.kind === "wall"
        ? doc.walls.find((w) => w.id === selection.id)?.origin === "user"
          ? "Partition wall"
          : "Wall"
        : selection.kind === "node"
          ? "Point"
          : doc.openings.find((o) => o.id === selection.id)?.type === "door"
            ? "Door"
            : "Window";
    dispatch({ type: "delete", kind: selection.kind, id: selection.id });
    setSelection(null);
    notify(`${what} deleted`, true);
  };

  const undo = () => {
    dispatch({ type: "undo" });
    setToast(null);
  };

  /** Why "Continue" can't go on yet, and the way to fix it. */
  const blocked = (reason: string) => {
    notify(reason);
    if (!doc.scale) selectTool("calibrate");
    else if (phase === "edit") document.getElementById("ceiling")?.focus();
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
        if (e.shiftKey) dispatch({ type: "redo" });
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && key === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (in3d) {
        if (key === "escape") setPicked(null);
      } else if (key === "escape") {
        dismiss();
        if (drawFrom) setDrawFrom(null);
        else if (ruler) updateRuler(null);
        else if (tool === "calibrate" && !scaleFirst) selectTool("select");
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

  // The top of the inspector: the tool being used, or else the selection.
  const context =
    tool === "calibrate" ? (
      <ScaleCard
        key={ruler?.b ? "measured" : "picking"}
        doc={doc}
        ruler={ruler}
        dispatch={dispatch}
        // Straight back to selecting: the scale is set, so nothing blocks it.
        onDone={() => {
          updateRuler(null);
          setTool("select");
        }}
        // Without a scale to fall back on, there's no leaving until it's set.
        onCancel={
          scaleFirst
            ? undefined
            : () => {
                updateRuler(null);
                selectTool("select");
              }
        }
      />
    ) : tool === "wall" && drawFrom && doc.scale ? (
      <LengthBox
        inputRef={lengthInput}
        onPlace={(m) => {
          const problem = canvas.current?.placeWall(m) ?? null;
          // Back to the canvas, ready for the next wall in the chain.
          if (!problem) lengthInput.current?.blur();
          return problem;
        }}
      />
    ) : tool === "measure" && ruler?.b ? (
      <MeasureCard
        doc={doc}
        ruler={ruler}
        placement={placement}
        onFlip={() => setFlipped((f) => !f)}
        onStartWall={startWallFromMeasurement}
        onClear={() => updateRuler(null)}
      />
    ) : selection ? (
      <SelectionCard
        doc={doc}
        phase={phase}
        selection={selection}
        dispatch={dispatch}
        onSelect={setSelection}
        onDelete={deleteSelected}
        onTool={selectTool}
        onScaleFromWall={scaleFromWall}
        onNotice={notify}
      />
    ) : (
      <NothingSelected />
    );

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
          onLoadSample={loadSample}
          onOpenFile={() => jsonInput.current?.click()}
          onAddUnderlay={() => imageInput.current?.click()}
          onNewBlank={newBlank}
          onExport={exportLayout}
          view={in3d ? "3d" : "2d"}
          no3d={no3d}
          onView={switchView}
        />

        <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:flex-row">
          <main
            className={cn(
              "@container relative min-h-80 min-w-0 flex-1 overflow-hidden rounded-xl border",
              in3d ? "bg-card" : "bg-muted",
            )}
            // A faint dot grid behind the plan.
            style={
              in3d
                ? undefined
                : {
                    backgroundImage:
                      "radial-gradient(circle, var(--border) 1px, transparent 1.5px)",
                    backgroundSize: "20px 20px",
                  }
            }
          >
            {in3d ? (
              <>
                <View3D
                  doc={doc}
                  picked={picked}
                  onPick={setPicked}
                  lowPlan={lowPlan}
                  lighting={lighting}
                  airflow={airflow?.current ?? null}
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
                    onClick={() => setShowAir((on) => !on)}
                  >
                    <WindIcon className="size-4" />
                    Airflow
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
                onNotice={notify}
                toolbar={
                  phase !== "empty" && (
                    <ToolPalette
                      tool={tool}
                      scaleKnown={!!doc.scale}
                      onlyScale={scaleFirst}
                      onTool={selectTool}
                      canUndo={state.past.length > 0}
                      canRedo={state.future.length > 0}
                      onUndo={undo}
                      onRedo={() => dispatch({ type: "redo" })}
                    />
                  )
                }
              />
            )}

            {/* Along the top: what to do now, then the canvas switches. */}
            {phase !== "empty" && (
              <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col-reverse items-start gap-2 @3xl:flex-row @3xl:justify-between">
                <p className="max-w-md rounded-2xl border bg-card px-3.5 py-1.5 text-xs text-muted-foreground shadow-xs">
                  {in3d ? HINT_3D : hintFor(tool, !!drawFrom, !!doc.scale)}
                </p>
                {!in3d && (
                  <div className="pointer-events-auto self-end">
                    <CanvasChips
                      showLengths={settings.showDimensions}
                      canShowLengths={!!doc.scale}
                      onShowLengths={(showDimensions) =>
                        setSettings((s) => ({ ...s, showDimensions }))
                      }
                      hasUnderlay={!!doc.underlay}
                      showUnderlay={settings.showUnderlay}
                      onShowUnderlay={(showUnderlay) =>
                        setSettings((s) => ({ ...s, showUnderlay }))
                      }
                    />
                  </div>
                )}
              </div>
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

            <Toast
              toast={shownToast}
              undoKeys={undoKeys.undo}
              onUndo={undo}
              onDismiss={dismiss}
            />
          </main>

          {in3d ? (
            <aside className="flex max-h-[45vh] w-full shrink-0 flex-col gap-3 overflow-y-auto md:max-h-none md:w-80 lg:w-[22rem] [&>*]:shrink-0">
              {showAir && (
                <AirflowCard airflow={airflow} wind={wind} onWind={setWind} />
              )}
              <MaterialCard doc={doc} picked={picked} dispatch={dispatch} />
              {doc.walls.some((w) => w.origin === "user") && (
                <Card>
                  <CardContent>
                    <PanelCard doc={doc} />
                  </CardContent>
                </Card>
              )}
            </aside>
          ) : (
            <Inspector
              state={state}
              dispatch={dispatch}
              settings={settings}
              selection={selection}
              context={context}
              onSettings={(change) => setSettings((s) => ({ ...s, ...change }))}
              onSelect={setSelection}
              onSetScale={() => selectTool("calibrate")}
              onBlocked={blocked}
            />
          )}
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
