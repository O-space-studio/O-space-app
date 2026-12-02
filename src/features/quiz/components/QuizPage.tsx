"use client";

import { useMemo, useState } from "react";
import { updateJourney, useJourney, type Journey } from "@/lib/journey";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { useStepIssues } from "@/lib/ui/step-nav";
import { rank } from "../rank";
import { HomeStep } from "./HomeStep";
import { LooksStep } from "./LooksStep";
import { MAX_LIKES, MoodStep } from "./MoodStep";

/** The quiz's screens, shown as the parts of its step in the nav bar. */
const SCREENS = ["Your home", "Rooms you like", "Starting look"];

/** Sunlight from the upper right and soft warm edges, as on the landing page. */
const DAY_LIGHT = [
  "radial-gradient(ellipse 45% 40% at 88% 6%, rgba(255,251,242,0.85), rgba(255,251,242,0) 70%)",
  "radial-gradient(ellipse 60% 40% at 30% 100%, rgba(210,188,164,0.32), rgba(247,245,240,0) 72%)",
  "radial-gradient(ellipse 130% 100% at 50% 38%, rgba(72,44,37,0) 58%, rgba(72,44,37,0.08) 100%)",
].join(", ");

/** Change the quiz answers, which are kept with the rest of the journey. */
const setQuiz = (change: Partial<Journey["quiz"]>) =>
  updateJourney((j) => ({ ...j, quiz: { ...j.quiz, ...change } }));

export function QuizPage() {
  // The answers live in the journey, so leaving the quiz and coming back keeps them.
  const { quiz, look } = useJourney();
  const { floor, sofa, liked } = quiz;
  // A later screen only shows once the answers it needs are there.
  const screen = !floor
    ? 0
    : quiz.screen === 2 && liked.length === 0
      ? 1
      : quiz.screen;
  const ranked = useMemo(
    () => rank({ floor, sofa, liked }),
    [floor, sofa, liked],
  );
  // The card picked on this visit, or else the look chosen before.
  const [picked, setPicked] = useState<string | null>(null);
  const pickIndex = ranked.findIndex((l) => l.id === (picked ?? look));

  // Each screen's issues show once Next is pressed on it.
  const issues = useStepIssues(screen);

  const go = (next: number) => {
    setQuiz({ screen: next, reached: Math.max(quiz.reached, next) });
    window.scrollTo({ top: 0 });
  };

  const toggle = (id: string) =>
    setQuiz({
      liked: liked.includes(id)
        ? liked.filter((x) => x !== id)
        : [...liked, id].slice(-MAX_LIKES),
    });

  return (
    <div className="relative isolate flex min-h-svh flex-col bg-background text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 dark:opacity-0"
        style={{ backgroundImage: DAY_LIGHT }}
      />
      <JourneyNav
        current="quiz"
        parts={{
          labels: SCREENS,
          at: screen,
          // Screens already reached can be gone back to, and forward again.
          reached: floor ? quiz.reached : 0,
          onSelect: go,
        }}
      />
      <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-8">
        <section
          // Re-keyed on each screen, so its text rises in fresh.
          key={screen}
          className="rounded-2xl border border-white/80 bg-card/65 p-[clamp(1.25rem,3vw,2.5rem)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_32px_64px_-32px_rgba(72,44,37,0.42)] backdrop-blur-[20px] backdrop-saturate-[1.2] dark:border-primary/20 dark:bg-card/55 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_32px_64px_-32px_rgba(0,0,0,0.6)]"
        >
          {screen === 0 && (
            <HomeStep
              floor={floor}
              sofa={sofa}
              onFloor={(id) => setQuiz({ floor: id })}
              onSofa={(id) => setQuiz({ sofa: id })}
              onNext={() => go(1)}
              issues={issues}
            />
          )}
          {screen === 1 && floor && (
            <MoodStep
              floor={floor}
              sofa={sofa}
              liked={liked}
              onToggle={toggle}
              onBack={() => go(0)}
              onNext={() => go(2)}
              issues={issues}
            />
          )}
          {screen === 2 && floor && (
            <LooksStep
              floor={floor}
              sofa={sofa}
              liked={liked}
              ranked={ranked}
              pick={pickIndex < 0 ? null : pickIndex}
              onPick={(i) => setPicked(ranked[i].id)}
              onChoose={(id) => updateJourney((j) => ({ ...j, look: id }))}
              onChangeLikes={() => go(1)}
              onChangeHome={() => go(0)}
              issues={issues}
            />
          )}
        </section>
        <p className="mt-4 text-center text-caption text-muted-foreground">
          Room pictures are simple previews. You&apos;ll see your own flat in 3D
          next.
        </p>
      </main>
    </div>
  );
}
