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
import { StepFooter, StepHeading, TextButton, type Issues } from "./parts";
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

/** Step 3: the three best looks, to try on the walls in 3D. */
export function LooksStep({
  floor,
  sofa,
  liked,
  ranked,
  startId,
  onContinue,
  onChangeLikes,
  onChangeHome,
  issues,
}: {
  floor: FloorId;
  sofa: SofaId | null;
  liked: string[];
  ranked: Look[];
  /** The look the walls start with in 3D. */
  startId: string;
  /** Called as the user leaves for 3D. */
  onContinue: () => void;
  onChangeLikes: () => void;
  onChangeHome: () => void;
  issues: Issues;
}) {
  const likedLooks = LOOKS.filter((l) => liked.includes(l.id));
  return (
    <>
      <StepHeading
        before="Your starting "
        em="looks"
        sub="Your best matches. Try each on your walls in 3D."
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

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ranked.map((look, i) => (
          <article
            key={look.id}
            className="flex flex-col overflow-hidden rounded-xl border border-border bg-background/60"
          >
            <RoomPreview look={look} floor={floor} sofa={sofa} />
            <div className="flex flex-1 flex-col gap-3 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-heading text-h3">{look.name}</h2>
                <span className="shrink-0 text-caption tracking-[0.08em] text-primary uppercase">
                  {TAGS[i]}
                </span>
              </div>
              <FinishBoard look={look} />
            </div>
          </article>
        ))}
      </div>

      <StepFooter
        back={{ onClick: onChangeLikes }}
        next={{
          label: "Next: 3D visualiser",
          onClick: onContinue,
          href: `/editor?view=3d&look=${startId}`,
        }}
        issue={null}
        issues={issues}
      />
    </>
  );
}
