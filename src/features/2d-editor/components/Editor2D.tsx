"use client";

import { CircleHelp, Download, LoaderCircle } from "lucide-react";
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
import type { Appliance, Furniture } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { Card, CardContent } from "@/lib/ui/card";
import { resetJourney, updateJourney, useJourney } from "@/lib/journey";
import { isAdvanced, useAdvanced } from "@/lib/mode";
import { useFlatCanvas } from "./useFlatCanvas";
import { JourneyNav, NAV_SPACE } from "@/lib/ui/journey-nav";
import { StepNav, type NextAction, type StepIssue } from "@/lib/ui/step-nav";
import {
  coverNavigation,
  useLoadingCover,
  withCover,
} from "@/lib/ui/loading-cover";
import { Separator } from "@/lib/ui/separator";
import type { BackTarget } from "@/lib/ui/back-button";
import { TooltipProvider } from "@/lib/ui/tooltip";
import { AIRCON_C, OUTDOOR_C, type Wind } from "../airflow";
import {
  cooling,
  fieldFromAir,
  FEELS_MIN_C,
  fieldFromComfort,
  hasHeat,
  fieldFromSeen,
  roomComfort,
  type CellField,
  type CoolMode,
} from "../analysis";
import {
  retag,
  tagRooms,
  type RoomChange,
  type RoomDivider,
  type RoomTag,
} from "../roomTypes";
import { cn } from "@/lib/utils";
import { computeFaces, computeSurfaces } from "../faces";
import { fromMetres, wallEnds, type Vec } from "../geometry";
import { OWALL_THICKNESS_MM } from "../panels";
import { type GoalId } from "../goalPresets";
import type { Idea, Style, Variant } from "../suggest";
import { airconRooms, suggestAppliances, wantsFor } from "../suggestAppliance";
import type { Fix, FixAction } from "../fixes";

import { deleteNode, deleteOpening, deleteWall } from "../ops";
import { placeFromMeasurement } from "../partition";
import { airconSpot, fanSpot, type ApplianceSpot } from "../placeAppliance";
import {
  clearPlan,
  loadPlan,
  loadRooms,
  saveRooms,
  type SavedRooms,
  takeArrival,
} from "../persist";
import type { EditorFile } from "../schema";
import {
  crookedWalls,
  docToLayout,
  initialState,
  planIssues,
  reducer,
} from "../state";
import {
  parseProjectFile,
  writeProjectFile,
  type ProjectFile,
} from "../projectFile";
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
import { FURNITURE, floorWalls, hitsWall, pieceCorners } from "../furniture3d";
import { furnish } from "../furnish";
import {
  AREA_SIDE,
  LAYOUTS,
  ROOMS,
  SPACE_OF,
  areaBox,
  layoutPieces,
  slotsFor,
} from "../layoutTemplates";
import { describeFound, detectRooms } from "../rooms";
import { LayoutPicker } from "./LayoutPicker";
import { SetCard } from "./SetCard";
import { setOutline } from "../encloseSet";
import { fromFloor, toFloor } from "../walls3d";
import {
  type DividerJoin,
  EditorCanvas,
  type AnalysisLayer,
  type CanvasHandle,
  type LayoutDraft,
} from "./EditorCanvas";
import { CheckPanel } from "./check/CheckPanel";
import { RoomCoolCard } from "./check/RoomCoolCard";
import { RoomCard } from "./RoomCard";
import { IdeaCard } from "./check/IdeaCard";
import type { Overlay } from "./check/ViewSwitcher";
import { ApplianceCard } from "./ApplianceCard";
import { placingHint } from "./ApplianceBar";
import { MapViewCard } from "./check/MapViewCard";
import { Inspector } from "./Inspector";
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
import { Tour } from "./Tour";
import type { TourId } from "../tours";
import { useUndoKeys } from "./useIsMac";
import { useAirflow } from "./useAirflow";
import { useAnalysis } from "./useAnalysis";
import { ROOM_PICKED } from "../roomItems";
import { usePlanSave } from "./usePlanSave";
import { useReadPlan } from "./useReadPlan";
import { useVisibility } from "./useVisibility";
import { useSuggestions } from "./useSuggestions";
import { Visualiser } from "./Visualiser";

/** The next free divider id: d1, d2, … */
const nextDividerId = (ds: { id: string }[]) =>
  `d${Math.max(0, ...ds.map((d) => Number(d.id.slice(1)) || 0)) + 1}`;

/** The plan in 2D, or in 3D (the visualiser, reached from the progress bar). */
type View = "2d" | "3d";

const INITIAL_SETTINGS: Settings = {
  showDimensions: false,
  thickness: 8,
  showUnderlay: true,
  showWalls: true,
  wallOpacity: 1,
};

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  w: "wall",
  d: "door",
  n: "window",
  m: "measure",
  c: "calibrate",
  o: "wall",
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
  owall: boolean,
) {
  switch (tool) {
    case "wall":
      return step === "thickness"
        ? "Move to the side the wall goes, out to its thickness, then click. Esc stops."
        : step === "length"
          ? "Click where the wall ends, or type its length. Esc stops."
          : owall
            ? "Click open floor or a wall's face to start an ö.Wall. On an ö.Wall, click the + at its end or a spot along it for a joint; hold Alt to swap a panel for it."
            : "Click open floor or a wall's face to start one of your flat's walls.";
    case "door":
      return "Click a dashed slot on your walls, or a non-structural wall.";
    case "window":
      return "Click your flat's wall where it has a window, or an ö.Wall to put in glass panels.";
    case "measure":
      return scaleKnown
        ? "Click two points to measure between them."
        : "Set the size first, then you can measure.";
    default:
      return null;
  }
}

