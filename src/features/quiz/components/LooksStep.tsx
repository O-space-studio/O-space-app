import { cn } from "@/lib/utils";
import {
  FLOORS,
  LOOKS,
  ROLES,
  ROLE_LABEL,
  SOFAS,
  finish,
  type FloorId,
  type Look,
  type SofaId,
} from "@/lib/looks";
import { FieldRequirement } from "@/lib/ui/field";
import {
  IssueGroup,
  StepFooter,
  StepHeading,
  TextButton,
  type Issues,
} from "./parts";
import { RoomPreview } from "./RoomPreview";

const TAGS = ["Best match", "Close second", "A different take"];

/** The look's three catalogue finishes, with their photo or colour. */
function FinishBoard({ look }: { look: Look }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {ROLES.map((role) => {
        const f = finish(look[role]);
        return (
          <div key={role} className="min-w-0">
            <div
              className="h-10 rounded-md border border-black/5 bg-cover bg-center"
              style={{
                backgroundColor: f.color,
                backgroundImage: f.swatch ? `url(${f.swatch})` : undefined,
              }}
            />
            <p className="mt-1.5 text-caption text-muted-foreground">
              {ROLE_LABEL[role]}
            </p>
            <p
              className="line-clamp-2 text-sm"
              title={`${f.name} · ${f.series}`}
            >
              {f.name}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** Step 3: the three best looks; pick one to start from. */
export function LooksStep({
  floor,
  sofa,
  liked,
  ranked,
  pick,
  onPick,
  onChoose,
  onChangeLikes,
  onChangeHome,
  issues,
}: {
  floor: FloorId;
  sofa: SofaId | null;
  liked: string[];
  ranked: Look[];
  pick: number | null;
  onPick: (i: number) => void;
  /** Called as the user leaves for 3D with the picked look. */
  onChoose: (lookId: string) => void;
  onChangeLikes: () => void;
  onChangeHome: () => void;
  issues: Issues;
}) {
  const chosen = pick === null ? null : ranked[pick];
  const issue = chosen
    ? null
    : { id: "quiz-looks", message: "Pick a starting look." };
  const likedLooks = LOOKS.filter((l) => liked.includes(l.id));
  return (
    <>
      <StepHeading
        before="Pick a starting "
        em="look"
        sub="Your best matches. Fine-tune every wall in 3D."
      />

      <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
        <span>Because you liked</span>
        {likedLooks.map((l) => (
          <span
            key={l.id}
            title={l.name}
            className="w-14 overflow-hidden rounded-md border border-border"
          >
            <RoomPreview look={l} floor={floor} sofa={sofa} />
          </span>
        ))}
        <TextButton onClick={onChangeLikes}>Change</TextButton>
        <span aria-hidden="true">·</span>
        <span>
          Floor: {FLOORS[floor].name}
          {sofa &&
            sofa !== "none" &&
            ` · Sofa: ${SOFAS[sofa].name.toLowerCase()}`}
        </span>
        <TextButton onClick={onChangeHome}>Change</TextButton>
      </div>

      <h2 className="mt-8 text-h4">
        Starting look <FieldRequirement required />
      </h2>
      <IssueGroup
        id="quiz-looks"
        issue={issues.shown ? (issue?.message ?? null) : null}
        className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {ranked.map((look, i) => (
          <button
            key={look.id}
            type="button"
            aria-pressed={pick === i}
            onClick={() => onPick(i)}
            className={cn(
              "flex flex-col overflow-hidden rounded-xl border bg-background/60 text-left transition-[border-color,box-shadow] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
              pick === i
                ? "border-primary shadow-[0_0_0_1px_var(--color-primary),0_16px_32px_-20px_rgba(72,44,37,0.45)]"
                : "border-border hover:border-primary/40",
            )}
          >
            <RoomPreview look={look} floor={floor} sofa={sofa} />
            <div className="flex flex-1 flex-col gap-3 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-heading text-h3">{look.name}</span>
                <span className="shrink-0 text-caption tracking-[0.08em] text-primary uppercase">
                  {TAGS[i]}
                </span>
              </div>
              <FinishBoard look={look} />
            </div>
          </button>
        ))}
      </IssueGroup>

      <StepFooter
        back={{ onClick: onChangeLikes }}
        next={{
          label: "Next: 3D visualiser",
          onClick: () => chosen && onChoose(chosen.id),
          href: chosen ? `/editor?view=3d&look=${chosen.id}` : undefined,
        }}
        issue={issue}
        issues={issues}
      />
    </>
  );
}
