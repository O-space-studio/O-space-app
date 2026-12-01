"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { FloorplanDraft, type Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { Card, CardContent } from "@/lib/ui/card";
import { resetJourney, updateJourney, useJourney } from "@/lib/journey";
import { JourneyNav } from "@/lib/ui/journey-nav";
import {
  STEP_BAR_SPACE,
  StepNav,
  type NextAction,
  type StepIssue,
} from "@/lib/ui/step-nav";
import type { BackTarget } from "@/lib/ui/back-button";
import { TooltipProvider } from "@/lib/ui/tooltip";
import { AIRCON_C, OUTDOOR_C, gridFor, placed, type Wind } from "../airflow";
import {
  dividerCells,
  doorsShut,
  exposureField,
  fieldFromAir,
  cooling,
  fieldFromComfort,
  roomComfort,
  type CoolMode,
  fieldFromSeen,
  roomScores,
  rooms,
  type CellField,
} from "../analysis";
import { roomGoals } from "../roomGoals";
import {
  describeRooms,
  dividerEnd,
  retag,
  untag,
  type RoomChange,
  type RoomDivider,
  type RoomTag,
} from "../roomTypes";
import { cn } from "@/lib/utils";
import { computeFaces, computeSurfaces } from "../faces";
import { fromMetres, wallEnds, type Vec } from "../geometry";
import { OWALL_THICKNESS_MM } from "../panels";
import { GOALS, type GoalId } from "../goalPresets";
import { spaceName, type Space } from "../spaces";
import type { Idea, Style, Variant } from "../suggest";
import { fixesFor, type Fix, type FixAction } from "../fixes";
import { circulation, keepClear } from "../circulation";
import { guestEyes, sightChecks } from "../sightChecks";
import { dayMaps } from "../dayMaps";

/** How many of the sit spots see each cell. */
const seenCount = (seen: Uint8Array) =>
  Float32Array.from(
    seen,
    (bits) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1),
  );
import { isovist, seeThrough } from "../isovist";
import { deleteNode, deleteOpening, deleteWall } from "../ops";
import { placeFromMeasurement } from "../partition";
import { airconSpot, fanSpot, type ApplianceSpot } from "../placeAppliance";
import {
  clearPlan,
  loadPlan,
  loadRooms,
  saveRooms,
  savePlan,
  takeArrival,
} from "../persist";
import type { EditorFile } from "../schema";
import { initialState, planIssues, reducer } from "../state";
import { lengthProblem, measureScale } from "../scale";
import { loadTemplate, type Template } from "../templates";
import {
  emptyDoc,
  type Anchor,
  type Doc,
  type Ruler,
  type Selection,
  type Settings,
  type Tool,
  type WallSide,
} from "../types";
import type { JointSpot } from "../outlineDoc";
import { CanvasChips, Legend } from "./CanvasChips";
import { fromFloor, toFloor } from "../walls3d";
import {
  EditorCanvas,
  type AnalysisLayer,
  type CanvasHandle,
} from "./EditorCanvas";
import { ColourKey } from "./check/ColourKey";
import { CheckPanel } from "./check/CheckPanel";
import { CoolingCard, type PlacedAppliance } from "./check/CoolingCard";
import { CoolModeCard } from "./check/CoolModeCard";
import { RoomCoolCard } from "./check/RoomCoolCard";
import { IdeaCard } from "./check/IdeaCard";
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
import { ApplianceCard, type Tuning } from "./ApplianceCard";
import { Inspector } from "./Inspector";
import { LayoutCard } from "./LayoutCard";
import { NewWallsPanel } from "./NewWallsPanel";
import { SidePanel } from "./SidePanel";
import { ReviewCard } from "./ReviewCard";
import { SizeCard } from "./SizeCard";
import { LengthBox } from "./LengthBox";
import { MeasureCard } from "./MeasureCard";
import { ReplaceDialog } from "./ReplaceDialog";
import { NoWallDialog } from "./NoWallDialog";
import { NothingSelected, SelectionCard } from "./SelectionCard";
import { StartPage } from "./StartPage";
import { Toast, type ToastMessage } from "./Toast";
import { ToolPalette } from "./ToolPalette";
import { useUndoKeys } from "./useIsMac";
import { useAirflow } from "./useAirflow";
import { useVisibility } from "./useVisibility";
import { useSuggestions } from "./useSuggestions";
import { Visualiser } from "./Visualiser";

/** The feels-like scale's cool end: a breeze in an aircon room feels this cool, or near it. */
const FEELS_MIN_C = AIRCON_C - 5;

const HINT_ANALYSE =
  "Click anywhere to see what you’d see standing there. Drag one of your own walls to try another layout.";
/** The other lenses have no eye: dragging the floor moves the plan instead. */
const HINT_ANALYSE_PAN =
  "Drag to move around the plan. Drag one of your own walls to try another layout.";

/** The next free divider id: d1, d2, … */
const nextDividerId = (ds: { id: string }[]) =>
  `d${Math.max(0, ...ds.map((d) => Number(d.id.slice(1)) || 0)) + 1}`;

/** The plan in 2D, or in 3D (the visualiser, reached from the progress bar). */
type View = "2d" | "3d";

const INITIAL_SETTINGS: Settings = {
  showDimensions: false,
  thickness: 8,
  showUnderlay: true,
};

/** What a door or window is called: glass in an ö.Wall is a glass panel. */
function openingName(doc: Doc, id: string) {
  const opening = doc.openings.find((o) => o.id === id);
  if (opening?.type === "door") return "Door";
  const wall = opening && doc.walls.find((w) => w.id === opening.wallId);
  return wall?.origin === "user" ? "Glass panel" : "Window";
}

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  w: "wall",
  d: "door",
  n: "window",
  m: "measure",
  c: "calibrate",
};

/**
 * What to do with the tool in hand, for the tools that need saying. Selecting
 * and moving around need no hint: the side panel says to click a wall.
 */
/**
 * What to do with the tool in hand, in one line, shown just above the
 * toolbar where the eye already is. Selecting and moving around need none.
 */
function toolHint(
  tool: Tool,
  step: "thickness" | "length" | null,
  scaleKnown: boolean,
  partitions: boolean,
) {
  switch (tool) {
    case "wall":
      return step === "thickness"
        ? "Move to the side the wall's thickness goes, then click. Esc stops."
        : step === "length"
          ? "Click where the wall ends, or type its length. Esc stops."
          : "Click open floor or a wall's face to start a wall. On an ö.Wall, click the + at its end or a spot along it for a joint; hold Alt to swap a panel for it.";
    case "door":
      return "Click a dashed slot on your walls, or a non-structural wall.";
    case "window":
      return partitions
        ? "Click an ö.Wall partition to put in glass panels. Drag the ends to widen it."
        : "Click one of your flat's walls where it has a window.";
    case "measure":
      return scaleKnown
        ? "Click two points to measure between them."
        : "Set the size first, then you can measure.";
    default:
      return null;
  }
}