export function Editor2D() {
  useFlatCanvas();
  const [state, dispatch] = useReducer(reducer, initialState);
  // How far the project has got, kept for this browser tab.
  const journey = useJourney();
  // Basic mode hides Check & improve and Walls' search for new spaces.
  const advanced = useAdvanced();
  const [chosenTool, setTool] = useState<Tool>("select");
  // Which wall the wall tool draws: an ö.Wall, or one of the flat's own.
  const [owall, setOwall] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [drawFrom, setDrawFrom] = useState<Anchor | null>(null);
  // The side set for the wall being drawn by a measurement, for its start.
  const [drawSide, setDrawSide] = useState<{
    from: Anchor;
    side: WallSide;
  } | null>(null);
  // Its line, once its length is chosen, for the start it was drawn from.
  const [drawLine, setDrawLine] = useState<{ from: Anchor; end: Vec } | null>(
    null,
  );
  // Or the joint it starts from, for an ö.Wall joining another.
  const [drawJoint, setDrawJoint] = useState<{
    from: Anchor;
    spot: JointSpot;
  } | null>(null);
  const drawStep: "thickness" | "length" | null = !drawFrom
    ? null
    : drawLine?.from === drawFrom &&
        drawSide?.from !== drawFrom &&
        drawJoint?.from !== drawFrom
      ? "thickness"
      : "length";
  const [toast, setToast] = useState<ToastMessage | null>(null);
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
  // The tour asked for again from the nav bar, until it closes.
  const [tourReplay, setTourReplay] = useState<TourId | null>(null);
  const router = useRouter();
  // The Analyse step: the 2D plan with isovists and airflow over it.
  const [analysingOn, setAnalysing] = useState(false);
  // Leaving Advanced mode leaves Check & improve; turning it back on returns.
  const analysing = analysingOn && advanced;
  const [eye, setEye] = useState<Vec | null>(null);
  const [overlay, setOverlay] = useState<Overlay>("seen");
  // Adding an aircon or fan in Check & improve, and the one selected.
  const [placing, setPlacing] = useState<Appliance["type"] | null>(null);
  const [pickedAppliance, setPickedAppliance] = useState<string | null>(null);
  // The Temperature map: how warm it feels (the default), or the air's own temperature.
  const [coolMode, setCoolMode] = useState<CoolMode>("feels");
  const [arrows, setArrows] = useState(true);
  // What the user said about each room, kept as points so it survives edits.
  const [tags, setTags] = useState<RoomTag[]>(() => loadRooms().tags);
  // Lines splitting rooms the plan merged, for the analysis only.
  const [dividers, setDividers] = useState<RoomDivider[]>(
    () => loadRooms().dividers,
  );
  // Ids of the pieces put in together from a layout: they move as one.
  const [sets, setSets] = useState<SavedRooms["sets"]>(() => loadRooms().sets);
  /** The set a piece of furniture was put in with. */
  const setOf = (id: string) => sets.find((set) => set.pieces.includes(id));
  const [splittingOn, setSplitting] = useState(false);
  const [dividerFrom, setDividerFrom] = useState<Vec | null>(null);
  // Boundaries added or removed, so undo can take them back in order with walls.
  // A marked-out area also names its room, so `tags` is what they were before.
  const [dividerLog, setDividerLog] = useState<
    { before: RoomDivider[]; at: number; tags?: RoomTag[] }[]
  >([]);
  // The boundary picked on the plan or pointed at in the panel.
  const [activeDivider, setActiveDivider] = useState<number | null>(null);
  const [pickedRoom, setPickedRoom] = useState<number | null>(null);
  // Layout ideas from Check & improve's fixes: the one being previewed.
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
  const projectInput = useRef<HTMLInputElement>(null);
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
  // real sizes, then its walls: the flat's own and the ö.Walls.
  const sized = !!doc.scale && doc.ceilingHeightM !== null;
  const reached = phase === "empty" ? 0 : !sized || state.checkSizes ? 1 : 2;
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
  // News of finishes refitted by the last wall change: it goes with the next
  // edit, so its undo can only take back that change.
  const [seenRefit, setSeenRefit] = useState(0);
  const refit =
    state.refit?.doc === doc && state.refit.id !== seenRefit
      ? state.refit
      : null;
  const shownToast = useMemo<ToastMessage | null>(() => {
    if (state.error) return { id: 0, text: state.error };
    if (!refit) return toast;
    const what = [
      refit.adjusted && "Wall finish adjusted to fit.",
      refit.removed && "Wall finish removed, as its wall face changed.",
    ].filter(Boolean);
    return {
      // Negative, so it never matches a message's id.
      id: -refit.id,
      text: `${what.join(" ")} Price updated.`,
      undo: true,
      undoLabel: "Undo wall change",
    };
  }, [state.error, refit, toast]);
  const refitId = state.refit?.id ?? 0;
  const dismiss = useCallback(() => {
    setToast(null);
    setSeenRefit(refitId);
    dispatch({ type: "dismiss-error" });
  }, [refitId]);

  const no3d =
    phase !== "edit"
      ? "Confirm the plan first"
      : !doc.scale || doc.ceilingHeightM === null
        ? "Set the scale and ceiling height first"
        : null;
  // Undo can take the scale or height away again; then 2D is all there is.
  const in3d = view === "3d" && !no3d;
  const inAnalyse = analysing && view === "2d" && !no3d;
  // Walls works with the rooms too (naming them, marking boundaries, finding
  // spots for spaces), without the heavier airflow and sightlines. Rooms are
  // only found once every wall runs straight.
  const crooked = useMemo(() => crookedWalls(doc).length > 0, [doc]);
  const designing = partAt === 2 && view === "2d" && !analysing && !crooked;
  // Check & improve has no Layers chip, so the walls show as normal there;
  // the editor's own choice comes back on return. The floor plan keeps its.
  const canvasSettings = useMemo(
    () =>
      inAnalyse
        ? { ...drawSettings, showWalls: true, wallOpacity: 1 }
        : drawSettings,
    [inAnalyse, drawSettings],
  );
  const roomsOn = inAnalyse || designing;
  // A boundary is drawn only while the rooms are on the plan.
  const splitting = splittingOn && roomsOn;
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
  // Layout ideas come only from Advanced mode's tools.
  const suggestions = useSuggestions(roomsOn && advanced);
  const ideas = suggestions.state;
  // Ideas are for the plan they were worked out on; any wall change retires them.
  const staleIdeas = ideas.status !== "idle" && ideas.req.doc !== airDoc;
  // Lenses: each analysis is worked out only while something shows it, and
  // dropped when nothing does. Walls shows the rooms. Check & improve's
  // panel checks routes, sightlines, views and fresh air, so those run there,
  // plus the one heat map picked.
  const dayOn = inAnalyse && overlay === "footfall";
  // Only "Line of sight" looks from the eye; the other lenses pan.
  const eyeOn = inAnalyse && overlay === "seen";
  const air = airflow?.current ?? null;
  // `analysed` is the plan the analysis was worked out on (it lags a drag);
  // grid cells and room anchors pair with it, not with the live plan.
  const {
    doc: analysed,
    grid,
    viewer,
    eyeView,
    roomMap,
    infos,
    day,
    goals,
    fixes,
  } = useAnalysis(airDoc, roomsOn, eye, dividers, tags, visibility, air, {
    eye: eyeOn,
    day: dayOn,
    walks: inAnalyse,
  });
  // The Temperature map needs an aircon's temperatures, or a fan's breeze to
  // feel cooler in.
  const hasCool = cooling(air);
  const coolRange = useMemo(
    (): [number, number] =>
      coolMode === "feels" ? [FEELS_MIN_C, OUTDOOR_C] : [AIRCON_C, OUTDOOR_C],
    [coolMode],
  );
  // Each room's air, for its card on the Temperature lens.
  const comfortByRoom = useMemo(
    () =>
      inAnalyse && hasCool && air && roomMap ? roomComfort(air, roomMap) : null,
    [inAnalyse, hasCool, air, roomMap],
  );
  // Wall faces an aircon can hang on, for placing or dragging one.
  const airconSurfaces = useMemo(
    () => (inAnalyse ? computeSurfaces(airDoc, computeFaces(airDoc)) : null),
    [inAnalyse, airDoc],
  );
  // Suggested aircons and fans, only when asked: fans for the room whose
  // to-fix button was clicked, aircons while one is being added.
  const [ignored, setIgnored] = useState<string[]>([]);
  const [fanRoom, setFanRoom] = useState<number | null>(null);
  // Fans need a settled airflow, so they don't jump about while it moves.
  const settledAir = airflow && !airflow.settling ? airflow.current : null;
  // "Too warm" with no aircon there: those items offer one.
  const airconFixes = useMemo(() => {
    if (!grid || !roomMap) return new Set<string>();
    const cooled = airconRooms(airDoc, grid, roomMap);
    return new Set(
      fixes
        .filter(
          (f) =>
            f.id.startsWith("cool-") && !cooled.has(Number(f.id.split("-")[1])),
        )
        .map((f) => f.id),
    );
  }, [grid, roomMap, airDoc, fixes]);
  const suggested = useMemo(() => {
    if (!inAnalyse || !grid || !roomMap || !airconSurfaces) return [];
    return suggestAppliances(
      airDoc,
      grid,
      airconSurfaces,
      roomMap,
      wantsFor(infos, placing, fanRoom),
      settledAir,
    );
  }, [
    inAnalyse,
    grid,
    roomMap,
    airconSurfaces,
    airDoc,
    infos,
    placing,
    fanRoom,
    settledAir,
  ]);
  const shownSuggestions = suggested.filter((s) => !ignored.includes(s.id));
  // Said on the map while an asked-for fan has nothing to show.
  const fanHint =
    fanRoom === null || placing
      ? ""
      : !settledAir
        ? "Working out the airflow…"
        : !suggested.length
          ? "No good spot to suggest there. Add a fan yourself instead."
          : "Tap a faded fan to add it";
  // Walls moving can renumber the rooms; a stale pick is dropped.
  const selectedRoom =
    pickedRoom !== null && pickedRoom < infos.length ? pickedRoom : null;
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
  // The pieces put in as sets, faint (the picked set stronger), then the
  // pieces proving the idea's space works, in drawing units. Other furniture
  // is the 3D view's.
  const homeFurniture = doc.furniture;
  const [pickedPiece, setPickedPiece] = useState<string | null>(null);
  const pickedSet = pickedPiece ? setOf(pickedPiece) : undefined;
  const pieceDrag = useRef(false);
  const furniture = useMemo(
    () => [
      // Each set: the dashed floor it needs, then its pieces on top. The
      // outline carries its first piece's id, so a press in it drags the set.
      ...sets.flatMap((set) => {
        const pieces = (homeFurniture ?? []).filter((f) =>
          set.pieces.includes(f.id),
        );
        const picked = set === pickedSet;
        const outline = pieces.length ? setOutline(airDoc, pieces) : null;
        const group = LAYOUTS.find((l) => l.id === set.layout)?.group;
        return [
          ...(outline
            ? [
                {
                  id: pieces[0].id,
                  at: { x: pieces[0].x, y: pieces[0].y },
                  label: SPACE_OF[group ?? "work"].name,
                  ...outline,
                  tone: picked
                    ? ("outline-picked" as const)
                    : ("outline" as const),
                },
              ]
            : []),
          ...pieces.flatMap((f) => {
            const corners = pieceCorners(airDoc, f);
            return corners
              ? [
                  {
                    id: f.id,
                    at: { x: f.x, y: f.y },
                    label: FURNITURE[f.type].name,
                    corners,
                    tone: picked ? ("picked" as const) : ("placed" as const),
                  },
                ]
              : [];
          }),
        ];
      }),
      ...(currentIdea?.furniture ?? []).flatMap((p) => {
        const corners = p.corners.map((c) =>
          fromFloor(airDoc, { x: c.x, y: c.z }),
        );
        return corners.every(Boolean)
          ? [{ label: p.piece.label, corners: corners as Vec[] }]
          : [];
      }),
    ],
    [homeFurniture, sets, pickedSet, currentIdea, airDoc],
  );
  /** Remember pieces put in together, so they move as one. */
  const addSet = (layout: string, pieces: Furniture[]) => {
    const ids = pieces.map((p) => p.id);
    // An id freed by undo can come back: it now belongs to this set only.
    setSets((all) => [
      ...all.map((set) => ({
        ...set,
        pieces: set.pieces.filter((id) => !ids.includes(id)),
      })),
      { layout, pieces: ids },
    ]);
  };

  // A ready-made layout following the cursor ("area" for a marked-out
  // space): its middle (null until the cursor comes over the plan) and a
  // quarter-turn.
  const [draft, setDraft] = useState<{
    id: string;
    at: Vec | null;
    turn: number;
  } | null>(null);
  /** The draft's pieces with its middle at `at`, or the area's one box. */
  const draftAt = (at: Vec, turn: number) => {
    const template = LAYOUTS.find((l) => l.id === draft?.id);
    if (template) return layoutPieces(doc, template, at, turn) ?? [];
    return draft?.id === "area" ? [areaBox(at, turn)] : [];
  };
  const draftBoxes = draft?.at ? draftAt(draft.at, draft.turn) : [];
  const turnDraft = () =>
    setDraft((d) => d && { ...d, turn: (d.turn + 90) % 360 });
  const placeDraft = (at: Vec) => {
    if (!draft) return;
    const boxes = draftAt(at, draft.turn);
    const walls = floorWalls(doc);
    if (!boxes.length || boxes.some((p) => hitsWall(doc, p, walls))) {
      notify("There's no room for it there.");
      return;
    }
    setDraft(null);
    const corners = draft.id === "area" && pieceCorners(doc, boxes[0]);
    if (!corners) {
      const pieces = boxes as Furniture[];
      dispatch({ type: "add-furnitures", add: pieces });
      addSet(draft.id, pieces);
      return;
    }
    // Boundaries round the box make it a room; its tag names it. Undo takes
    // both back, so the name doesn't land on the room around it.
    let next = dividers;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      next = [...next, { id: nextDividerId(next), a, b }];
    });
    setDividerLog((log) => [
      ...log,
      { before: dividers, at: state.past.length, tags },
    ]);
    setDividers(next);
    setTags((t) => [{ ...at, type: "other", name: "New space" }, ...t]);
    // Its edges are boundaries: the tool's on to change them or draw more.
    if (!splitting) toggleBoundary();
  };
  // R turns the layout being placed, Esc puts it away.
  useEffect(() => {
    if (!draft) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "r" || e.key === "R") turnDraft();
      if (e.key === "Escape") setDraft(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft]);
  const draftWalls = draftBoxes.length ? floorWalls(doc) : undefined;
  // A layout shows the floor it needs while it's placed, as it will after.
  const draftTemplate = LAYOUTS.find((l) => l.id === draft?.id);
  const draftOutline =
    draftTemplate && draftBoxes.length
      ? setOutline(doc, draftBoxes as Furniture[])
      : null;
  const layoutDraft: LayoutDraft | null =
    draft && designing
      ? {
          pieces: [
            ...(draftOutline && draftTemplate
              ? [
                  {
                    label: SPACE_OF[draftTemplate.group].name,
                    ...draftOutline,
                    tone: "outline" as const,
                  },
                ]
              : []),
            ...draftBoxes.flatMap((p) => {
              const corners = pieceCorners(doc, p);
              return corners
                ? [
                    {
                      label:
                        draft.id === "area"
                          ? `New space · ${AREA_SIDE} × ${AREA_SIDE} m`
                          : FURNITURE[p.type].name,
                      corners,
                      tone: hitsWall(doc, p, draftWalls)
                        ? ("blocked" as const)
                        : ("draft" as const),
                    },
                  ]
                : [];
            }),
          ],
          onMove: (at) => setDraft((d) => d && { ...d, at }),
          onPlace: placeDraft,
        }
      : null;

  /**
   * Work out ideas for a goal, in the room at `target` (or the whole plan),
   * with the room boundaries given (by default, the current ones).
   */
  const startIdeas = (
    goalId: GoalId,
    target: Vec | null,
    withDividers = dividers,
    knockDown = false,
  ) => {
    setIdeaIndex(0);
    setIdeaStyle(null);
    suggestions.run({
      doc: airDoc,
      wind,
      goalId,
      target,
      hack: knockDown,
      tags,
      dividers: withDividers,
      thickness: partitionThickness,
      baseAir: airflow && !airflow.settling ? airflow.current : null,
    });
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
    setFanRoom(null);
    // A fan shows on the Airflow map straight away.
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
    // Ideas and room boundaries are worked on in Walls.
    if (action.kind === "ideas" || action.kind === "boundary") {
      setAnalysing(false);
    }
    if (action.kind === "ideas") {
      startIdeas(action.goalId, action.target, dividers, !!action.knockDown);
    } else if (action.kind === "boundary") {
      setDrawThen(action.then ?? null);
      setSplitting(true);
      setDividerFrom(null);
    } else if (action.kind === "open-window") {
      dispatch({ type: "set-opening-open", id: action.openingId, open: 1 });
    } else {
      // Show where a fan could go in the item's room (its id ends with it).
      setPickedAppliance(null);
      setPlacing(null);
      setIgnored([]);
      setFanRoom(Number(fix.id.split("-").at(-1)));
      setOverlay("airflow");
    }
  };

  // On Walls, the flat's own walls can be changed: a confirmed plan opens
  // again there (coming back from another step, or loaded), and is confirmed
  // again on the way out.
  useEffect(() => {
    if (partAt === 2 && phase === "edit" && view === "2d" && !analysing) {
      dispatch({ type: "reopen" });
    }
  }, [partAt, phase, view, analysing]);

  const analysis = useMemo((): AnalysisLayer | undefined => {
    if (!roomsOn) return undefined;
    // The lenses and the eye are Check & improve's; Walls has the rooms.
    const field = !inAnalyse
      ? null
      : overlay === "footfall"
        ? grid && day && fieldFromSeen(grid, day.footfall)
        : overlay === "airflow"
          ? air && fieldFromAir(air, "speed")
          : overlay === "coolness"
            ? air && hasHeat(air, coolMode === "air" ? "temp" : "feels")
              ? fieldFromComfort(air, coolMode)
              : null
            : null;
    return {
      field: field ?? null,
      // Air speed on the same fixed scale as the 3D view, square-rooted so a
      // gentle draught still shows next to the jet through the front door.
      range:
        overlay === "coolness"
          ? coolRange
          : overlay === "airflow"
            ? [0, 1.5]
            : undefined,
      scale: overlay === "airflow" ? "sqrt" : "linear",
      arrows: overlay === "airflow" && arrows ? air : null,
      eye: eyeOn ? viewer : null,
      isovist: eyeOn ? eyeView : null,
      // Without the eye, a press on open floor pans, as with Move.
      onEye: eyeOn ? setEye : undefined,
      // On Walls, clicking a room's floor opens it to name.
      onFloor:
        designing && !splitting && grid && roomMap
          ? (at: Vec) => {
              const f = toFloor(analysed, at);
              const k = f ? grid.at(f.x, f.y) : -1;
              setPickedRoom(
                k >= 0 && roomMap.id[k] >= 0 ? roomMap.id[k] : null,
              );
            }
          : undefined,
      rooms: infos.flatMap((info) => {
        const at = fromFloor(analysed, { x: info.anchor.x, y: info.anchor.z });
        const mine = goals?.filter((g) => g.room === info.room) ?? [];
        return at
          ? [
              {
                name: info.name,
                at,
                // On Walls, a room whose type we only guessed asks to be checked.
                status:
                  designing && !info.tagged
                    ? ("check" as const)
                    : !mine.length
                      ? null
                      : mine.some((g) => g.met === false)
                        ? ("fix" as const)
                        : ("ok" as const),
                selected: selectedRoom === info.room,
              },
            ]
          : [];
      }),
      onRoom: (index) => {
        setPickedAppliance(null);
        setPickedRoom(index);
      },
      onRoomClose: () => setPickedRoom(null),
      dividers,
      divider: splitting ? { from: dividerFrom } : null,
      onDividerPoint: () => {},
      pickRoom: null,
      rejected,
      ideaRoom,
      furniture,
      onHover: null,
      preview,
      appliances: null,
      placing: null,
      suggestions: null,
      roomCard: null,
    };
  }, [
    roomsOn,
    inAnalyse,
    eyeOn,
    coolMode,
    coolRange,
    designing,
    roomMap,
    overlay,
    day,
    arrows,
    grid,
    air,
    viewer,
    eyeView,
    infos,
    analysed,
    goals,
    selectedRoom,
    dividers,
    splitting,
    dividerFrom,
    preview,
    rejected,
    ideaRoom,
    furniture,
  ]);
  /** Change a room's name, what it's for, how visible it should be, or what it needs. */
  const changeRoom = (room: number, change: RoomChange) => {
    const info = infos[room];
    const at =
      info && fromFloor(analysed, { x: info.anchor.x, y: info.anchor.z });
    if (!grid || !roomMap || !at) return;
    setTags((t) => retag(grid, analysed, roomMap, t, room, at, change, info));
  };
  /**
   * Turn a whole room into a study, guest room and so on: its type and name,
   * then the use's pieces laid out in it, as the 3D Ideas tab lays them out.
   */
  const makeRoom = (room: number, made: (typeof ROOMS)[number]) => {
    const info = infos[room];
    const layout = LAYOUTS.find((l) => l.id === made.layout);
    if (!info || !layout) return;
    changeRoom(room, { type: made.type, name: made.name });
    const found = detectRooms(doc, dividers);
    const k = found ? found.grid.at(info.anchor.x, info.anchor.z) : -1;
    const i = found && k >= 0 ? found.label[k] : -1;
    if (!found || i < 0) return;
    const { of, analysis } = describeFound(doc, found, tags, dividers);
    const types = slotsFor(layout).map((s) => s.type);
    const { added } = furnish(
      doc,
      found,
      of,
      analysis,
      types.map((type) => ({ room: i, type, color: FURNITURE[type].color })),
    );
    if (added.length) {
      dispatch({ type: "add-furnitures", add: added });
      addSet(made.layout, added);
    }
    if (added.length < types.length) {
      notify(`Not all of the ${made.name.toLowerCase()} fits in ${info.name}.`);
    }
  };
  /** `changeRoom` from the room's card: a new type keeps the user's own name. */
  const nameRoom = (room: number, change: RoomChange) => {
    const name =
      change.type && grid && roomMap
        ? tags[tagRooms(grid, analysed, roomMap, tags).indexOf(room)]?.name
        : undefined;
    changeRoom(room, name ? { ...change, name } : change);
  };

  /** Opens the next room whose type we only guessed, or none when all are checked. */
  const checkNext = (skip?: number) =>
    setPickedRoom(
      infos.find((i) => !i.tagged && i.room !== skip)?.room ?? null,
    );

  /** Change the boundaries, remembering the old ones for undo. */
  const changeDividers = (next: RoomDivider[]) => {
    setDividerLog((log) => [
      ...log,
      { before: dividers, at: state.past.length },
    ]);
    setDividers(next);
  };

  const removeDivider = (index: number) => {
    changeDividers(dividers.filter((_, n) => n !== index));
    setActiveDivider(null);
  };

  /** Start or stop drawing room boundaries. */
  const toggleBoundary = () => {
    // Boundaries take the clicks, so nothing else is half drawn meanwhile.
    if (!splitting) {
      setTool("select");
      setDrawFrom(null);
      setRuler(null);
    }
    setSplitting(!splitting);
    setDrawThen(null);
    setDividerFrom(null);
    setActiveDivider(null);
    setSelection(null);
  };
  // Picking a room, or finishing a boundary a fix asked for, starts a search
  // with the latest plan and settings, so they're attached each render
  // rather than kept in the memo.
  const pickedInfo = selectedRoom !== null ? infos[selectedRoom] : undefined;
  // Tell the running bill which room's card is open, so it opens there too.
  const billRoom = inAnalyse || designing ? (pickedInfo?.name ?? null) : null;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(ROOM_PICKED, { detail: billRoom }));
  }, [billRoom]);
  const canvasAnalysis: AnalysisLayer | undefined = analysis && {
    ...analysis,
    // A set is picked and dragged as one: one undo step a drag, and back
    // where it was if any of it ends up in a wall. Single pieces move in 3D.
    pieces: {
      onPick: setPickedPiece,
      onMove: (id, at) => {
        const grabbed = doc.furniture?.find((p) => p.id === id);
        const set = setOf(id)?.pieces;
        if (!grabbed || !set) return;
        if (!pieceDrag.current) {
          dispatch({ type: "checkpoint" });
          pieceDrag.current = true;
        }
        for (const p of doc.furniture ?? []) {
          if (!set.includes(p.id)) continue;
          dispatch({
            type: "set-furniture",
            id: p.id,
            change: { x: p.x + at.x - grabbed.x, y: p.y + at.y - grabbed.y },
            live: true,
            free: true,
          });
        }
      },
      onDrop: (id) => {
        pieceDrag.current = false;
        const set = setOf(id)?.pieces ?? [];
        const walls = floorWalls(doc);
        if (
          doc.furniture?.some(
            (p) => set.includes(p.id) && hitsWall(doc, p, walls),
          )
        ) {
          dispatch({ type: "undo" });
          notify("There's no room for it there.");
        }
      },
    },
    // A room's label opens its numbers on Check & improve, and its name and
    // type on Walls.
    roomCard: !pickedInfo ? null : inAnalyse ? (
      <RoomCoolCard
        name={pickedInfo.name}
        comfort={comfortByRoom?.[pickedInfo.room] ?? null}
        aircon={!!air?.temp}
        mode={coolMode}
        onClose={() => setPickedRoom(null)}
      />
    ) : designing && !splitting ? (
      <RoomCard
        key={pickedInfo.room}
        info={pickedInfo}
        onChange={(change) => nameRoom(pickedInfo.room, change)}
        onNext={() => checkNext(pickedInfo.room)}
        onClose={() => setPickedRoom(null)}
        onMake={
          advanced && designing
            ? (made) => makeRoom(pickedInfo.room, made)
            : undefined
        }
      />
    ) : null,
    suggestions: inAnalyse
      ? {
          list: shownSuggestions,
          onAccept: (s) => addAppliance(s.spot),
          onIgnore: (id) => setIgnored((list) => [...list, id]),
        }
      : null,
    appliances: inAnalyse
      ? {
          selected: pickedAppliance,
          // One card at a time.
          onSelect: (id) => {
            setPickedAppliance(id);
            if (id) {
              setPlacing(null);
              setPickedRoom(null);
            }
          },
          card: appliances?.some((a) => a.id === pickedAppliance) ? (
            <ApplianceCard
              doc={doc}
              picked={{ kind: "appliance", id: pickedAppliance! }}
              dispatch={dispatch}
              onRemoved={() => setPickedAppliance(null)}
            />
          ) : null,
          // An aircon slides along the walls, never off them; a fan goes
          // anywhere on open floor indoors.
          spotFor: (id, at) => {
            const a = appliances?.find((x) => x.id === id);
            if (!a || !grid) return null;
            return a.type === "aircon"
              ? airconSurfaces && airconSpot(airDoc, airconSurfaces, grid, at)
              : fanSpot(airDoc, grid, a.type, at);
          },
          // Only where it is: a standing fan keeps the way it's turned.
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
    onDividerPoint: (
      at: Vec,
      across?: Vec,
      join?: DividerJoin,
      closes = false,
      gap?: { dividers: { a: Vec; b: Vec }[]; from: Vec },
    ) => {
      const from = gap?.from ?? dividerFrom ?? (across ? at : null);
      const to = dividerFrom ? at : across;
      if (!from || !to) {
        setDividerFrom(at);
        return;
      }
      // Clicking the last point again ends the chain.
      if (from.x === to.x && from.y === to.y) {
        setDividerFrom(null);
        return;
      }
      // Lines chain: the next one starts where this one ended, until one
      // ends on a wall or a boundary, or ran across in one click.
      setDividerFrom(dividerFrom && !closes && !drawThen ? to : null);
      // The boundary this one meets moves its end onto it.
      const joined = dividers.map((d, i) =>
        gap
          ? { ...d, a: gap.dividers[i].a, b: gap.dividers[i].b }
          : join && i === join.index
            ? { ...d, [join.end]: join.to }
            : d,
      );
      const next = [...joined, { id: nextDividerId(dividers), a: from, b: to }];
      changeDividers(next);
      // A fix asked for this boundary: stop drawing and look for its ideas.
      if (drawThen) {
        startIdeas(drawThen.goalId, drawThen.target, next);
        setDrawThen(null);
        setSplitting(false);
      }
    },
    activeDivider,
    onDividerSelect: setActiveDivider,
    onDividerDelete: removeDivider,
    onDividersChange: (moved) =>
      changeDividers(
        dividers.map((d, i) => ({ ...d, a: moved[i].a, b: moved[i].b })),
      ),
  };

  /**
   * Undo, also taking back the room name and boundaries of an idea when it's
   * the idea's walls being undone.
   */
  const undo = () => {
    const last = dividerLog[dividerLog.length - 1];
    if (last && last.at === state.past.length) {
      setDividers(last.before);
      if (last.tags) setTags(last.tags);
      setDividerLog((log) => log.slice(0, -1));
      setActiveDivider(null);
      setToast(null);
      return;
    }
    // Boundary changes beyond where the walls go back to no longer apply.
    setDividerLog((log) => log.filter((e) => e.at < state.past.length));
    if (lastApply && lastApply.after.walls === doc.walls) {
      setTags(lastApply.tags);
      setDividers(lastApply.dividers);
      setLastApply(null);
    }
    dispatch({ type: "undo" });
    setToast(null);
  };
  const labels = ["Plan", "Set the scale", "Walls"];
  const editorParts = {
    labels,
    at: partAt,
    // Every part opened before can be gone to again, back or forward, from
    // the bar: what the plan allows, or further if it got there before
    // going back.
    // A journey kept from when Walls was two parts can say 3.
    reached: Math.max(reached, Math.min(journey.editorReached, 2)),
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
      // Back: Size & height opens to measure again.
      setRevisit(part === 1 ? { part: 1, loadId: state.loadId } : null);
    },
  };

  /**
   * Forward to a part reached before, doing on the way what Next would:
   * setting the sizes, then (past Walls, leaving the editor) confirming the
   * plan. If something on the way still needs fixing, it stops there and
   * shows what, as Next does.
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
    if (part > 2 && phase === "review") {
      if (planIssues(state).some((i) => i.part === "check")) return showAt(2);
      // Confirming can still refuse; then stay, with its message showing.
      // From Size & height the state is a step behind, so it isn't tried.
      const refused =
        partAt === 2 && reducer(state, { type: "confirm" }).phase !== "edit";
      dispatch({ type: "confirm" });
      setSelection(null);
      if (refused) return false;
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
    if (phase !== "empty" && !goForward(3)) return;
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
    setOwall(true);
    setDrawFrom(from);
    const dx = placement.farEdge.x - from.x;
    const dy = placement.farEdge.y - from.y;
    const axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    const off = axis === "x" ? dx : dy;
    setDrawSide({
      from,
      side: { axis, sign: off < 0 ? -1 : 1, thickness: partitionThickness },
    });
    notify(null);
  };

  const selectTool = useCallback(
    (next: Tool, ownWall?: boolean) => {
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
      if (ownWall !== undefined) setOwall(ownWall);
      setSplitting(false);
      setDividerFrom(null);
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
    setSets([]);
    setDividerLog([]);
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
    setSettings((s) => ({ ...s, showUnderlay: true, showWalls: true }));
  };

  // Pick up the plan saved before visiting another step (the style quiz),
  // and open what that step asked for: 3D, with its look on the walls.
  // The tab's storage and URL can only be read after hydration. A layout
  // effect, so the restored plan (or 3D) is what first paints, not an empty
  // editor; `arrived` keeps the editor hidden until then.
  const [arrived, setArrived] = useState(false);
  useLoadingCover(!arrived);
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
      // The hook still says Basic on this first render, so read it directly.
      if (isAdvanced()) setAnalysing(true);
      else notify("Turn on Advanced in the top bar for Check & improve.");
      return;
    }
    if (arrival.look) dispatch({ type: "apply-look", lookId: arrival.look });
    setView("3d");
  }, [notify]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Saved from the moment there's a plan: ö.Walls are drawn before it's
  // first confirmed, and must survive a reload.
  const saving = phase !== "empty";
  const { saveNow, saveFailed, savingNow, savedDoc } = usePlanSave(
    doc,
    saving,
    state.past.length,
  );
  useEffect(() => saveRooms({ tags, dividers, sets }), [tags, dividers, sets]);

  // Open the quiz in the nav bar once the plan is ready for it: sized, with
  // straight walls, so leaving confirms it. Not tied to the phase, which is
  // `review` all the while Walls is open. Skipped until the saved plan has
  // had its chance to load, so it doesn't flicker shut.
  const planReady = sized && !crooked;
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

  /** Go to another page, behind the loading cover. */
  const goTo = (href: string) => {
    coverNavigation();
    router.push(href);
  };

  // The way on to the quiz, from the nav bar or the Inspector: straight there
  // with a partition, or asking first without one.
  const confirmQuiz = hasPartitions ? undefined : () => setAskQuiz(true);

  const showView = (next: View) => {
    setView(next);
    setAnalysing(false);
    setSelection(null);
    setRuler(null);
    setDrawFrom(null);
  };
  // Switching views re-renders the whole stage, so it runs behind the cover.
  const switchView = (next: View) => withCover(() => showView(next));

  const startAnalyse = () =>
    withCover(() => {
      setView("2d");
      setSelection(null);
      setRuler(null);
      setDrawFrom(null);
      setTool("select");
      setFanRoom(null);
      setAnalysing(true);
    });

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

  /** Download the whole project, for someone else to open. */
  const exportProject = () => {
    let layout;
    try {
      layout = docToLayout(doc);
    } catch {
      notify("Your plan can't be exported yet. Check its walls first.");
      return;
    }
    const text = writeProjectFile(layout, { tags, dividers, sets }, journey);
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "ospace-project.json";
    link.click();
    URL.revokeObjectURL(url);
  };
  const exportButton = saving && (
    <Button variant="outline" size="sm" onClick={exportProject}>
      <Download aria-hidden="true" />
      Export
    </Button>
  );

  /**
   * Open a project file someone exported, just as they had it. Read before
   * anything is replaced, so a bad file loses nothing.
   */
  const readProject = async (file: File) => {
    // Far bigger than any real project; reading one whole would freeze the tab.
    if (file.size > 25 * 1024 * 1024) {
      notify("That file is too big to be a project file.");
      return;
    }
    let project: ProjectFile;
    try {
      project = parseProjectFile(await file.text());
    } catch (e) {
      notify(e instanceof Error ? e.message : "That file can't be opened.");
      return;
    }
    replacePlan(() => {
      open({ kind: "layout", layout: project.plan });
      setTags(project.rooms.tags);
      setDividers(project.rooms.dividers);
      setSets(project.rooms.sets);
      // Last, as opening a plan starts the journey over.
      updateJourney(() => project.journey);
    });
  };

  const newBlank = () => {
    startOver();
    setChoosing(false);
    setTags([]);
    setDividers([]);
    setSets([]);
    setDividerLog([]);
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

  const { reading, readPlan, cancelRead } = useReadPlan(
    (draft) => open({ kind: "draft", draft }),
    notify,
  );

  const deleteSelected = () => {
    if (activeDivider !== null && dividers[activeDivider]) {
      removeDivider(activeDivider);
      return;
    }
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
    dispatch({ type: "delete", kind: selection.kind, id: selection.id });
    setSelection(null);
    notify(null);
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
        setActiveDivider(null);
        // A half-drawn boundary goes first; Esc again stops drawing.
        if (dividerFrom) {
          setDividerFrom(null);
          return;
        }
        setDrawThen(null);
        setPlacing(null);
        setFanRoom(null);
        setPickedAppliance(null);
        setPickedPiece(null);
        setPickedRoom(null);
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
      } else if ((key === "delete" || key === "backspace") && pickedSet) {
        dispatch({ type: "delete-furnitures", ids: pickedSet.pieces });
        setPickedPiece(null);
      } else if (key === "delete" || key === "backspace") {
        deleteSelected();
      } else if (tool === "wall" && drawFrom && /^[0-9.]$/.test(key)) {
        // Typing a number while drawing goes straight into the length box.
        lengthInput.current?.focus();
      } else if (key === "x" && placement) {
        setFlipped((f) => !f);
      } else if (key === "f") {
        canvas.current?.fit();
      } else if (key === "b" && designing) {
        toggleBoundary();
      } else if (TOOL_KEYS[key] && !inAnalyse) {
        selectTool(
          TOOL_KEYS[key],
          key === "o" ? true : key === "w" ? false : undefined,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Before the saved plan is read: a loading screen, not an empty editor.
  if (!arrived) return null;

  /** Shows a part's tour again, from the nav bar. */
  const tourButton = (id: TourId) => (
    <Button variant="ghost" size="sm" onClick={() => setTourReplay(id)}>
      <CircleHelp aria-hidden="true" />
      Tour
    </Button>
  );

  if (in3d) {
    return (
      <>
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
          extra={
            <>
              {tourButton("3d")}
              {exportButton}
            </>
          }
        />
        <Tour
          key="3d"
          id="3d"
          replay={tourReplay === "3d"}
          onClose={() => setTourReplay(null)}
        />
      </>
    );
  }

  // The top of the inspector: the tool being used, or else the selection.
  const context =
    // The scale is measured in the Size & height card itself.
    tool === "calibrate" ? null : tool === "wall" && drawFrom && doc.scale ? (
      <LengthBox
        inputRef={lengthInput}
        step={drawStep ?? "length"}
        thicknessSet={owall}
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
      // Without the rooms, Walls starts from a wall; with them, the overview.
      editorParts.at === 2 && !designing && <NothingSelected />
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
            : withIssues({ label: "Next: Set the scale" }),
        }
      : inAnalyse
        ? {
            back: { onClick: () => setAnalysing(false) },
            next: {
              label: "Next: Quiz",
              onClick: confirmQuiz ?? (() => goTo("/quiz")),
            },
          }
        : editorParts.at === 1
          ? {
              back: backPart,
              next: withIssues({
                label: "Next: Walls",
                onClick: () => {
                  applyScale();
                  if (state.checkSizes) dispatch({ type: "sizes-checked" });
                  setMeasuringOn(false);
                  setRevisit(null);
                },
              }),
            }
          : {
              back: backPart,
              // Confirms the plan on the way.
              next: withIssues(
                advanced
                  ? {
                      label: "Next: Check & improve",
                      onClick: leaveFor(startAnalyse),
                    }
                  : {
                      label: "Next: Quiz",
                      onClick: leaveFor(confirmQuiz ?? (() => goTo("/quiz"))),
                    },
              ),
            };

  // The Plan part: picking or changing the plan, with nothing else around.
  const onPlan = phase === "empty" || overPlan;
  // The open part's tour; none while a plan is read or a dialog asks.
  const tourId: TourId | null =
    reading || pending || askQuiz
      ? null
      : onPlan
        ? "plan"
        : inAnalyse
          ? "analyse"
          : editorParts.at === 1
            ? "scale"
            : editorParts.at === 2
              ? "walls"
              : null;
  const navExtra = (
    <>
      {tourId && tourButton(tourId)}
      {exportButton}
    </>
  );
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
    ) : editorParts.at === 2 ? (
      <>
        <ReviewCard
          doc={doc}
          warnings={state.warnings}
          selection={selection}
          onSelect={(s) => {
            // Going to a flagged wall shows the walls, so it isn't picked unseen.
            if (s) setSettings((st) => ({ ...st, showWalls: true }));
            setSelection(s);
          }}
          issue={issueFor("review-card")}
          template={!!state.template}
          blank={!!state.blank}
        />
        {!designing ? (
          <p className="text-sm text-muted-foreground">
            Straighten the walls in red to name rooms and find spaces.
          </p>
        ) : (
          !selection && (
            <>
              <NewWallsPanel
                dividers={dividers.length}
                drawing={splitting}
                unchecked={infos.filter((i) => !i.tagged).length}
                onCheckNext={() => checkNext()}
              />
              {advanced && (
                <>
                  <Separator />
                  {pickedSet && (
                    <SetCard
                      name={
                        LAYOUTS.find((l) => l.id === pickedSet.layout)?.name ??
                        "Furniture"
                      }
                      onBoundary={() => {
                        if (!splitting) toggleBoundary();
                      }}
                      onWalls={() => selectTool("wall", true)}
                      onRemove={() => {
                        dispatch({
                          type: "delete-furnitures",
                          ids: pickedSet.pieces,
                        });
                        setPickedPiece(null);
                      }}
                      onClose={() => setPickedPiece(null)}
                    />
                  )}
                  <LayoutPicker
                    picked={draft?.id ?? null}
                    onPick={(id) =>
                      setDraft((d) => ({
                        id,
                        at: d?.at ?? null,
                        turn: d?.turn ?? 0,
                      }))
                    }
                    onTurn={turnDraft}
                  />
                </>
              )}
            </>
          )
        )}
      </>
    ) : null;

  // The line above the toolbar: boundary drawing's, else the tool in hand's.
  const hint = !splitting
    ? toolHint(tool, drawStep, !!doc.scale, owall)
    : drawThen
      ? `Draw a line between ${drawThen.room} and the living room. Esc stops.`
      : "Start at a wall, then click where the divider ends. It runs straight. Esc stops.";

  return (
    <TooltipProvider>
      {/* The header and the Back and Next bar float over the page. */}
      <div
        className={cn(
          "relative flex h-dvh flex-col",
          onPlan ? "bg-background" : "[background:var(--canvas-bg-2d)]",
        )}
      >
        {inAnalyse ? (
          <JourneyNav
            overlay
            current="analyse"
            onSave={saveNow}
            extra={navExtra}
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
            overlay
            current="editor"
            parts={editorParts}
            extra={navExtra}
            onSave={phase === "empty" ? undefined : saveNow}
            saved={
              phase === "empty"
                ? null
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
              quiz: leaveFor(confirmQuiz ?? (() => goTo("/quiz"))),
              "3d": () => withCover(leaveFor(() => showView("3d"))),
              buy: leaveFor(() => goTo("/buy")),
            }}
          />
        )}

        {/* The plan runs full width under the floating side panel; its box
            holds the controls laid over it. */}
        <div
          className={cn(
            "relative flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-4 pb-20 md:flex-row",
            NAV_SPACE,
          )}
        >
          <main className="@container relative min-h-80 min-w-0 flex-1">
            <EditorCanvas
              key={state.loadId}
              ref={canvas}
              state={state}
              dispatch={dispatch}
              tool={tool}
              settings={canvasSettings}
              selection={selection}
              onSelect={setSelection}
              ruler={ruler}
              // On Size & height, clicks mark a wall only while measuring.
              onRuler={canMeasure && !measuring ? () => {} : updateRuler}
              drawFrom={drawFrom}
              onDrawFrom={setDrawFrom}
              drawSide={drawSide}
              drawLine={drawLine}
              onDrawLine={setDrawLine}
              drawJoint={drawJoint}
              onDrawJoint={setDrawJoint}
              partition={placement}
              partitions={owall}
              onNotice={notify}
              onDragEnd={saveNow}
              onDragging={holdAnalysis}
              analysis={canvasAnalysis}
              layout={layoutDraft}
              toolbar={
                // Check & improve adds aircons and fans from its panel.
                !inAnalyse &&
                phase !== "empty" &&
                // Size & height has no tools: its panel measures a wall.
                editorParts.at !== 1 && (
                  <ToolPalette
                    tool={tool}
                    scaleKnown={!!doc.scale}
                    onlyScale={measuring}
                    owall={owall}
                    onTool={selectTool}
                    boundary={splitting}
                    onBoundary={designing ? toggleBoundary : undefined}
                    canUndo={state.past.length > 0 || dividerLog.length > 0}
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
                  <div className="pointer-events-none flex flex-col items-end gap-2 self-end *:pointer-events-auto">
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
                      showWalls={settings.showWalls}
                      onShowWalls={(showWalls) => {
                        // Nothing hidden stays picked.
                        if (!showWalls) setSelection(null);
                        setSettings((s) => ({ ...s, showWalls }));
                      }}
                      wallOpacity={settings.wallOpacity}
                      onWallOpacity={(wallOpacity) =>
                        setSettings((s) => ({ ...s, wallOpacity }))
                      }
                    />
                    <Legend />
                  </div>
                )}
              </div>
            )}

            {(phase === "empty" || overPlan) && (
              // Frosted glass over the whole screen, so the plan running
              // under the bars blurs away too; the header and bars stay above.
              <div
                aria-hidden="true"
                className="fixed inset-0 z-10 bg-background/80 backdrop-blur-xl"
              />
            )}
            {(phase === "empty" || overPlan) && (
              <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
                <StartPage
                  reading={reading}
                  onBrowse={uploadPlan}
                  onFile={(file) => replacePlan(() => void readPlan(file))}
                  onPick={pickTemplate}
                  onBlank={() => replacePlan(newBlank)}
                  onOpenProject={() => projectInput.current?.click()}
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
                    <Button variant="ghost" size="sm" onClick={cancelRead}>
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
              hint && (
                <div className="pointer-events-none absolute inset-x-3 bottom-36 flex justify-center @3xl:bottom-24">
                  <p className="max-w-md rounded-full border bg-card px-3.5 py-1.5 text-center text-xs text-muted-foreground shadow-xs">
                    {hint}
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
              <MapViewCard
                doc={doc}
                dispatch={dispatch}
                overlay={overlay}
                onOverlay={setOverlay}
                coolMode={coolMode}
                onCoolMode={setCoolMode}
                wind={wind}
                onWind={setWind}
                arrows={arrows}
                onArrows={setArrows}
                airflow={airflow}
                roomTemps={
                  air?.temp && comfortByRoom
                    ? infos
                        .flatMap((info) => {
                          const c = comfortByRoom[info.room];
                          return c
                            ? [
                                {
                                  name: info.name,
                                  tempC: c.airC,
                                  aircon: c.aircon,
                                },
                              ]
                            : [];
                        })
                        .sort((a, b) => Number(b.aircon) - Number(a.aircon))
                    : null
                }
                isovist={eyeView}
                homeM2={roomMap?.areaM2.reduce((a, b) => a + b, 0) ?? 0}
                hint={
                  splitting
                    ? "Click the start, then the end (Esc cancels)"
                    : rejected.length
                      ? "Hover a dashed line to see why it won’t work"
                      : placingHint(placing) || fanHint
                }
              />
            )}
          </main>

          {inAnalyse ? (
            <SidePanel label="Check & improve">
              <CheckPanel
                placing={placing}
                onPlacing={(type) => {
                  setPlacing(type);
                  if (type) setPickedAppliance(null);
                }}
                fixes={fixes}
                airconFixes={airconFixes}
                onAircon={() => {
                  setPickedAppliance(null);
                  setPlacing("aircon");
                }}
                onFix={runFix}
                goals={goals}
                busy={ideas.status === "running"}
              />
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
        <input
          ref={projectInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void readProject(file);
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
            goTo("/quiz");
          }}
        />
        {tourId && (
          <Tour
            // A fresh tour for each part.
            key={tourId}
            id={tourId}
            replay={tourReplay === tourId}
            onClose={() => setTourReplay(null)}
          />
        )}
        {/* Once the plan has rooms: where a room's type is set. It waits
            for the walls tour, and steps aside while that's replayed. */}
        {tourId === "walls" && designing && infos.length > 0 && !tourReplay && (
          <Tour id="rooms" replay={false} onClose={() => {}} />
        )}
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
