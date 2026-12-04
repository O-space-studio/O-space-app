import { FLOORS, SOFAS, type FloorId, type SofaId } from "@/lib/looks";
import { FieldRequirement } from "@/lib/ui/field";
import {
  IssueGroup,
  OptionTile,
  StepFooter,
  StepHeading,
  type Issues,
} from "./parts";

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
  const s = SOFAS[id];
  return (
    <svg viewBox="0 0 160 70" className="block h-[70px] w-full">
      <rect width="160" height="70" fill={EMPTY} />
      {id === "none" ? (
        <rect
          x="34"
          y="18"
          width="92"
          height="40"
          rx="10"
          fill="none"
          stroke="#A39B8E"
          strokeDasharray="5 4"
        />
      ) : (
        <>
          <rect x="38" y="16" width="84" height="24" rx="8" fill={s.back} />
          <rect x="34" y="34" width="92" height="22" rx="7" fill={s.seat} />
          <rect x="28" y="26" width="14" height="32" rx="6" fill={s.back} />
          <rect x="118" y="26" width="14" height="32" rx="6" fill={s.back} />
          <rect x="50" y="22" width="20" height="14" rx="4" fill={s.cushion} />
          <rect x="90" y="22" width="20" height="14" rx="4" fill={s.cushion} />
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
