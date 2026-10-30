"use client";

import { ArrowRight, ChevronLeft, Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { CHAPTERS, LAYERS } from "../story";
import { Logo } from "./Logo";

// three.js is large, so the scene loads after the headline is on screen.
const RoomScene = dynamic(() => import("./RoomScene"), { ssr: false });

/** How long the eye-level opening shot holds before the camera rises. */
const INTRO_MS = 5500;
/** How long each life stage, and each wall layer, stays on screen. */
const CHAPTER_MS = 6000;
const LAYER_MS = 2600;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Fine paper grain over the page, tinted with the brand brown. */
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.28  0 0 0 0 0.17  0 0 0 0 0.14  0 0 0 0.07 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>",
)}")`;

/** Sunlight from the upper right, a warm pool under the flat, soft edges. */
const DAY_LIGHT = [
  GRAIN,
  "radial-gradient(ellipse 45% 40% at 88% 6%, rgba(255,251,242,0.85), rgba(255,251,242,0) 70%)",
  "radial-gradient(ellipse 55% 38% at 54% 80%, rgba(210,188,164,0.42), rgba(247,245,240,0) 72%)",
  "radial-gradient(ellipse 130% 100% at 50% 38%, rgba(72,44,37,0) 58%, rgba(72,44,37,0.1) 100%)",
].join(", ");

const NIGHT_LIGHT = [
  GRAIN,
  "radial-gradient(ellipse 55% 45% at 55% 70%, rgba(210,188,164,0.12), rgba(28,29,29,0) 70%)",
  "radial-gradient(ellipse 130% 100% at 50% 40%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.35) 100%)",
].join(", ");