export function Editor2D() {
  const [state, dispatch] = useReducer(reducer, initialState);
  // How far the project has got, kept for this browser tab.
  const journey = useJourney();
  const [chosenTool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [drawFrom, setDrawFrom] = useState<Anchor | null>(null);
  // The thickness picked for the wall being drawn, for the start it was picked at.
  const [drawSide, setDrawSide] = useState<{
    from: Anchor;
    side: WallSide;
  } | null>(null);
  // Or the joint it starts from, for an ö.Wall joining another.
  const [drawJoint, setDrawJoint] = useState<{
    from: Anchor;
    spot: JointSpot;
  } | null>(null);
  const drawStep: "thickness" | "length" | null = !drawFrom
    ? null
    : drawSide?.from === drawFrom || drawJoint?.from === drawFrom
      ? "length"
      : "thickness";
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [reading, setReading] = useState(false);
  // Which side of a measured mark a new wall goes; reset with each measurement.
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState<View>("2d");
  const [wind, setWind] = useState<Wind>("N");
  // Showing the start options again (from the nav bar) over the current plan.
  const [choosing, setChoosing] = useState(false);
  // What will replace the plan once the user says that's all right.
  const [pending, setPending] = useState<(() => void) | null>(null);
  // Asking whether to go on to the style quiz without a partition wall.
  const [askQuiz, setAskQuiz] = useState(false);
  const router = useRouter();
  // The Analyse step: the 2D plan with isovists and airflow over it.
  const [analysing, setAnalysing] = useState(false);
  const [eye, setEye] = useState<Vec | null>(null);
  const [overlay, setOverlay] = useState<Overlay>("footfall");
  // Adding an aircon or fan in Check & improve; the one selected, and its
  // slider being dragged.
  const [placing, setPlacing] = useState<Appliance["type"] | null>(null);
  const [pickedAppliance, setPickedAppliance] = useState<string | null>(null);
  const [tuning, setTuning] = useState<Tuning | null>(null);
  // Points out the Coolness map once the first aircon or fan unlocks it.
  const [coolHint, setCoolHint] = useState(false);
  // The Coolness map: how warm it feels (the default), or the air's own temperature.
  const [coolMode, setCoolMode] = useState<CoolMode>("feels");
  const [arrows, setArrows] = useState(true);
  // The space the user is describing in the Check panel.
  const [space, setSpace] = useState<Space>({
    kind: "enclosed",
    size: "M",
    purpose: "sleep",
  });
  // Spaces already added, to fit together with the one being described,
  // and whether non-structural walls may come down to make room.
  const [otherSpaces, setOtherSpaces] = useState<Space[]>([]);
  const [hack, setHack] = useState(false);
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
  const [hoverRoom, setHoverRoom] = useState(-1);
  // The idea shown on the plan, and the way to build it the user picked.
  const [ideaIndex, setIdeaIndex] = useState(0);
  const [ideaStyle, setIdeaStyle] = useState<Style | null>(null);
  // A fix asked for a room boundary first: what to look for once it's drawn.
  const [drawThen, setDrawThen] = useState<
    (FixAction & { kind: "boundary" })["then"] | null
  >(null);
  // The room tags and boundaries before the last applied idea, so undoing
  // its walls takes its room name away too.
  const [lastApply, setLastApply] = useState<{
    after: Doc;
    tags: RoomTag[];
    dividers: RoomDivider[];
  } | null>(null);
  // Asking before unfreezing the flat's own walls (step 1b).
  const [askFixWalls, setAskFixWalls] = useState(false);
  // A finished part of the editor gone back to, on the plan it was chosen on.
  const [revisit, setRevisit] = useState<{
    part: number;
    loadId: number;
  } | null>(null);
  // The real length typed for the line drawn on Size & height, in mm.
  // A wall length typed on Size & height, in mm; null until something is.
  const [scaleMm, setScaleMm] = useState<string | null>(null);
  // Measuring a wall on Size & height, started with its button.
  const [measuringOn, setMeasuringOn] = useState(false);
  // The part whose issues are showing, after Next was pressed on it.
  const [issuesShownFor, setIssuesShownFor] = useState<string | number | null>(
    null,
  );
  const canvas = useRef<CanvasHandle>(null);
  const lengthInput = useRef<HTMLInputElement>(null);
  const planInput = useRef<HTMLInputElement>(null);
  const readAbort = useRef<AbortController | null>(null);
  const undoKeys = useUndoKeys();

  const { doc, phase } = state;
  // Every partition is an ö.Wall panel, drawn at its set thickness.
  const partitionThickness = doc.scale
    ? fromMetres(doc.scale, OWALL_THICKNESS_MM / 1000)
    : INITIAL_SETTINGS.thickness;
  const drawSettings = useMemo(
    () => ({ ...settings, thickness: partitionThickness }),
    [settings, partitionThickness],
  );
  // Without a partition, going on to the style quiz asks first.
  const hasPartitions = doc.walls.some((w) => w.origin === "user");
  // The parts of the Editor step, in the order they're needed: the plan, its
  // real sizes, checking the walls read from it, then drawing the layout.
  const sized = !!doc.scale && doc.ceilingHeightM !== null;
  const reached =
    phase === "empty"
      ? 0
      : !sized || state.checkSizes
        ? 1
        : phase === "review"
          ? 2
          : 3;
  const overPlan = choosing;
  // A finished part gone back to, which the plan alone can't say. Only on
  // the plan it was chosen on, and never past what's reached.
  const revisitAt =
    revisit && revisit.loadId === state.loadId && revisit.part <= reached
      ? revisit.part
      : null;
  const partAt = overPlan ? 0 : (revisitAt ?? reached);
  // A plan from an image (or read from one) is measured for its scale; a
  // blank one is drawn in real sizes, so it has nothing to measure or check.
  const measurable =
    !!doc.underlay || doc.walls.some((w) => w.origin === "imported");
  // Any plan with a wall or an image can be measured on Size & height,
  // where the wall it was sized from shows on the plan.
  const canMeasure = partAt === 1 && measurable;
  // Clicks on the plan mark a new wall's ends only once the button says so.
  const measuring = canMeasure && measuringOn;
  const tool: Tool = canMeasure
    ? "calibrate"
    : chosenTool === "calibrate"
      ? "select"
      : chosenTool;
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
  const inAnalyse = analysing && view === "2d" && !no3d;
  // New walls works with the rooms too (naming them, marking boundaries,
  // finding spots for spaces), without the heavier airflow and sightlines.
  const designing =
    partAt === 3 && phase === "edit" && view === "2d" && !analysing;
  const roomsOn = inAnalyse || designing;
  // While a wall face, door or window is dragged, the rooms, routes and
  // sightlines stay on the plan from before the drag, and catch up on
  // release: working them out on every mouse move made dragging lag.
  const [heldDoc, setHeldDoc] = useState<Doc | null>(null);
  const holdAnalysis = useCallback(
    (on: boolean) => setHeldDoc((held) => (on ? (held ?? doc) : null)),
    [doc],
  );
  const { walls, openings, nodes, scale, ceilingHeightM, appliances } =
    heldDoc ?? doc;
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
  const airflow = useAirflow(airDoc, wind, inAnalyse);
  const visibility = useVisibility(airDoc, inAnalyse);
  const suggestions = useSuggestions(roomsOn);
  const ideas = suggestions.state;
  // Ideas are for the plan they were worked out on; any wall change retires them.
  const staleIdeas = ideas.status !== "idle" && ideas.req.doc !== airDoc;
  const grid = useMemo(
    () => (roomsOn ? gridFor(airDoc) : null),
    [roomsOn, airDoc],
  );
  // Lenses: each analysis is worked out only while something shows it, and
  // dropped when nothing does. New walls shows the rooms. Check & improve's
  // panel checks routes, sightlines, views and fresh air, so those run there,
  // plus the one heat map picked.
  const dayOn = inAnalyse && (overlay === "footfall" || overlay === "seen");
  // Only "Seen from where you sit" looks from the eye; the other lenses pan.
  const eyeOn = inAnalyse && overlay === "seen";
  const eyeView = useMemo(() => {
    const at = eyeOn && grid && eye && toFloor(airDoc, eye);
    return grid && at ? isovist(grid, at.x, at.y) : null;
  }, [eyeOn, grid, eye, airDoc]);
  const roomMap = useMemo(
    () => (grid ? rooms(grid, dividerCells(grid, airDoc, dividers)) : null),
    [grid, airDoc, dividers],
  );
  const infos = useMemo(
    () => (grid && roomMap ? describeRooms(grid, airDoc, roomMap, tags) : []),
    [grid, roomMap, airDoc, tags],
  );
  // A day at home: how busy each spot is, and what's seen from where
  // people sit.
  const day = useMemo(
    () =>
      dayOn && grid && roomMap && infos.length
        ? dayMaps(grid, airDoc, roomMap, infos)
        : null,
    [dayOn, grid, roomMap, airDoc, infos],
  );
  // How people walk through the home.
  const circ = useMemo(
    () =>
      inAnalyse && grid && roomMap ? circulation(grid, airDoc, roomMap) : null,
    [inAnalyse, grid, roomMap, airDoc],
  );
  // Which open floor a guest can see, from the front door and walking to
  // the shared rooms, with the inside doors open, and shut; and whether each
  // room is out of sight (or in view) as wanted.
  const sight = useMemo(() => {
    if (!grid || !roomMap || !circ) return null;
    const points = guestEyes(grid, airDoc, roomMap, infos, circ);
    const shut = doorsShut(grid, airDoc);
    return {
      seen: exposureField(grid, points),
      shut: shut === grid ? null : exposureField(shut, points),
      checks: sightChecks(grid, airDoc, roomMap, infos, circ),
    };
  }, [grid, roomMap, airDoc, infos, circ]);
  const seen = sight?.seen ?? null;
  const air = airflow?.current ?? null;
  // The Coolness map needs an aircon's temperatures, or a fan's breeze to
  // feel cooler in.
  const hasCool = cooling(air);
  const coolRange = useMemo(
    (): [number, number] =>
      coolMode === "feels" ? [FEELS_MIN_C, OUTDOOR_C] : [AIRCON_C, OUTDOOR_C],
    [coolMode],
  );
  // Each room's air, for its card on the Coolness lens.
  const comfortByRoom = useMemo(
    () =>
      inAnalyse && hasCool && air && roomMap ? roomComfort(air, roomMap) : null,
    [inAnalyse, hasCool, air, roomMap],
  );
  // The hint waits for the first temperatures, then goes after 10 seconds.
  const showCoolHint = coolHint && hasCool && inAnalyse;
  useEffect(() => {
    if (!showCoolHint) return;
    const timer = setTimeout(() => setCoolHint(false), 10_000);
    return () => clearTimeout(timer);
  }, [showCoolHint]);
  // The aircons and fans on the plan, each named by the room it acts in.
  const placedAppliances = useMemo((): PlacedAppliance[] => {
    const list = appliances ?? [];
    const acting =
      grid && roomsOn
        ? placed(
            { ...airDoc, appliances: list.map((a) => ({ ...a, on: true })) },
            grid,
          )
        : [];
    return list.map((a) => {
      const k = acting.find((p) => p.a.id === a.id)?.k;
      const room = k !== undefined && roomMap ? roomMap.id[k] : -1;
      return {
        id: a.id,
        type: a.type,
        on: a.on !== false,
        room: room >= 0 ? (infos[room]?.name ?? null) : null,
      };
    });
  }, [appliances, airDoc, grid, roomsOn, roomMap, infos]);
  // Wall faces an aircon can hang on, for placing or dragging one.
  const airconSurfaces = useMemo(
    () => (inAnalyse ? computeSurfaces(airDoc, computeFaces(airDoc)) : null),
    [inAnalyse, airDoc],
  );
  const scores = useMemo(
    () =>
      grid && roomMap && visibility
        ? roomScores(grid, roomMap, visibility, air, infos, seen, {
            doc: airDoc,
            seenShut: sight?.shut,
          })
        : null,
    [grid, roomMap, visibility, air, infos, seen, sight, airDoc],
  );
  const checks = sight?.checks ?? null;
  const goals = useMemo(
    () => (scores && checks ? roomGoals(scores, infos, checks) : null),
    [scores, infos, checks],
  );
  const fixes = useMemo(
    () =>
      grid && roomMap && scores && goals
        ? fixesFor(grid, airDoc, roomMap, infos, scores, goals, dividers)
        : [],
    [grid, airDoc, roomMap, infos, scores, goals, dividers],
  );
  // Walls moving can renumber the rooms; a stale pick is dropped.
  const selectedRoom =
    pickedRoom !== null && pickedRoom < infos.length ? pickedRoom : null;
  // While choosing a room for an idea, the room under the cursor lights up.
  // Only the room under the cursor is kept, so moving within a room doesn't
  // redraw the highlight.
  const onHoverRoom = useCallback(
    (at: Vec) => {
      const p = grid && toFloor(airDoc, at);
      const k = grid && p ? grid.at(p.x, p.y) : -1;
      setHoverRoom(k >= 0 && roomMap ? roomMap.id[k] : -1);
    },
    [grid, roomMap, airDoc],
  );
  const hoverField = useMemo((): CellField | null => {
    if (!goalPicking || !grid || !roomMap) return null;
    const room = hoverRoom;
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
  }, [goalPicking, grid, roomMap, hoverRoom]);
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
  // When a search found nothing, the spots it tried, dashed by why they failed.
  const rejected = useMemo(
    () =>
      ideas.status === "done" && !staleIdeas && !ideas.result.ideas.length
        ? (ideas.result.rejected ?? []).flatMap((x) =>
            x.lines.map(([a, b]) => ({ a, b, reason: x.reason })),
          )
        : [],
    [ideas, staleIdeas],
  );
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
  // The furniture proving the idea's space works, in drawing units.
  const furniture = useMemo(
    () =>
      (currentIdea?.furniture ?? []).flatMap((p) => {
        const corners = p.corners.map((c) =>
          fromFloor(airDoc, { x: c.x, y: c.z }),
        );
        return corners.every(Boolean)
          ? [{ label: p.piece.label, corners: corners as Vec[] }]
          : [];
      }),
    [currentIdea, airDoc],
  );
  // Where people walk and step up to doors, which layout ideas keep clear:
  // shown while looking at a room, marking one, or looking at an idea.
  const showClear = selectedRoom !== null || splitting || !!currentIdea;
  const clearField = useMemo((): CellField | null => {
    if (!inAnalyse || !showClear || !grid || !circ) return null;
    const mask = keepClear(grid, circ, null);
    for (const cells of circ.approaches.values()) {
      for (const k of cells) if (seeThrough(grid, k)) mask[k] = 1;
    }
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
  }, [inAnalyse, showClear, grid, circ]);

  /**
   * Work out ideas for a goal, in the room at `target` (or the whole plan),
   * with the room boundaries given (by default, the current ones).
   */
  const startIdeas = (
    goalId: GoalId,
    target: Vec | null,
    withDividers = dividers,
  ) => {
    setGoalPicking(null);
    setHoverRoom(-1);
    setIdeaIndex(0);
    setIdeaStyle(null);
    suggestions.run({
      doc: airDoc,
      wind,
      goalId,
      target,
      space: goalId === "space" ? space : undefined,
      spaces:
        goalId === "space" && otherSpaces.length
          ? [...otherSpaces, space]
          : undefined,
      hack,
      tags,
      dividers: withDividers,
      thickness: partitionThickness,
      baseAir: airflow && !airflow.settling ? airflow.current : null,
    });
  };
  const chooseGoal = (goalId: GoalId | null) => {
    setSplitting(false);
    setDividerFrom(null);
    if (!goalId) setGoalPicking(null);
    else startIdeas(goalId, null);
  };
  const applyIdea = (_idea: Idea, variant: Variant) => {
    // Just marking a room builds nothing.
    setLastApply(
      variant.style === "mark" ? null : { after: variant.doc, tags, dividers },
    );
    if (variant.style !== "mark") {
      dispatch({
        type: "apply-walls",
        walls: variant.doc.walls,
        nodes: variant.doc.nodes,
        openings: variant.doc.openings,
      });
    }
    const { tag, tags: many, dividers: added, replacesDividers } = variant;
    const fresh = many ?? (tag ? [tag] : []);
    if (fresh.length) setTags((t) => [...fresh, ...t]);
    setDividers((ds) => {
      // A real wall now stands where the user's boundary was.
      let next = ds.filter((d) => !replacesDividers.includes(d.id));
      for (const d of added)
        next = [...next, { ...d, id: nextDividerId(next) }];
      return next;
    });
    suggestions.clear();
  };

  /** Put an aircon or fan on the plan, where Check & improve's click found room for it. */
  const addAppliance = (spot: ApplianceSpot) => {
    dispatch({ type: "place-appliance", appliance: spot });
    setPlacing(null);
    // The first aircon or fan unlocks the Coolness map: point it out. A fan
    // also shows on the Airflow map straight away.
    if (!hasCool) setCoolHint(true);
    if (
      spot.type !== "aircon" &&
      overlay !== "airflow" &&
      overlay !== "coolness"
    ) {
      setOverlay("airflow");
    }
  };

  /** Do what a "what to fix" item says. */
  const runFix = (fix: Fix) => {
    const action = fix.action;
    if (!action) return;
    // Ideas and room boundaries are worked on in New walls.
    if (action.kind === "ideas" || action.kind === "boundary") {
      setAnalysing(false);
    }
    if (action.kind === "ideas") startIdeas(action.goalId, action.target);
    else if (action.kind === "boundary") {
      setDrawThen(action.then ?? null);
      setGoalPicking(null);
      setSplitting(true);
      setDividerFrom(null);
    } else if (action.kind === "open-window") {
      dispatch({ type: "set-opening-open", id: action.openingId, open: 1 });
    } else {
      // A fan goes on the plan, here in Check & improve.
      setPickedAppliance(null);
      setPlacing("floor-fan");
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
    if (!roomsOn) return undefined;
    // The lenses and the eye are Check & improve's; New walls has the rooms.
    const field = !inAnalyse
      ? null
      : overlay === "footfall"
        ? grid && day && fieldFromSeen(grid, day.footfall)
        : overlay === "seen"
          ? grid && day && fieldFromSeen(grid, seenCount(day.seen))
          : overlay === "airflow"
            ? air && fieldFromAir(air, "speed")
            : overlay === "coolness"
              ? hasCool && air
                ? fieldFromComfort(air, coolMode)
                : null
              : null;
    return {
      field: hoverField ?? field ?? null,
      // Air speed on the same fixed scale as the 3D view, square-rooted so a
      // gentle draught still shows next to the jet through the front door.
      range: hoverField
        ? [0, 1]
        : overlay === "coolness"
          ? coolRange
          : overlay === "airflow"
            ? [0, 1.5]
            : undefined,
      scale: !hoverField && overlay === "airflow" ? "sqrt" : "linear",
      arrows: !hoverField && overlay === "airflow" && arrows ? air : null,
      eye: eyeOn ? eye : null,
      isovist: eyeOn ? eyeView : null,
      // Without the eye, a press on open floor pans, as with Move.
      onEye: eyeOn ? setEye : undefined,
      // On New walls, clicking a room's floor opens it to name.
      onFloor:
        designing && !goalPicking && !splitting && grid && roomMap
          ? (at: Vec) => {
              const f = toFloor(airDoc, at);
              const k = f ? grid.at(f.x, f.y) : -1;
              setPickedRoom(
                k >= 0 && roomMap.id[k] >= 0 ? roomMap.id[k] : null,
              );
            }
          : undefined,
      rooms: infos.flatMap((info) => {
        const at = fromFloor(airDoc, { x: info.anchor.x, y: info.anchor.z });
        const mine = goals?.filter((g) => g.room === info.room) ?? [];
        return at
          ? [
              {
                name: info.name,
                at,
                status: !mine.length
                  ? null
                  : mine.some((g) => g.met === false)
                    ? ("fix" as const)
                    : ("ok" as const),
                selected: selectedRoom === info.room,
              },
            ]
          : [];
      }),
      onRoom: setPickedRoom,
      dividers,
      divider: splitting ? { from: dividerFrom } : null,
      onDividerPoint: () => {},
      pickRoom: null,
      clear: clearField,
      rejected,
      ideaRoom,
      furniture,
      onHover: goalPicking ? onHoverRoom : null,
      preview,
      appliances: null,
      placing: null,
      roomCard: null,
    };
  }, [
    roomsOn,
    inAnalyse,
    eyeOn,
    hasCool,
    coolMode,
    coolRange,
    designing,
    roomMap,
    overlay,
    day,
    arrows,
    grid,
    air,
    eye,
    eyeView,
    infos,
    airDoc,
    goals,
    selectedRoom,
    dividers,
    splitting,
    dividerFrom,
    hoverField,
    goalPicking,
    onHoverRoom,
    preview,
    rejected,
    clearField,
    ideaRoom,
    furniture,
  ]);
  // Picking a room, or finishing a boundary a fix asked for, starts a search
  // with the latest plan and settings, so they're attached each render
  // rather than kept in the memo.
  const pickedInfo = selectedRoom !== null ? infos[selectedRoom] : undefined;
  const canvasAnalysis: AnalysisLayer | undefined = analysis && {
    ...analysis,
    // On Check & improve, a room's label opens its numbers.
    roomCard:
      inAnalyse && pickedInfo ? (
        <RoomCoolCard
          name={pickedInfo.name}
          comfort={comfortByRoom?.[pickedInfo.room] ?? null}
          aircon={!!air?.temp}
          mode={coolMode}
          onClose={() => setPickedRoom(null)}
        />
      ) : null,
    appliances: inAnalyse
      ? {
          selected: pickedAppliance,
          onSelect: (id) => {
            setPickedAppliance(id);
            setTuning(null);
          },
          // An aircon slides along the walls, never off them; a fan goes
          // anywhere on open floor indoors.
          spotFor: (id, at) => {
            const a = appliances?.find((x) => x.id === id);
            if (!a || !grid) return null;
            return a.type === "aircon"
              ? airconSurfaces && airconSpot(airDoc, airconSurfaces, grid, at)
              : fanSpot(airDoc, grid, a.type, at);
          },
          // Only where it is: a floor fan keeps the way it's turned.
          onMove: (id, spot) =>
            dispatch({
              type: "set-appliance",
              id,
              change: { x: spot.x, y: spot.y, facing: spot.facing },
            }),
        }
      : null,
    placing:
      inAnalyse && placing && grid
        ? {
            spotAt: (at) =>
              placing === "aircon"
                ? airconSurfaces && airconSpot(airDoc, airconSurfaces, grid, at)
                : fanSpot(airDoc, grid, placing, at),
            onPlace: addAppliance,
            miss:
              placing === "aircon"
                ? "Click near a wall inside your home to hang the aircon on it."
                : "Click the floor inside your home to put the fan there.",
          }
        : null,
    pickRoom: goalPicking ? (at) => startIdeas(goalPicking, at) : null,
    onDividerPoint: (at: Vec) => {
      if (!dividerFrom) {
        setDividerFrom(at);
        return;
      }
      const end = dividerEnd(dividerFrom, at);
      if (end.x !== dividerFrom.x || end.y !== dividerFrom.y) {
        const next = [
          ...dividers,
          { id: nextDividerId(dividers), a: dividerFrom, b: end },
        ];
        setDividers(next);
        // A fix asked for this boundary: now look for its ideas.
        if (drawThen) startIdeas(drawThen.goalId, drawThen.target, next);
      }
      setDrawThen(null);
      setDividerFrom(null);
      setSplitting(false);
    },
  };

  /** Change a room's name, what it's for, how visible it should be, or what it needs. */
  const changeRoom = (room: number, change: RoomChange) => {
    const info = infos[room];
    const at =
      info && fromFloor(airDoc, { x: info.anchor.x, y: info.anchor.z });
    if (!grid || !roomMap || !at) return;
    setTags((t) => retag(grid, airDoc, roomMap, t, room, at, change, info));
  };
  /** Forget what the user said about a room. */
  const resetRoom = (room: number) => {
    if (!grid || !roomMap) return;
    setTags((t) => untag(grid, airDoc, roomMap, t, room));
  };
  /**
   * Undo, also taking back the room name and boundaries of an idea when it's
   * the idea's walls being undone.
   */
  const undo = () => {
    if (lastApply && lastApply.after.walls === doc.walls) {
      setTags(lastApply.tags);
      setDividers(lastApply.dividers);
      setLastApply(null);
    }
    dispatch({ type: "undo" });
    setToast(null);
  };
  const labels = ["Plan", "Size & height", "Existing walls", "New walls"];
  const editorParts = {
    labels,
    at: partAt,
    // Every part opened before can be gone to again, back or forward, from
    // the bar or "Return to": what the plan allows, or further if it got
    // there before going back.
    reached: Math.max(reached, journey.editorReached),
    onSelect: (part: number) => {
      if (part === 0) {
        setChoosing(true);
        return;
      }
      setChoosing(false);
      if (overPlan) return;
      if (part > partAt) {
        goForward(part);
        return;
      }
      // Back: Existing walls unfreezes the flat's walls to correct them; Size
      // & height opens to measure again.
      if (part === 2 && phase === "edit") fixWalls();
      setRevisit(part === 1 ? { part: 1, loadId: state.loadId } : null);
    },
  };

  /**
   * Forward to a part reached before, doing on the way what Next would:
   * setting the sizes, then confirming the plan. If something on the way
   * still needs fixing, it stops there and shows what, as Next does.
   */
  const goForward = (part: number) => {
    const showAt = (at: number) => {
      setRevisit(at === 1 ? { part: 1, loadId: state.loadId } : null);
      setIssuesShownFor(`${state.loadId}:${at}`);
      return false;
    };
    if (partAt <= 1) {
      if (sizeIssues.length > 0) return showAt(1);
      applyScale();
      if (state.checkSizes) dispatch({ type: "sizes-checked" });
      setMeasuringOn(false);
    }
    // A confirmed plan is fixed again by unfreezing its walls.
    if (part === 2 && phase === "edit") fixWalls();
    if (part === 3 && phase === "review") {
      if (planIssues(state).some((i) => i.part === "check")) return showAt(2);
      dispatch({ type: "confirm" });
      setSelection(null);
    }
    setRevisit(null);
    return true;
  };

  /**
   * Leave the editor for a later step, first finishing its parts the way
   * Next would (sizes, then confirming the plan), so the later steps get
   * the finished plan. Stays, showing what to fix, if something isn't done.
   */
  const leaveFor = (go: () => void) => () => {
    if (phase !== "empty" && partAt < 3 && !goForward(3)) return;
    go();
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
          partitionThickness,
          flipped,
        )
      : null;

  /** Switch to drawing a wall that starts where the measurement put it. */
  const startWallFromMeasurement = () => {
    if (!placement) return;
    setTool("wall");
    updateRuler(null);
    // The wall starts at the measured point on the face, its near face on
    // the mark. An ö.Wall's thickness is set, so it goes past the mark
    // (or before it, flipped) and only its length is left to choose.
    const from = { x: placement.mark.x, y: placement.mark.y };
    setDrawFrom(from);
    if (phase === "edit") {
      const dx = placement.farEdge.x - from.x;
      const dy = placement.farEdge.y - from.y;
      const axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      const off = axis === "x" ? dx : dy;
      setDrawSide({
        from,
        side: { axis, sign: off < 0 ? -1 : 1, thickness: partitionThickness },
      });
    }
    notify(null);
  };

  const selectTool = useCallback(
    (next: Tool) => {
      // The scale is measured on Size & height.
      if (next === "calibrate") {
        setRevisit({ part: 1, loadId: state.loadId });
        setRuler(null);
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
    [doc.scale, state.loadId, notify],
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

  const open = (file: EditorFile, template = false) => {
    startOver();
    setChoosing(false);
    setTags([]);
    setDividers([]);
    setSplitting(false);
    setDividerFrom(null);
    setPickedRoom(null);
    dispatch(
      file.kind === "draft"
        ? { type: "load-draft", draft: file.draft }
        : { type: "load-layout", layout: file.layout, template },
    );
    setSelection(null);
    setTool("select");
    setRuler(null);
    setDrawFrom(null);
    notify(null);
    setView("2d");
    setSettings((s) => ({ ...s, showUnderlay: true }));
  };

  // Pick up the plan saved before visiting another step (the style quiz),
  // and open what that step asked for: 3D, with its look on the walls.
  // The tab's storage and URL can only be read after hydration. A layout
  // effect, so the restored plan (or 3D) is what first paints, not an empty
  // editor; `arrived` keeps the editor hidden until then.
  const [arrived, setArrived] = useState(false);
  /* eslint-disable react-hooks/set-state-in-effect */
  useLayoutEffect(() => {
    setArrived(true);
    const arrival = takeArrival();
    const saved = loadPlan();
    const step = arrival.view === "analyse" ? "Analyse" : "3D";
    if (!saved) {
      if (arrival.view === "3d" || arrival.view === "analyse") {
        notify(`Draw and confirm your plan first, then come back for ${step}.`);
      }
      return;
    }
    // Start fetching the 3D view now; it's likely next.
    void import("./View3D");
    dispatch({ type: "load-layout", layout: saved });
    if (arrival.view !== "3d" && arrival.view !== "analyse") return;
    if (!saved.scale || saved.ceilingHeightM === null) {
      notify(`Set the scale and ceiling height first, then open ${step}.`);
      return;
    }
    if (arrival.view === "analyse") {
      setAnalysing(true);
      return;
    }
    if (arrival.look) dispatch({ type: "apply-look", lookId: arrival.look });
    setView("3d");
  }, [notify]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Keep the plan in this browser, so it survives the other steps and
  // closing the tab. Saved after every finished input (anything that adds
  // an undo step, or the end of a drag), a second after any other change,
  // and straight away on Next, the Save button and leaving the page. A drag
  // in progress changes the plan on every move but isn't saved until it ends.
  const unsaved = useRef<Doc | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The plan as last saved, and whether that save failed, for the status
  // beside the bar: saving while the plan differs, then saved or not.
  const [savedDoc, setSavedDoc] = useState<Doc | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // Saving on request, shown even when nothing has changed.
  const [savingNow, setSavingNow] = useState(false);
  // Saved while confirmed, and while a confirmed plan is opened again to fix
  // its walls, so going back never stops saving.
  const saving = phase === "edit" || !!state.reopened;
  const writeSave = useCallback((plan: Doc) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    setSaveFailed(!savePlan(plan));
    setSavedDoc(plan);
    unsaved.current = null;
  }, []);
  /** Save now, showing "Saving…" first so the status always moves. */
  const saveNow = () => {
    if (!saving) return;
    const plan = doc;
    setSavingNow(true);
    // Two frames: the status paints "Saving…" before the save runs.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        writeSave(plan);
        setSavingNow(false);
      }),
    );
  };
  const undoSteps = state.past.length;
  const lastSteps = useRef(undoSteps);
  useEffect(() => {
    if (!saving) return;
    unsaved.current = doc;
    // A finished input adds an undo step: save on the next frame. Anything
    // else waits for a second's quiet.
    const finished = undoSteps !== lastSteps.current;
    lastSteps.current = undoSteps;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => writeSave(doc), finished ? 16 : 1000);
  }, [doc, saving, undoSteps, writeSave]);
  // Leaving the page or switching away saves what's waiting.
  useEffect(() => {
    const flush = () => {
      if (unsaved.current) writeSave(unsaved.current);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      // Leaving the editor for another step saves too.
      if (unsaved.current) savePlan(unsaved.current);
    };
  }, [writeSave]);
  useEffect(() => saveRooms({ tags, dividers }), [tags, dividers]);

  // Open the quiz in the nav bar once the plan is ready for it. Skipped until
  // the saved plan has had its chance to load, so it doesn't flicker shut.
  const planReady = !no3d;
  useEffect(() => {
    if (state.loadId === 0) return;
    updateJourney((j) => (j.planReady === planReady ? j : { ...j, planReady }));
  }, [planReady, state.loadId]);

  // The furthest part of the editor opened, kept with the journey so the way
  // forward outlasts going back, and leaving the page. A new plan starts over.
  useEffect(() => {
    if (state.loadId === 0 || partAt === 0) return;
    updateJourney((j) =>
      j.editorReached >= partAt ? j : { ...j, editorReached: partAt },
    );
  }, [partAt, state.loadId]);
  const startOver = () => updateJourney((j) => ({ ...j, editorReached: 0 }));

  // The way on to the quiz, from the nav bar or the Inspector: straight there
  // with a partition, or asking first without one.
  const confirmQuiz = hasPartitions ? undefined : () => setAskQuiz(true);

  const switchView = (next: View) => {
    setView(next);
    setAnalysing(false);
    setSelection(null);
    setRuler(null);
    setDrawFrom(null);
  };

  const startAnalyse = () => {
    switchView("2d");
    setTool("select");
    setAnalysing(true);
  };

  /** Run something that replaces the plan, asking first if it has partitions. */
  /**
   * Run something that starts a new plan. Over a plan already there, it asks
   * first, and starting over erases the whole project: the plan, its rooms,
   * the quiz answers and the design.
   */
  const replacePlan = (run: () => void) => {
    if (phase === "empty") return run();
    setPending(() => () => {
      clearPlan();
      resetJourney();
      run();
    });
  };

  const pickTemplate = (template: Template) =>
    replacePlan(() => open(loadTemplate(template), true));
  const uploadPlan = () => replacePlan(() => planInput.current?.click());

  const newBlank = () => {
    startOver();
    setChoosing(false);
    setTags([]);
    setDividers([]);
    setSplitting(false);
    setDividerFrom(null);
    setPickedRoom(null);
    dispatch({ type: "new-blank" });
    setView("2d");
    setSelection(null);
    setTool("select");
    setRuler(null);
    setDrawFrom(null);
    notify(null);
  };

  /**
   * Send an image to the floor plan reader and open its draft for review. The server queues
   * uploads when it's busy; if even the queue is full it answers 503, and we quietly try again
   * so the user just sees one wait. The server's queue limits are in
   * src/features/plan-vectorizer/server/PlanVectorizerQueue.ts.
   */
  const readPlan = async (file: File) => {
    const abort = new AbortController();
    readAbort.current = abort;
    setReading(true);
    notify(null);
    const giveUpAt = Date.now() + 3 * 60_000;
    try {
      const body = new FormData();
      body.append("file", file);
      let res = await fetch("/api/plans/vectorize", {
        method: "POST",
        body,
        signal: abort.signal,
      });
      while (res.status === 503 && Date.now() < giveUpAt) {
        const after = Number(res.headers.get("Retry-After"));
        const seconds = Number.isFinite(after) ? after : 5;
        // Wait before retrying, but stop waiting at once if the user cancels.
        await new Promise<void>((done) => {
          const timer = setTimeout(
            done,
            Math.min(Math.max(seconds, 2), 15) * 1000,
          );
          abort.signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              done();
            },
            { once: true },
          );
        });
        if (abort.signal.aborted) return;
        res = await fetch("/api/plans/vectorize", {
          method: "POST",
          body,
          signal: abort.signal,
        });
      }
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
      // Cancelling is the user's choice, not an error worth a notice.
      if (!abort.signal.aborted) notify("Couldn't read that floor plan.");
    } finally {
      if (readAbort.current === abort) readAbort.current = null;
      setReading(false);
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
          : openingName(doc, selection.id);
    dispatch({ type: "delete", kind: selection.kind, id: selection.id });
    setSelection(null);
    notify(`${what} deleted`, true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open question has the keyboard until it's answered.
      if (pending || askQuiz) return;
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
        // The visualiser handles its own keys.
        return;
      } else if (key === "escape") {
        setPlacing(null);
        setPickedAppliance(null);
        if (inAnalyse) setPickedRoom(null);
        setGoalPicking(null);
        setHoverRoom(-1);
        setSplitting(false);
        setDividerFrom(null);
        dismiss();
        // Esc first stops what's half done (a wall being drawn, a
        // measurement), then lets go of the tool in hand and the selection.
        if (drawFrom) setDrawFrom(null);
        else if (ruler) updateRuler(null);
        else if (measuring) setMeasuringOn(false);
        else {
          if (tool !== "select" && !measuring) selectTool("select");
          setSelection(null);
        }
      } else if (key === "enter") {
        // Enter takes the step in hand, as a click where the cursor is.
        if (drawFrom) canvas.current?.confirmStep();
      } else if (
        (key === "delete" || key === "backspace") &&
        inAnalyse &&
        pickedAppliance
      ) {
        dispatch({ type: "delete-appliance", id: pickedAppliance });
        setPickedAppliance(null);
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
        const next = TOOL_KEYS[key];
        selectTool(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Before the saved plan is read: just the page, not an empty editor.
  if (!arrived) return <div className="h-dvh bg-background" />;

  if (in3d) {
    return (
      <Visualiser
        doc={doc}
        dispatch={dispatch}
        onBack={() => switchView("2d")}
        onAnalyse={startAnalyse}
        onSave={saveNow}
        saved={
          saveFailed
            ? { warn: "Not saved: your browser's storage is full or blocked" }
            : savingNow || savedDoc !== doc
              ? "Saving…"
              : true
        }
        tags={tags}
        dividers={dividers}
      />
    );
  }

  // The top of the inspector: the tool being used, or else the selection.
  const context =
    // The scale is measured in the Size & height card itself.
    tool === "calibrate" ? null : tool === "wall" && drawFrom && doc.scale ? (
      <LengthBox
        inputRef={lengthInput}
        step={drawStep ?? "length"}
        thicknessSet={phase !== "review"}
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
        onEditExisting={
          editorParts.at === 3 ? () => editorParts.onSelect(2) : undefined
        }
      />
    ) : (
      // Existing walls starts from a wall; New walls has its overview.
      editorParts.at === 2 && <NothingSelected />
    );

  // The one Back and Next pair for whatever 2D part is showing. The 3D
  // visualiser shows its own. Next is always available: pressing it with
  // something left to fix shows each issue where it's fixed instead.
  const planPart = phase === "empty" || choosing;
  // On Size & height, the line drawn on the plan and its typed length make
  // the scale, set when Next is pressed (or Enter in the field).
  // The wall the size is worked out from: a new one being measured, or the
  // one it was last set from, whose length can be typed again.
  const reference = doc.scale?.reference;
  const scaleLine =
    measuring && ruler?.b
      ? ruler
      : !measuring && reference
        ? { a: reference.a, b: reference.b }
        : null;
  const scaleIssue = !canMeasure
    ? null
    : measuring && ruler?.b
      ? lengthProblem(scaleMm ?? "")
      : measuring
        ? "Click both ends of a wall whose length you know."
        : !doc.scale
          ? "Measure a wall you know to size your plan."
          : scaleMm !== null
            ? lengthProblem(scaleMm)
            : null;
  const sizeIssues: StepIssue[] = [
    ...(scaleIssue
      ? [
          {
            id: scaleLine ? "scale-length" : "scale-measure",
            message: scaleIssue,
          },
        ]
      : []),
    ...planIssues(state).filter((i) => i.id === "ceiling"),
  ];
  /**
   * Set the size from the wall's length as typed: a new wall just measured,
   * or the one it was set from with a different length. The wall and its
   * length then stay in view, ready to change again.
   */
  const applyScale = () => {
    if (!scaleLine || scaleMm === null) return;
    const result = measureScale(doc, scaleLine, scaleMm);
    if ("error" in result) return;
    dispatch({ type: "set-scale", scale: result.scale });
    updateRuler(null);
    setScaleMm(null);
    setMeasuringOn(false);
  };
  /** Start or stop measuring a different wall for the plan's size. */
  const measure = (on: boolean) => {
    setMeasuringOn(on);
    updateRuler(null);
    setScaleMm(null);
  };
  // Which part of which plan, so an earlier plan's issues never show on a new one.
  const partKey = `${state.loadId}:${planPart ? "plan" : inAnalyse ? "analyse" : editorParts.at}`;
  const partIssues: StepIssue[] = planPart
    ? choosing
      ? []
      : [
          {
            id: "start-options",
            message: "Upload your floor plan, or pick a template.",
          },
        ]
    : inAnalyse
      ? []
      : editorParts.at === 1
        ? sizeIssues
        : editorParts.at === 2
          ? planIssues(state).filter((i) => i.part === "check")
          : [];
  const issuesShown = issuesShownFor === partKey;
  const shownIssues = issuesShown ? partIssues : [];
  const issueFor = (id: string) =>
    shownIssues.find((i) => i.id === id)?.message ?? null;
  const withIssues = (next: NextAction): NextAction => ({
    ...next,
    issues: partIssues,
    issuesShown,
    onShowIssues: () => setIssuesShownFor(partKey),
  });
  const backPart: BackTarget = {
    onClick: () => editorParts.onSelect(editorParts.at - 1),
  };
  const nav: { back?: BackTarget; next: NextAction } | null = in3d
    ? null
    : planPart
      ? {
          next: choosing
            ? { label: "Keep my plan", onClick: () => setChoosing(false) }
            : withIssues({ label: "Next: Size & height" }),
        }
      : inAnalyse
        ? {
            back: { onClick: () => setAnalysing(false) },
            next: {
              label: "Next: Quiz",
              onClick: confirmQuiz ?? (() => router.push("/quiz")),
            },
          }
        : editorParts.at === 1
          ? {
              back: backPart,
              next: withIssues({
                label:
                  phase === "review"
                    ? "Next: Existing walls"
                    : "Next: New walls",
                onClick: () => {
                  applyScale();
                  if (state.checkSizes) dispatch({ type: "sizes-checked" });
                  setMeasuringOn(false);
                  setRevisit(null);
                },
              }),
            }
          : editorParts.at === 2
            ? {
                back: backPart,
                next: withIssues({
                  // Confirms the plan on the way.
                  label: "Confirm existing walls",
                  onClick: () => {
                    dispatch({ type: "confirm" });
                    setSelection(null);
                  },
                }),
              }
            : {
                back: backPart,
                next: {
                  label: "Next: Check & improve",
                  onClick: startAnalyse,
                },
              };

  // The Plan part: picking or changing the plan, with nothing else around.
  const onPlan = phase === "empty" || overPlan;
  // The card at the top of the panel for the open part.
  const stepCard =
    editorParts.at === 1 ? (
      <SizeCard
        doc={doc}
        dispatch={dispatch}
        canMeasure={canMeasure}
        kind={state.blank ? "blank" : state.template ? "template" : "upload"}
        onStandard={
          state.standardScale && doc.scale !== state.standardScale
            ? () => dispatch({ type: "use-standard-scale" })
            : undefined
        }
        measuring={measuring}
        onMeasure={measure}
        ruler={ruler}
        mm={scaleMm}
        onMm={setScaleMm}
        onApply={applyScale}
        scaleIssue={issueFor("scale-length") ?? issueFor("scale-measure")}
        ceilingIssue={issueFor("ceiling")}
        standard={!!state.template}
      />
    ) : editorParts.at === 2 && phase === "review" ? (
      <ReviewCard
        doc={doc}
        warnings={state.warnings}
        selection={selection}
        onSelect={setSelection}
        issue={issueFor("review-card")}
        template={!!state.template}
        blank={!!state.blank}
      />
    ) : editorParts.at === 3 && !selection ? (
      <>
        <LayoutCard />
        <NewWallsPanel
          ideasShown={shownIdeas.length}
          infos={infos}
          scores={scores}
          goals={goals}
          selected={selectedRoom}
          onSelect={setPickedRoom}
          onChange={changeRoom}
          onReset={resetRoom}
          picking={goalPicking}
          onPickSpace={(on) => {
            setSplitting(false);
            setGoalPicking(on ? "space" : null);
          }}
          space={space}
          onSpace={(change) => setSpace((s) => ({ ...s, ...change }))}
          others={otherSpaces}
          onAddSpace={() => setOtherSpaces((list) => [...list, space])}
          onRemoveSpace={(i) =>
            setOtherSpaces((list) => list.filter((_, n) => n !== i))
          }
          hack={hack}
          onHack={setHack}
          onGoal={chooseGoal}
          state={ideas}
          stale={staleIdeas}
          dividers={dividers.length}
          drawing={splitting}
          drawHint={
            drawThen
              ? `Draw a line across the opening between ${drawThen.room} and the living room: click where it starts, then where it ends. Then we’ll suggest a door or screen there.`
              : null
          }
          onSplit={() => {
            setSplitting((on) => !on);
            setDrawThen(null);
            setDividerFrom(null);
            setGoalPicking(null);
          }}
          onRemoveDivider={(i) =>
            setDividers((ds) => ds.filter((_, n) => n !== i))
          }
          onShowSight={() => {}}
        />
      </>
    ) : null;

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
              they are. Press Next when you&rsquo;ve finished.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={fixWalls}>Fix walls</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* The foot is kept clear for the Back and Next bar. */}
      <div className={cn("flex h-dvh flex-col bg-background", STEP_BAR_SPACE)}>
        {inAnalyse ? (
          <JourneyNav
            current="analyse"
            onSave={saveNow}
            saved={
              saveFailed
                ? {
                    warn: "Not saved: your browser's storage is full or blocked",
                  }
                : saving
            }
            actions={{
              editor: () => setAnalysing(false),
              quiz: confirmQuiz,
              "3d": () => switchView("3d"),
            }}
          />
        ) : (
          <JourneyNav
            current="editor"
            parts={editorParts}
            onSave={phase === "empty" ? undefined : saveNow}
            cantSave={
              saving
                ? null
                : "Your plan saves once you confirm its existing walls."
            }
            saved={
              phase === "empty"
                ? null
                : !saving
                  ? "Saved once you confirm your existing walls"
                  : saveFailed
                    ? {
                        warn: "Not saved: your browser's storage is full or blocked",
                      }
                    : savingNow || savedDoc !== doc
                      ? "Saving…"
                      : true
            }
            actions={{
              analyse: leaveFor(startAnalyse),
              quiz: leaveFor(confirmQuiz ?? (() => router.push("/quiz"))),
              "3d": leaveFor(() => switchView("3d")),
              buy: leaveFor(() => router.push("/buy")),
            }}
          />
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:flex-row">
          <main
            className={cn(
              "@container relative min-h-80 min-w-0 flex-1 overflow-hidden rounded-xl border bg-muted",
              onPlan && "border-transparent bg-background",
            )}
            // A faint dot grid behind the plan.
            style={{
              backgroundImage:
                "radial-gradient(circle, var(--border) 1px, transparent 1.5px)",
              backgroundSize: "20px 20px",
            }}
          >
            <EditorCanvas
              key={state.loadId}
              ref={canvas}
              state={state}
              dispatch={dispatch}
              tool={tool}
              settings={drawSettings}
              selection={selection}
              onSelect={setSelection}
              ruler={ruler}
              // On Size & height, clicks mark a wall only while measuring.
              onRuler={canMeasure && !measuring ? () => {} : updateRuler}
              drawFrom={drawFrom}
              onDrawFrom={setDrawFrom}
              drawSide={drawSide}
              onDrawSide={setDrawSide}
              drawJoint={drawJoint}
              onDrawJoint={setDrawJoint}
              partition={placement}
              partitions={editorParts.at === 3}
              onNotice={notify}
              onDragEnd={saveNow}
              onDragging={holdAnalysis}
              analysis={canvasAnalysis}
              toolbar={
                phase !== "empty" &&
                !inAnalyse &&
                // Size & height has no tools: its panel measures a wall.
                editorParts.at !== 1 && (
                  <ToolPalette
                    tool={tool}
                    scaleKnown={!!doc.scale}
                    onlyScale={measuring}
                    partitions={editorParts.at === 3}
                    onTool={selectTool}
                    canUndo={state.past.length > 0}
                    canRedo={state.future.length > 0}
                    onUndo={undo}
                    onRedo={() => dispatch({ type: "redo" })}
                  />
                )
              }
            />

            {/* Along the top right: the canvas switches and the legend. */}
            {phase !== "empty" && !inAnalyse && (
              <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col-reverse items-start gap-2 @3xl:flex-row @3xl:justify-between">
                <span />
                {!in3d && (
                  <div className="pointer-events-auto flex flex-col items-end gap-2 self-end">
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
                      opacity={doc.underlay?.opacity ?? 1}
                      onOpacity={(opacity) =>
                        dispatch({ type: "set-underlay-opacity", opacity })
                      }
                    />
                    <Legend />
                  </div>
                )}
              </div>
            )}

            {(phase === "empty" || overPlan) && (
              <div
                // Plain, covering the canvas, so the start page is all there is.
                className="absolute inset-0 z-10 flex items-center justify-center bg-background p-6"
              >
                <StartPage
                  reading={reading}
                  onBrowse={uploadPlan}
                  onFile={(file) => replacePlan(() => void readPlan(file))}
                  onPick={pickTemplate}
                  onBlank={() => replacePlan(newBlank)}
                  onNotice={notify}
                  issue={issueFor("start-options")}
                />
              </div>
            )}

            {reading && (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-0 z-20 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm"
              >
                <Card className="w-full max-w-xs">
                  <CardContent className="flex flex-col items-center gap-3 text-center">
                    <LoaderCircle className="size-8 animate-spin text-muted-foreground" />
                    <div>
                      <p className="font-medium">Reading your floor plan…</p>
                      <p className="text-sm text-muted-foreground">
                        This can take up to a minute.
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => readAbort.current?.abort()}
                    >
                      Cancel
                    </Button>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* The tool in hand's one line, above the toolbar; a message
                from the editor takes its place while it shows. */}
            {!shownToast &&
              !onPlan &&
              !inAnalyse &&
              editorParts.at >= 2 &&
              toolHint(tool, drawStep, !!doc.scale, editorParts.at === 3) && (
                <div className="pointer-events-none absolute inset-x-3 bottom-36 flex justify-center @3xl:bottom-24">
                  <p className="max-w-md rounded-full border bg-card px-3.5 py-1.5 text-center text-xs text-muted-foreground shadow-xs">
                    {toolHint(
                      tool,
                      drawStep,
                      !!doc.scale,
                      editorParts.at === 3,
                    )}
                  </p>
                </div>
              )}
            <Toast
              toast={shownToast}
              undoKeys={undoKeys.undo}
              onUndo={undo}
              onDismiss={dismiss}
            />

            {roomsOn && currentIdea && currentVariant && (
              // The idea floats over the plan it's drawn on, beside the
              // Check panel, and goes when it's applied or closed.
              <div className="absolute top-3 right-3 z-20 w-[26rem] max-w-[calc(100%-1.5rem)]">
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

            {inAnalyse &&
              (overlay === "airflow" || overlay === "coolness") &&
              !air && (
                // Airflow runs in a worker, so the plan stays usable while
                // its first frame is worked out; the dim says it's coming.
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center bg-background/50"
                >
                  <div className="flex items-center gap-2 rounded-xl bg-background/95 px-3 py-2 text-sm shadow-sm ring-1 ring-foreground/10">
                    <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
                    Working out the airflow…
                  </div>
                </div>
              )}

            {inAnalyse && (
              // What the colours mean and which to show, in the corner next
              // to the Check panel, so everything is on one side.
              <div className="absolute right-3 bottom-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2">
                <ColourKey
                  overlay={overlay}
                  isovist={eyeView}
                  homeM2={roomMap?.areaM2.reduce((a, b) => a + b, 0) ?? 0}
                  coolMode={coolMode}
                  coolRange={coolRange}
                  hint={
                    goalPicking
                      ? `Click where${goalPicking === "space" ? ` the ${spaceName(space).toLowerCase()}` : GOALS[goalPicking].newRoomLabel ? ` the ${GOALS[goalPicking].newRoomLabel.toLowerCase()}` : ""} should go. Esc cancels.`
                      : placing && inAnalyse
                        ? placing === "aircon"
                          ? "Click near a wall inside your home to hang the aircon on it. Esc cancels."
                          : "Click the floor inside your home to put the fan there. Esc cancels."
                        : splitting
                          ? "Click where the room starts, then where it ends. Esc cancels."
                          : rejected.length
                            ? "Dashed lines are spots we tried that don’t work: amber blocks the way through, purple is at a window, orange is at a door, grey is too small or an odd shape. Hover one to see why."
                            : eyeOn
                              ? HINT_ANALYSE
                              : HINT_ANALYSE_PAN
                  }
                />
                <ViewSwitcher
                  overlay={overlay}
                  onOverlay={setOverlay}
                  hasCool={hasCool}
                  coolHint={showCoolHint}
                  onCoolHintClose={() => setCoolHint(false)}
                  wind={wind}
                  onWind={setWind}
                  arrows={arrows}
                  onArrows={setArrows}
                />
              </div>
            )}
          </main>

          {inAnalyse ? (
            <SidePanel label="Check & improve">
              <CheckPanel
                fixes={fixes}
                onFix={runFix}
                goals={goals}
                busy={ideas.status === "running"}
              >
                <CoolingCard
                  placing={placing}
                  onPlacing={(type) => {
                    setPlacing(type);
                    if (type) setPickedAppliance(null);
                  }}
                  appliances={placedAppliances}
                  selected={pickedAppliance}
                  onSelect={(id) => {
                    setPlacing(null);
                    setTuning(null);
                    setPickedAppliance(pickedAppliance === id ? null : id);
                  }}
                  selectedCard={
                    pickedAppliance && (
                      <ApplianceCard
                        doc={
                          tuning
                            ? {
                                ...doc,
                                appliances: doc.appliances?.map((a) =>
                                  a.id === tuning.id ? { ...a, ...tuning } : a,
                                ),
                              }
                            : doc
                        }
                        picked={{ kind: "appliance", id: pickedAppliance }}
                        dispatch={dispatch}
                        onTune={setTuning}
                        onRemoved={() => setPickedAppliance(null)}
                      />
                    )
                  }
                  air={air}
                />
                <CoolModeCard
                  mode={coolMode}
                  onMode={(mode) => {
                    setCoolMode(mode);
                    // Picking how to read it means looking at it.
                    setOverlay("coolness");
                    setCoolHint(false);
                  }}
                  enabled={hasCool}
                />
              </CheckPanel>
            </SidePanel>
          ) : onPlan ? null : (
            <Inspector
              state={state}
              card={stepCard}
              context={context}
              part={editorParts.at}
            />
          )}
        </div>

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
        <NoWallDialog
          open={askQuiz}
          onAddWall={() => {
            setAskQuiz(false);
            setAnalysing(false);
            selectTool("wall");
          }}
          onContinue={() => {
            setAskQuiz(false);
            router.push("/quiz");
          }}
        />
        <ReplaceDialog
          open={!!pending}
          onCancel={() => setPending(null)}
          onReplace={() => {
            setPending(null);
            pending?.();
          }}
        />
      </div>
      {nav && (
        <StepNav
          back={nav.back}
          // Next saves before it moves on.
          next={{
            ...nav.next,
            onClick:
              nav.next.onClick &&
              (() => {
                saveNow();
                nav.next.onClick?.();
              }),
          }}
        />
      )}
    </TooltipProvider>
  );
}
