"use client";

import { FilePlus, Layers, Upload, Wind as WindIcon, X } from "lucide-react";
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
import { updateJourney, useJourney } from "@/lib/journey";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { TooltipProvider } from "@/lib/ui/tooltip";
import { AIRCON_C, OUTDOOR_C, gridFor, openness, type Wind } from "../airflow";
import {
  dividerCells,
  exposureField,
  fieldFromAir,
  fieldFromSeen,
  fieldFromVis,
  layoutScore,
  publicPoints,
  roomScores,
  rooms,
  scoreParts,
  walkway,
  type CellField,
} from "../analysis";
import {
  describeRooms,
  retag,
  type RoomDivider,
  type RoomTag,
} from "../roomTypes";
import { cn } from "@/lib/utils";
import { computeFaces } from "../faces";
import { wallEnds, type Vec } from "../geometry";
import { GOALS, type GoalId } from "../goalPresets";
import type { Idea, Style, Variant } from "../suggest";
import { fixesFor, type Fix } from "../fixes";
import { isovist } from "../isovist";
import { LIGHTINGS, type Lighting } from "../lighting";
import { deleteNode, deleteOpening, deleteWall } from "../ops";
import { placeFromMeasurement } from "../partition";
import {
  loadPlan,
  loadRooms,
  saveRooms,
  savePlan,
  takeArrival,
} from "../persist";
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
import { fromFloor, toFloor } from "../walls3d";
import {
  EditorCanvas,
  dividerEnd,
  type AnalysisLayer,
  type CanvasHandle,
} from "./EditorCanvas";
import { ColourKey } from "./check/ColourKey";
import { FitPill } from "./check/FitPill";
import { IdeaCard } from "./check/IdeaCard";
import { ImproveTab } from "./check/ImproveTab";
import { PrefsTab } from "./check/PrefsTab";
import { RoomsTab, visibilityStatus } from "./check/RoomsTab";
import { ViewSwitcher, type Overlay } from "./check/ViewSwitcher";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/lib/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/lib/ui/tabs";
import { AirflowCard } from "./AirflowCard";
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
import { useVisibility } from "./useVisibility";
import { useSuggestions } from "./useSuggestions";
import type { Heat } from "./View3D";

// three.js only loads once someone opens the 3D view.
const View3D = dynamic(() => import("./View3D"), {
  ssr: false,
  loading: () => (
    <p className="p-4 text-sm text-muted-foreground">Loading 3D view…</p>
  ),
});

const HINT_3D =
  "Drag to turn the view, right-drag to pan, scroll to zoom. Click a face of a wall you drew to choose its finish, or a door or window to open it.";

const HINT_ANALYSE =
  "Click anywhere to see what you’d see standing there. Drag one of your own walls to try another layout.";