export function LandingPage() {
  const [step, setStep] = useState(1);
  const [inside, setInside] = useState(false);
  const [layer, setLayer] = useState(0);
  const [sceneReady, setSceneReady] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
  // Plays by default, unless the visitor prefers reduced motion.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const playing = playChoice ?? !reducedMotion;
  // The page opens at eye level, then rises to the overview. Reduced motion
  // starts at the overview.
  const [risen, setRisen] = useState(false);
  const overview = risen || reducedMotion;

  useEffect(() => {
    // Count from when the scene is on screen, not from page load.
    if (overview || !playing || !sceneReady) return;
    const timer = setTimeout(() => setRisen(true), INTRO_MS);
    return () => clearTimeout(timer);
  }, [overview, playing, sceneReady]);

  // Move on to the next stage (or layer). Restarts whenever either changes,
  // so a picked stage gets its full time on screen.
  useEffect(() => {
    if (!playing || !overview) return;
    if (inside && layer >= LAYERS.length - 1) return;
    const timer = setTimeout(
      () => {
        if (inside) setLayer(layer + 1);
        else setStep((step + 1) % CHAPTERS.length);
      },
      inside ? LAYER_MS : CHAPTER_MS,
    );
    return () => clearTimeout(timer);
  }, [playing, overview, inside, step, layer]);

  const items = inside ? LAYERS : CHAPTERS;
  const current = inside ? layer : step;
  const caption = items[current];
  const sceneLabel = inside
    ? `One Owall wall lifted out of the flat, showing its layers: ${caption.title}.`
    : overview
      ? `A 3D flat with Owall walls, arranged for: ${caption.title}.`
      : "Looking into a living room finished with O.space wall panels: light oak slats and warm acoustic felt.";

  return (
    <main
      className={cn(
        "relative isolate h-svh overflow-hidden bg-background text-foreground transition-colors duration-[1400ms]",
        inside && "dark",
      )}
    >
      {/* Backdrop: daylight, or the dimmed room while looking inside a wall */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-100 transition-opacity duration-[1400ms] dark:opacity-0"
        style={{ backgroundImage: DAY_LIGHT }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-[1400ms] dark:opacity-100"
        style={{ backgroundImage: NIGHT_LIGHT }}
      />
      {/* Faint drafting columns, as on a sheet of plan paper, fading out
          around the model so they only frame it. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 [--column:rgba(72,44,37,0.07)] dark:[--column:rgba(210,188,164,0.06)]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--column) 1px, transparent 1px)",
          backgroundSize: "calc(100% / 12) 100%",
          backgroundPosition: "calc(100% / 24) 0",
          maskImage:
            "radial-gradient(ellipse 42% 46% at 50% 62%, transparent 55%, black 100%)",
        }}
      />

      <div
        role="img"
        aria-label={sceneLabel}
        className={cn(
          "absolute inset-0 transition-opacity duration-[1800ms] ease-out",
          sceneReady ? "opacity-100" : "opacity-0",
        )}
      >
        <RoomScene
          step={step}
          view={inside ? "inside" : overview ? "overview" : "intro"}
          layer={layer}
          drift={playing && !reducedMotion}
          instant={reducedMotion}
          onReady={() => setSceneReady(true)}
        />
      </div>

      {/* A soft veil of the page colour behind the text, as on a photo hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[58%] bg-linear-to-b from-background/90 via-background/55 to-transparent transition-colors duration-[1400ms]"
      />

      {/* Sizes follow the screen height too, so the page always fits without scrolling. */}
      <header className="relative z-10 flex flex-col items-center px-6 pt-[clamp(1rem,3.6vh,2.25rem)] text-center">
        <Link
          href="/"
          aria-label="O.space home"
          className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <Logo className="h-[clamp(26px,3.4vh,34px)] w-auto" />
        </Link>
        <h1 className="mt-[clamp(0.75rem,4vh,2.5rem)] max-w-[14ch] font-heading text-[clamp(2.5rem,min(9vw,8.4vh),5rem)] leading-[1.05] tracking-[-0.019em] text-balance md:max-w-none">
          {inside ? "Inside " : "Spaces that "}
          <em className="tracking-[-0.0125em]">
            {inside ? "every" : "evolve"}
          </em>
          {inside ? " wall" : " with you"}
        </h1>
        <p className="mt-[clamp(0.5rem,1.6vh,1rem)] max-w-[34ch] font-heading text-[clamp(1.0625rem,2.2vh,1.375rem)] leading-[1.36] text-balance text-muted-foreground transition-colors duration-[1400ms] md:max-w-none">
          {inside
            ? "Four layers, engineered to come apart and move with you."
            : "Solidity of a real room without the commitment of a drywall"}
        </p>
        <Link
          href="/editor"
          className="group mt-[clamp(1rem,3.2vh,2rem)] inline-flex items-center gap-2.5 rounded-full bg-primary px-[30px] py-[13px] text-[1.0625rem]/[1.625rem] font-medium text-primary-foreground shadow-[0_10px_24px_-12px_rgba(72,44,37,0.5)] transition-[background-color,color,filter] duration-300 hover:brightness-[0.88] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          Start planning your home
          <ArrowRight
            aria-hidden="true"
            className="size-[18px] transition-transform duration-[350ms] group-hover:translate-x-1"
          />
        </Link>
      </header>

      {/* The story card appears once the camera has risen to the overview. */}
      <aside
        inert={!overview}
        className={cn(
          "absolute inset-x-4 bottom-[clamp(1rem,3vh,1.5rem)] z-20 rounded-2xl border border-white/75 bg-card/60 p-[clamp(1rem,2.6vh,1.5rem)] shadow-[0_24px_48px_-28px_rgba(72,44,37,0.35)] backdrop-blur-[18px] backdrop-saturate-[1.15] transition-[opacity,translate,background-color,border-color] duration-1000 ease-out md:right-auto md:bottom-[clamp(2rem,7vh,4.5rem)] md:left-[max(48px,calc(50%-560px))] md:w-[300px] dark:border-primary/20 dark:bg-card/55",
          overview ? "opacity-100" : "translate-y-4 opacity-0",
        )}
      >
        <div aria-live="polite">
          <p className="text-caption tracking-[0.08em] text-muted-foreground tabular-nums">
            {inside
              ? `Layer ${layer + 1} / ${LAYERS.length}`
              : `0${step + 1} / 0${CHAPTERS.length}`}
          </p>
          <p className="mt-2 font-heading text-[1.75rem]/[2.125rem] tracking-[-0.25px]">
            {caption.title}
          </p>
          <p className="mt-2 text-[0.9375rem]/[1.375rem] text-muted-foreground">
            {caption.desc}
          </p>
        </div>
        <div
          role="group"
          aria-label={inside ? "Wall layers" : "Life stages"}
          className="mt-3 -ml-2 flex"
        >
          {items.map((item, i) => (
            <button
              key={item.title}
              type="button"
              aria-label={item.title}
              aria-current={i === current ? "step" : undefined}
              onClick={() => (inside ? setLayer(i) : setStep(i))}
              className="flex h-8 w-10 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-0.5 w-7 rounded-full transition-colors duration-500",
                  i === current ? "bg-primary" : "bg-border dark:bg-primary/25",
                )}
              />
            </button>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="mt-3 mb-2 h-px bg-border dark:bg-primary/35"
        />
        <button
          type="button"
          onClick={() => {
            setInside(!inside);
            setLayer(0);
          }}
          className="flex min-h-11 items-center gap-2.5 rounded-sm transition-opacity duration-300 hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <span
            aria-hidden="true"
            className="flex size-[30px] items-center justify-center rounded-full border border-border dark:border-primary/35"
          >
            {inside ? (
              <ChevronLeft className="size-3.5" strokeWidth={2.2} />
            ) : (
              <Play className="size-2.5 fill-current" />
            )}
          </span>
          {inside ? "Back to your home" : "See inside a wall"}
        </button>
      </aside>

      <button
        type="button"
        aria-label={playing ? "Pause animation" : "Play animation"}
        onClick={() => setPlayChoice(!playing)}
        className="absolute top-4 right-4 z-20 flex size-10 items-center justify-center rounded-full border border-border bg-background/50 backdrop-blur-[8px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:top-auto md:right-auto md:bottom-8 md:left-8 dark:border-primary/35"
      >
        {playing ? (
          <Pause aria-hidden="true" className="size-3" strokeWidth={2.4} />
        ) : (
          <Play aria-hidden="true" className="size-3 fill-current" />
        )}
      </button>
    </main>
  );
}
