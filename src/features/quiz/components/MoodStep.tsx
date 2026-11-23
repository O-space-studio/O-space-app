import { Heart } from "lucide-react";
import { BackButton } from "@/lib/ui/back-button";
import { cn } from "@/lib/utils";
import { FLOORS, LOOKS, type FloorId, type SofaId } from "@/lib/looks";
import { NextButton, OptionTile, StepFooter, StepHeading } from "./parts";
import { RoomPreview } from "./RoomPreview";

export const MAX_LIKES = 3;

/** Step 2: tap up to three rooms; a fourth replaces the oldest pick. */
export function MoodStep({
  floor,
  sofa,
  liked,
  onToggle,
  onBack,
  onNext,
}: {
  floor: FloorId;
  sofa: SofaId | null;
  liked: string[];
  onToggle: (id: string) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <StepHeading
        before="Tap the rooms you "
        em="love"
        sub={`Pick up to ${MAX_LIKES}. We'll match your style.`}
      />
      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LOOKS.map((look) => {
          const on = liked.includes(look.id);
          return (
            <OptionTile
              key={look.id}
              pressed={on}
              onClick={() => onToggle(look.id)}
            >
              <RoomPreview look={look} floor={floor} sofa={sofa} />
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-3 right-3 flex size-9 items-center justify-center rounded-full bg-background/85 backdrop-blur-[6px] transition-colors",
                  on ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Heart className={cn("size-4", on && "fill-current")} />
              </span>
            </OptionTile>
          );
        })}
      </div>
      <StepFooter
        back={<BackButton onClick={onBack} />}
        hint={`${liked.length} of ${MAX_LIKES} · on your ${FLOORS[floor].name.toLowerCase()} floor`}
        next={
          <NextButton onClick={onNext} disabled={liked.length === 0}>
            See my looks
          </NextButton>
        }
      />
    </>
  );
}
