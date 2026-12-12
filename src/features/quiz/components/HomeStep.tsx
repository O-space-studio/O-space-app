import { useId } from "react";
import { FLOORS, SOFAS, type FloorId, type SofaId } from "@/lib/looks";
import { FieldRequirement } from "@/lib/ui/field";
import {
  IssueGroup,
  OptionTile,
  StepFooter,
  StepHeading,
  type Issues,
} from "./parts";
import { SofaShape } from "./RoomPreview";

const EMPTY = "#F3EFE8";

function FloorSwatch({ id }: { id: FloorId }) {
  const f = FLOORS[id];
  return (
    <svg
      viewBox="0 0 160 70"
      preserveAspectRatio="none"
      className="block h-[70px] w-full"
    >
      <defs>
        <linearGradient id={`floor-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={f.back} />
          <stop offset="1" stopColor={f.front} />
        </linearGradient>
        {/* Sunlight catching the far end, as in the room previews. */}
        <linearGradient id={`sheen-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFBF2" stopOpacity=".35" />
          <stop offset="1" stopColor="#FFFBF2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect
        width="160"
        height="70"
        fill={f.lines ? `url(#floor-${id})` : EMPTY}
      />
      <g stroke={f.back} strokeWidth="1.5">
        {f.lines &&
          [1, 2, 3, 4].map((i) => (
            <line key={i} x1={i * 32} y1="0" x2={i * 32} y2="70" />
          ))}
        {f.lines === "tile" && <line x1="0" y1="35" x2="160" y2="35" />}
      </g>
      {f.lines && <rect width="160" height="70" fill={`url(#sheen-${id})`} />}
      {!f.lines && (
        <text
          x="80"
          y="44"
          textAnchor="middle"
          fontSize="22"
          className="fill-muted-foreground"
        >
          ?
        </text>
      )}
    </svg>
  );
}

function SofaSwatch({ id }: { id: SofaId }) {
  // SVG ids must be unique on the page and plain enough for url(#…).
  const blur = `sofa${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    // Framed on the sofa as RoomPreview draws it.
    <svg
      viewBox="220 221 360 158"
      preserveAspectRatio="xMidYMid slice"
      className="block h-[70px] w-full"
    >
      <rect x="220" y="221" width="360" height="158" fill={EMPTY} />
      {id === "none" ? (
        <rect
          x="258"
          y="266"
          width="284"
          height="72"
          rx="8"
          fill="none"
          stroke="#A39B8E"
          strokeWidth="2.5"
          strokeDasharray="10 8"
        />
      ) : (
        <>
          <filter id={blur}>
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <ellipse
            cx="400"
            cy="342"
            rx="150"
            ry="10"
            opacity=".22"
            filter={`url(#${blur})`}
          />
          <SofaShape sofa={SOFAS[id]} />
        </>
      )}
    </svg>
  );
}

const GRID = "mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6";

/** Step 1: the floor (needed) and sofa (optional) the home already has. */
export function HomeStep({
  floor,
  sofa,
  onFloor,
  onSofa,
  onNext,
  issues,
}: {
  floor: FloorId | null;
  sofa: SofaId | null;
  onFloor: (id: FloorId) => void;
  onSofa: (id: SofaId | null) => void;
  onNext: () => void;
  issues: Issues;
}) {
  const issue = floor
    ? null
    : { id: "quiz-floor", message: "Pick your floor." };
  return (
    <>
      <StepHeading
        before="What's already in your "
        em="home"
        after="?"
        sub="So every room looks like yours."
      />
      <h2 className="mt-8 text-h4">
        Your floor <FieldRequirement required />
      </h2>
      <IssueGroup
        id="quiz-floor"
        issue={issues.shown ? (issue?.message ?? null) : null}
        className={GRID}
      >
        {(Object.keys(FLOORS) as FloorId[]).map((id) => (
          <OptionTile
            key={id}
            pressed={floor === id}
            onClick={() => onFloor(id)}
            label={FLOORS[id].name}
          >
            <FloorSwatch id={id} />
          </OptionTile>
        ))}
      </IssueGroup>
      <h2 className="mt-8 text-h4">
        Your sofa <FieldRequirement required={false} />
      </h2>
      <div className={GRID}>
        {(Object.keys(SOFAS) as SofaId[]).map((id) => (
          <OptionTile
            key={id}
            pressed={sofa === id}
            // Tapping the picked sofa again clears it, since it's optional.
            onClick={() => onSofa(sofa === id ? null : id)}
            label={SOFAS[id].name}
          >
            <SofaSwatch id={id} />
          </OptionTile>
        ))}
      </div>
      <StepFooter
        back={{ href: "/editor?view=analyse" }}
        next={{
          label: "Next: Rooms you like",
          onClick: onNext,
        }}
        issue={issue}
        issues={issues}
      />
    </>
  );
}