/** The next free divider id: d1, d2, … */
const nextDividerId = (ds: { id: string }[]) =>
  `d${Math.max(0, ...ds.map((d) => Number(d.id.slice(1)) || 0)) + 1}`;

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
        : "Click the wall surface a new wall should come out of (it lights up), or a point. Walls run north–south or east–west.";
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
  // A floor fan's slider mid-drag: shown and simulated, not yet kept.
  const [tuning, setTuning] = useState<Tuning | null>(null);
  // Showing the start options again (from the nav bar) over the current plan.
  const [choosing, setChoosing] = useState(false);
  // The Analyse step: the 2D plan with isovists and airflow over it.
  const [analysing, setAnalysing] = useState(false);
  const [eye, setEye] = useState<Vec | null>(null);
  const [overlay, setOverlay] = useState<Overlay>("privacy");
  const [arrows, setArrows] = useState(true);
  // Whether the user picks the room for a layout idea, rather than us.
  const [chooseRoom, setChooseRoom] = useState(false);
  // What the user said about each room, kept as points so it survives edits.
  const [tags, setTags] = useState<RoomTag[]>(() => loadRooms().tags);
  // Lines splitting rooms the plan merged, for the analysis only.
  const [dividers, setDividers] = useState<RoomDivider[]>(
    () => loadRooms().dividers,
  );
  const [splitting, setSplitting] = useState(false);
  const [dividerFrom, setDividerFrom] = useState<Vec | null>(null);
  const [pickedRoom, setPickedRoom] = useState<number | null>(null);
  // Layout ideas: the goal waiting for a room to be clicked, the cursor while
  // choosing, and the idea being previewed.
  const [goalPicking, setGoalPicking] = useState<GoalId | null>(null);
  const [hoverAt, setHoverAt] = useState<Vec | null>(null);
  // The idea shown on the plan, and the way to build it the user picked.
  const [ideaIndex, setIdeaIndex] = useState(0);
  const [ideaStyle, setIdeaStyle] = useState<Style | null>(null);
  const [tab, setTab] = useState<"improve" | "rooms" | "prefs">("improve");
  // Asking before unfreezing the flat's own walls (step 1b).
  const [askFixWalls, setAskFixWalls] = useState(false);
  const { priorities } = useJourney();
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
  const inAnalyse = analysing && view === "2d" && !no3d;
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
  const airflow = useAirflow(airDoc, wind, (in3d && showAir) || inAnalyse);
  const visibility = useVisibility(airDoc, inAnalyse);
  const suggestions = useSuggestions(inAnalyse);
  const ideas = suggestions.state;
  // Ideas are for the plan they were worked out on; any wall change retires them.
  const staleIdeas = ideas.status !== "idle" && ideas.req.doc !== airDoc;
  const grid = useMemo(
    () => (inAnalyse ? gridFor(airDoc) : null),
    [inAnalyse, airDoc],
  );
  const eyeView = useMemo(() => {
    const at = grid && eye && toFloor(airDoc, eye);
    return grid && at ? isovist(grid, at.x, at.y) : null;
  }, [grid, eye, airDoc]);
  const roomMap = useMemo(
    () => (grid ? rooms(grid, dividerCells(grid, airDoc, dividers)) : null),
    [grid, airDoc, dividers],
  );
  const infos = useMemo(
    () =>
      grid && roomMap
        ? describeRooms(grid, airDoc, roomMap, tags, priorities.preset)
        : [],
    [grid, roomMap, airDoc, tags, priorities.preset],
  );
  // Which open floor can be seen from the front door and living rooms.
  const seen = useMemo(
    () =>
      grid && roomMap
        ? exposureField(grid, publicPoints(grid, airDoc, roomMap, infos))
        : null,
    [grid, roomMap, airDoc, infos],
  );
  const air = airflow?.current ?? null;
  const scores = useMemo(
    () =>
      grid && roomMap && visibility
        ? roomScores(grid, roomMap, visibility, air, infos, seen)
        : null,
    [grid, roomMap, visibility, air, infos, seen],
  );
  const score = scores && layoutScore(scores, priorities);
  // Walls moving can renumber the rooms; a stale pick is dropped.
  const selectedRoom =
    pickedRoom !== null && pickedRoom < infos.length ? pickedRoom : null;
  // While choosing a room for an idea, the room under the cursor lights up.
  const hoverField = useMemo((): CellField | null => {
    if (!goalPicking || !grid || !roomMap || !hoverAt) return null;
    const p = toFloor(airDoc, hoverAt);
    const k = p ? grid.at(p.x, p.y) : -1;
    const room = k >= 0 ? roomMap.id[k] : -1;
    if (room < 0) return null;
    const inside = new Uint8Array(grid.n);
    for (let c = 0; c < grid.n; c++) inside[c] = roomMap.id[c] === room ? 1 : 0;
    const { nx, nz, cell, minX, minZ } = grid;
    return {
      nx,
      nz,
      cell,
      x0: minX,
      z0: minZ,
      inside,
      values: new Float32Array(grid.n),
      min: 0,
      max: 1,
    };
  }, [goalPicking, grid, roomMap, hoverAt, airDoc]);
  const shownIdeas: Idea[] =
    ideas.status === "done" && !staleIdeas ? ideas.result.ideas : [];
  const currentIdea = shownIdeas.length
    ? shownIdeas[Math.min(ideaIndex, shownIdeas.length - 1)]
    : null;
  const currentVariant: Variant | null = currentIdea
    ? (currentIdea.styles.find(
        (v) => v.style === (ideaStyle ?? currentIdea.recommended),
      ) ??
      currentIdea.styles.find((v) => v.style === currentIdea.recommended) ??
      null)
    : null;
  const preview = useMemo(() => {
    if (!currentVariant) return null;
    const ends = (d: typeof doc, ids: string[]) =>
      ids.flatMap((id) => {
        const w = d.walls.find((x) => x.id === id);
        const e = w && wallEnds(d, w);
        return w && e ? [{ a: e[0], b: e[1], thickness: w.thickness }] : [];
      });
    return {
      add: ends(currentVariant.doc, currentVariant.newWallIds),
      remove: ends(doc, currentVariant.removedWallIds),
      dividers: currentVariant.dividers,
    };
  }, [currentVariant, doc]);
  const ideaRoom = useMemo(() => {
    const room = currentIdea?.room;
    if (!room) return null;
    const field: CellField = {
      nx: room.nx,
      nz: room.nz,
      cell: room.cell,
      x0: room.x0,
      z0: room.z0,
      inside: room.cells,
      values: new Float32Array(room.cells.length),
      min: 0,
      max: 1,
    };
    return {
      field,
      name: `${room.name} · ${room.areaM2.toFixed(1)} m²`,
      at: room.labelAt,
    };
  }, [currentIdea]);
  // Walkways we keep clear, shown while looking at the rooms.
  const walkwayField = useMemo((): CellField | null => {
    if (!inAnalyse || tab !== "rooms" || !grid || !roomMap) return null;
    const mask = walkway(grid, roomMap, dividerCells(grid, airDoc, dividers));
    return {
      nx: grid.nx,
      nz: grid.nz,
      cell: grid.cell,
      x0: grid.minX,
      z0: grid.minZ,
      inside: mask,
      values: new Float32Array(grid.n),
      min: 0,
      max: 1,
    };
  }, [inAnalyse, tab, grid, roomMap, airDoc, dividers]);

  /** Work out ideas for a goal, in the room at `target` (or the whole plan). */
  const startIdeas = (goalId: GoalId, target: Vec | null) => {
    setGoalPicking(null);
    setHoverAt(null);
    setIdeaIndex(0);
    setIdeaStyle(null);
    suggestions.run({
      doc: airDoc,
      wind,
      goalId,
      target,
      tags,
      dividers,
      priorities,
      thickness: settings.thickness,
      baseAir: airflow && !airflow.settling ? airflow.current : null,
    });
  };
  const chooseGoal = (goalId: GoalId | null) => {
    setSplitting(false);
    setDividerFrom(null);
    if (!goalId) setGoalPicking(null);
    else if (GOALS[goalId].targetRoomOnly && chooseRoom) {
      setGoalPicking(goalId);
    } else startIdeas(goalId, null);
  };
  const applyIdea = (_idea: Idea, variant: Variant) => {
    // Just marking a room builds nothing.
    if (variant.style !== "mark") {
      dispatch({
        type: "apply-walls",
        walls: variant.doc.walls,
        nodes: variant.doc.nodes,
        openings: variant.doc.openings,
      });
    }
    const { tag, dividers: added, replacesDivider } = variant;
    if (tag) setTags((t) => [tag, ...t]);
    setDividers((ds) => {
      // A real wall now stands where the user's boundary was.
      let next = replacesDivider
        ? ds.filter((d) => d.id !== replacesDivider)
        : ds;
      for (const d of added)
        next = [...next, { ...d, id: nextDividerId(next) }];
      return next;
    });
    suggestions.clear();
  };

  /** Do what a "what to fix" item says. */
  const runFix = (fix: Fix) => {
    const action = fix.action;
    if (!action) return;
    if (action.kind === "ideas") startIdeas(action.goalId, action.target);
    else if (action.kind === "boundary") {
      setTab("rooms");
      setGoalPicking(null);
      setSplitting(true);
      setDividerFrom(null);
    } else if (action.kind === "open-window") {
      dispatch({ type: "set-opening-open", id: action.openingId, open: 1 });
    } else {
      switchView("3d");
      setShowAir(true);
    }
  };

  /** Step 1b: unfreeze the flat's own walls to correct them. */
  const fixWalls = () => {
    setAskFixWalls(false);
    switchView("2d");
    setTool("select");
    suggestions.clear();
    dispatch({ type: "reopen" });
  };

  const analysis = useMemo((): AnalysisLayer | undefined => {
    if (!inAnalyse) return undefined;
    const field =
      overlay === "openness"
        ? visibility && fieldFromVis(visibility)
        : overlay === "privacy"
          ? grid && seen && fieldFromSeen(grid, seen)
          : overlay === "airflow"
            ? air && fieldFromAir(air, "speed")
            : overlay === "coolness"
              ? air && fieldFromAir(air, "temp")
              : null;
    return {
      field: hoverField ?? field ?? null,
      // Air speed on the same fixed scale as the 3D view, square-rooted so a
      // gentle draught still shows next to the jet through the front door.
      range: hoverField
        ? [0, 1]
        : overlay === "coolness"
          ? [AIRCON_C, OUTDOOR_C]
          : overlay === "airflow"
            ? [0, 1.5]
            : undefined,
      scale: !hoverField && overlay === "airflow" ? "sqrt" : "linear",
      arrows: !hoverField && overlay === "airflow" && arrows ? air : null,
      eye,
      isovist: eyeView,
      onEye: setEye,
      rooms: infos.flatMap((info) => {
        const at = fromFloor(airDoc, { x: info.anchor.x, y: info.anchor.z });
        const s = scores?.[info.room];
        return at
          ? [
              {
                name: info.name,
                at,
                status: s ? visibilityStatus(s) : null,
                selected: selectedRoom === info.room,
              },
            ]
          : [];
      }),
      onRoom: setPickedRoom,
      dividers,
      divider: splitting ? { from: dividerFrom } : null,
      onDividerPoint: (at) => {
        if (!dividerFrom) {
          setDividerFrom(at);
          return;
        }
        const end = dividerEnd(dividerFrom, at);
        if (end.x !== dividerFrom.x || end.y !== dividerFrom.y) {
          const from = dividerFrom;
          setDividers((ds) => [
            ...ds,
            { id: nextDividerId(ds), a: from, b: end },
          ]);
        }
        setDividerFrom(null);
        setSplitting(false);
      },
      pickRoom: null,
      walkway: walkwayField,
      ideaRoom,
      onHover: goalPicking ? setHoverAt : null,
      preview,
    };
  }, [
    inAnalyse,
    overlay,
    arrows,
    visibility,
    grid,
    seen,
    air,
    eye,
    eyeView,
    infos,
    airDoc,
    scores,
    selectedRoom,
    dividers,
    splitting,
    dividerFrom,
    hoverField,
    goalPicking,
    preview,
    walkwayField,
    ideaRoom,
  ]);
  // Picking a room starts a search with the latest plan and settings, so
  // it's attached each render rather than kept in the memo.
  const canvasAnalysis: AnalysisLayer | undefined = analysis && {
    ...analysis,
    pickRoom: goalPicking ? (at) => startIdeas(goalPicking, at) : null,
  };

  /** Change what a room is for or how visible it should be. */
  const changeRoom = (
    room: number,
    change: Partial<Pick<RoomTag, "type" | "visibility">>,
  ) => {
    const info = infos[room];
    const at =
      info && fromFloor(airDoc, { x: info.anchor.x, y: info.anchor.z });
    if (!grid || !roomMap || !at) return;
    setTags((t) => retag(grid, airDoc, roomMap, t, room, at, change, info));
  };
  // Temperature only exists with an aircon.
  const shownHeat = airflow?.current.temp ? heat : "speed";
  // Where the plan is, as the parts of the Editor step in the nav bar.
  const planAt = phase === "empty" ? 0 : phase === "review" ? 1 : no3d ? 2 : 3;
  // Correcting the flat's walls after the plan was confirmed.
  const fixing = phase === "review" && !!state.reopened;
  const editorParts = {
    labels: ["Plan", "Check", "Scale & height", "Fix walls"],
    at: choosing ? 0 : fixing ? 3 : planAt === 3 ? 4 : planAt,
    // Plan reopens the start options; from there, the plan's own part goes
    // back to it. Fix walls unfreezes the flat's walls of a confirmed plan.
    canSelect: (i: number) =>
      choosing
        ? i === Math.min(planAt, 2)
        : (i === 0 && phase !== "empty") || (i === 3 && phase === "edit"),
    onSelect: (i: number) => {
      if (i === 3) setAskFixWalls(true);
      else setChoosing(i === 0);
    },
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
    setTags([]);
    setDividers([]);
    setSplitting(false);
    setDividerFrom(null);
    setPickedRoom(null);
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
    const step = arrival.view === "analyse" ? "Analyse" : "3D";
    if (!saved) {
      if (arrival.view === "3d" || arrival.view === "analyse") {
        setNotice(
          `Draw and confirm your plan first, then come back for ${step}.`,
        );
      }
      return;
    }
    dispatch({ type: "load-layout", layout: saved });
    if (arrival.view !== "3d" && arrival.view !== "analyse") return;
    if (!saved.scale || saved.ceilingHeightM === null) {
      setNotice(`Set the scale and ceiling height first, then open ${step}.`);
      return;
    }
    if (arrival.view === "analyse") {
      setAnalysing(true);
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
  useEffect(() => saveRooms({ tags, dividers }), [tags, dividers]);

  // Open the quiz in the nav bar once the plan is ready for it. Skipped until
  // the saved plan has had its chance to load, so it doesn't flicker shut.
  const planReady = !no3d;
  useEffect(() => {
    if (state.loadId === 0) return;
    updateJourney((j) => (j.planReady === planReady ? j : { ...j, planReady }));
  }, [planReady, state.loadId]);

  const switchView = (next: View) => {
    setView(next);
    setAnalysing(false);
    setPicked(null);
    setPlacing(null);
    setSelection(null);
    setRuler(null);
    setDrawFrom(null);
  };

  const startAnalyse = () => {
    switchView("2d");
    setTool("select");
    setAnalysing(true);
  };

  const loadSample = (id: string) => {
    const sample = SAMPLES.find((s) => s.id === id);
    if (sample) open(sample.load());
  };

  const newBlank = () => {
    setChoosing(false);
    setTags([]);
    setDividers([]);
    setSplitting(false);
    setDividerFrom(null);
    setPickedRoom(null);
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
        setGoalPicking(null);
        setHoverAt(null);
        setSplitting(false);
        setDividerFrom(null);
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
      } else if (TOOL_KEYS[key] && !inAnalyse) {
        selectTool(TOOL_KEYS[key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <TooltipProvider>
      <AlertDialog open={askFixWalls} onOpenChange={setAskFixWalls}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Change the flat&rsquo;s own walls?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Only do this if the plan was read wrong. Your panel walls stay as
              they are. Click Done when you&rsquo;ve finished.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={fixWalls}>Fix walls</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="flex h-dvh flex-col bg-background">
        {in3d ? (
          <JourneyNav
            current="3d"
            actions={{ editor: () => switchView("2d"), analyse: startAnalyse }}
          />
        ) : inAnalyse ? (
          <JourneyNav
            current="analyse"
            actions={{
              editor: () => setAnalysing(false),
              "3d": () => switchView("3d"),
            }}
          />
        ) : (
          <JourneyNav
            current="editor"
            parts={editorParts}
            actions={{ analyse: startAnalyse, "3d": () => switchView("3d") }}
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
                  onPick={setPicked}
                  placing={placing}
                  onPlace={(appliance) => {
                    dispatch({ type: "place-appliance", appliance });
                    setPlacing(null);
                  }}
                  lowPlan={lowPlan}
                  lighting={lighting}
                  airflow={airflow?.current ?? null}
                  heat={shownHeat}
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
                analysis={canvasAnalysis}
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

            {phase !== "empty" && !in3d && !inAnalyse && (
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

            {inAnalyse && (
              <>
                <div className="absolute top-3 left-3 z-10">
                  <FitPill
                    score={score}
                    parts={
                      scores
                        ? scoreParts(scores)
                        : { privacy: null, air: null, cool: null }
                    }
                    preset={priorities.preset}
                  />
                </div>
                <div className="absolute top-3 left-1/2 z-10 -translate-x-1/2">
                  <ViewSwitcher
                    overlay={overlay}
                    onOverlay={setOverlay}
                    hasCool={!!air?.temp}
                    wind={wind}
                    onWind={setWind}
                    arrows={arrows}
                    onArrows={setArrows}
                  />
                </div>
                <div className="absolute bottom-3 left-3 z-10">
                  <ColourKey
                    overlay={overlay}
                    isovist={eyeView}
                    homeM2={roomMap?.areaM2.reduce((a, b) => a + b, 0) ?? 0}
                    hint={
                      goalPicking
                        ? `Click the room${GOALS[goalPicking].newRoomLabel ? ` for the ${GOALS[goalPicking].newRoomLabel.toLowerCase()}` : ""}. Esc cancels.`
                        : splitting
                          ? "Click where the room starts, then where it ends. Esc cancels."
                          : HINT_ANALYSE
                    }
                  />
                </div>
                {currentIdea && currentVariant && (
                  <div className="absolute right-3 bottom-3 z-10 max-w-[calc(100%-1.5rem)]">
                    <IdeaCard
                      ideas={shownIdeas}
                      index={Math.min(ideaIndex, shownIdeas.length - 1)}
                      onIndex={(i) => {
                        setIdeaIndex(i);
                        setIdeaStyle(null);
                      }}
                      style={currentVariant.style}
                      onStyle={setIdeaStyle}
                      onApply={applyIdea}
                      onClose={() => suggestions.clear()}
                    />
                  </div>
                )}
              </>
            )}

            {fixing && (
              <div className="absolute inset-x-3 top-3 z-10 mx-auto flex max-w-xl items-center gap-3 rounded-xl bg-amber-50 px-3 py-2 text-sm shadow-sm ring-1 ring-amber-300">
                <span className="flex-1">
                  You&rsquo;re correcting the flat&rsquo;s own walls. Click Done
                  when they match your home.
                </span>
                <Button size="sm" onClick={() => dispatch({ type: "confirm" })}>
                  Done
                </Button>
              </div>
            )}

            {phase !== "empty" && !inAnalyse && (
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
                <MaterialCard doc={doc} picked={picked} dispatch={dispatch} />
                <PanelCard doc={doc} />
              </>
            ) : inAnalyse ? (
              <>
                <Tabs
                  value={tab}
                  onValueChange={(v) => setTab(v as typeof tab)}
                  className="gap-3"
                >
                  <TabsList className="w-full">
                    <TabsTrigger value="improve">Improve</TabsTrigger>
                    <TabsTrigger value="rooms">Rooms</TabsTrigger>
                    <TabsTrigger value="prefs">Preferences</TabsTrigger>
                  </TabsList>
                  <TabsContent value="improve">
                    <ImproveTab
                      fixes={
                        grid && roomMap && scores
                          ? fixesFor(
                              grid,
                              airDoc,
                              roomMap,
                              infos,
                              scores,
                              dividers,
                              score ?? 0,
                            )
                          : []
                      }
                      onFix={runFix}
                      picking={goalPicking}
                      chooseRoom={chooseRoom}
                      onChooseRoom={(on) => {
                        setChooseRoom(on);
                        if (!on) setGoalPicking(null);
                      }}
                      onGoal={chooseGoal}
                      state={ideas}
                      stale={staleIdeas}
                    />
                  </TabsContent>
                  <TabsContent value="rooms">
                    <RoomsTab
                      infos={infos}
                      scores={scores}
                      selected={selectedRoom}
                      onSelect={setPickedRoom}
                      onChange={changeRoom}
                      dividers={dividers.length}
                      drawing={splitting}
                      onSplit={() => {
                        setSplitting((on) => !on);
                        setDividerFrom(null);
                        setGoalPicking(null);
                      }}
                      onRemoveDivider={(i) =>
                        setDividers((ds) => ds.filter((_, n) => n !== i))
                      }
                      onFixWalls={() => setAskFixWalls(true)}
                    />
                  </TabsContent>
                  <TabsContent value="prefs">
                    <PrefsTab
                      priorities={priorities}
                      onPriorities={(next) =>
                        updateJourney((j) => ({ ...j, priorities: next }))
                      }
                      panels={<PanelCard doc={doc} />}
                    />
                  </TabsContent>
                </Tabs>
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
