"use client";

import { ChevronLeft, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import {
  CHAPTER_MS,
  CHAPTERS,
  INSIDE_LOOP_START_MS,
  LAYERS,
  layerAt,
  layerSlice,
  videoUrl,
  zoomOutUrl,
} from "../story";
import { Logo } from "@/lib/ui/logo";
import { StartPlanningLink } from "./StartPlanningLink";

/** How the story card's text rises in when it changes (none for reduced motion). */
const ENTER =
  "animate-in fade-in slide-in-from-bottom-1 duration-700 ease-out [animation-fill-mode:backwards] motion-reduce:animate-none";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const PORTRAIT = "(orientation: portrait)";
const subscribeTo = (media: string) => (onChange: () => void) => {
  const query = window.matchMedia(media);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const subscribeToMotion = subscribeTo(REDUCED_MOTION);
const subscribeToShape = subscribeTo(PORTRAIT);
const subscribeToNothing = () => () => {};

/** Where stage (or layer) `i` starts in its clip, and how long it lasts, in ms. */
const sliceOf = (inside: boolean, i: number) =>
  inside ? layerSlice(i) : { start: i * CHAPTER_MS, ms: CHAPTER_MS };

/**
 * Where to seek for a stage (or layer): its start, so its transition plays,
 * or when paused its settled last frame.
 */
const seekTo = (slice: { start: number; ms: number }, playing: boolean) =>
  playing ? slice.start / 1000 : (slice.start + slice.ms) / 1000 - 0.1;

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
  const [step, setStep] = useState(0);
  const [inside, setInside] = useState(false);
  /** Playing the zoom-out from the wall back to the home. */
  const [leaving, setLeaving] = useState(false);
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
  const portrait = useSyncExternalStore(
    subscribeToShape,
    () => window.matchMedia(PORTRAIT).matches,
    () => false,
  );
  const shape = portrait ? "tall" : "wide";
  // The server can't know the theme, so the first render uses light like the
  // server did, then switches after hydration. Otherwise dark mode hydrates
  // with the light clip's src and React never patches it.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const resolvedTheme = useTheme().resolvedTheme;
  const theme = hydrated && resolvedTheme === "dark" ? "dark" : "light";

  // The flat is pre-recorded: one looping clip of
  // the life stages, one of a wall's layers. The captions follow the video.
  const overview = useRef<HTMLVideoElement>(null);
  const layers = useRef<HTMLVideoElement>(null);
  const zoomOut = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const active = (inside ? layers : overview).current;
    (inside ? overview : layers).current?.pause();
    // Not before hydration: theme and shape are still the server's guess, and
    // playing that clip would download it for nothing.
    if (!active || !hydrated) return;
    if (playing) active.play().catch(() => setPlayChoice(false));
    else active.pause();
  }, [inside, playing, theme, shape, hydrated]);

  /** The overview clip has its first frame: show the scene. */
  const overviewLoaded = (video: HTMLVideoElement) => {
    // Paused (or reduced motion): show the stage itself, not its transition.
    if (!playing) video.currentTime = seekTo(sliceOf(false, step), false);
    setSceneReady(true);
  };
  // The server-rendered <video> starts loading before React hydrates. Firefox
  // can finish first, so onLoadedData never reaches React and the scene stays
  // hidden. Catch up here when the clip is already loaded.
  const overviewLoadedRef = useRef(overviewLoaded);
  useEffect(() => {
    overviewLoadedRef.current = overviewLoaded;
  });
  useEffect(() => {
    const video = overview.current;
    if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      overviewLoadedRef.current(video);
    }
  }, [theme, shape]);

  const pick = (i: number) => {
    const video = (inside ? layers : overview).current;
    if (video) video.currentTime = seekTo(sliceOf(inside, i), playing);
    if (inside) setLayer(i);
    else setStep(i);
  };

  const items = inside ? LAYERS : CHAPTERS;
  const current = inside ? layer : step;
  const caption = items[current];
  const sceneLabel = inside
    ? `One Owall wall lifted out of the flat, showing its layers: ${caption.title}.`
    : `A 3D flat with Owall walls, arranged for: ${caption.title}.`;

  return (
    <main
      className={cn(
        "relative isolate h-svh overflow-hidden bg-background text-foreground transition-colors duration-[1400ms]",
        // Still the dimmed room while zooming back out.
        (inside || leaving) && "dark",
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
          "absolute inset-0 -z-20 transition-opacity duration-[1800ms] ease-out",
          sceneReady ? "opacity-100" : "opacity-0",
        )}
      >
        <video
          ref={overview}
          key={`overview-${theme}-${shape}`}
          src={videoUrl("overview", theme, shape, "mp4")}
          poster={videoUrl("overview", theme, shape, "webp")}
          muted
          loop
          playsInline
          preload={hydrated ? "auto" : "none"}
          onLoadedData={(e) => overviewLoaded(e.currentTarget)}
          onError={() => setSceneReady(true)}
          onTimeUpdate={(e) =>
            setStep(
              Math.min(
                CHAPTERS.length - 1,
                Math.floor((e.currentTarget.currentTime * 1000) / CHAPTER_MS),
              ),
            )
          }
          className="absolute inset-0 size-full object-cover"
        />
        <video
          ref={layers}
          key={`inside-${shape}`}
          src={videoUrl("inside", theme, shape, "mp4")}
          poster={videoUrl("inside", theme, shape, "webp")}
          muted
          playsInline
          preload="none"
          onTimeUpdate={(e) =>
            setLayer(layerAt(e.currentTarget.currentTime * 1000))
          }
          // After the fly-in and a first pass, the layers loop from Brackets.
          onEnded={(e) => {
            e.currentTarget.currentTime = INSIDE_LOOP_START_MS / 1000;
            e.currentTarget.play().catch(() => setPlayChoice(false));
          }}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-[1400ms]",
            inside ? "opacity-100" : "opacity-0",
          )}
        />
        {/* Over both: the camera pulls back out of the wall, then this fades
            into the home clip, already playing underneath. */}
        <video
          ref={zoomOut}
          key={`out-${shape}`}
          src={zoomOutUrl(shape)}
          muted
          playsInline
          preload={inside ? "auto" : "none"}
          onEnded={() => setLeaving(false)}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity",
            leaving
              ? "opacity-100 duration-300"
              : "opacity-0 duration-[1400ms]",
          )}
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
          {/* The one word in brand brown (sand in the dark) */}
          <em className="tracking-[-0.0125em] text-primary transition-colors duration-[1400ms]">
            {inside ? "every" : "evolve"}
          </em>
          {inside ? " wall" : " with you"}
        </h1>
        <p className="mt-[clamp(0.5rem,1.6vh,1rem)] max-w-[34ch] font-heading text-[clamp(1.0625rem,2.2vh,1.375rem)] leading-[1.36] text-balance text-muted-foreground transition-colors duration-[1400ms] md:max-w-none">
          {inside
            ? "Four layers, engineered to come apart and move with you."
            : "Solidity of a real room without the commitment of a drywall"}
        </p>
        <StartPlanningLink className="group mt-[clamp(1rem,3.2vh,2rem)] inline-flex items-center gap-2.5 rounded-full bg-primary px-[30px] py-[13px] text-[1.0625rem]/[1.625rem] font-medium text-primary-foreground shadow-[0_10px_24px_-12px_rgba(72,44,37,0.5)] transition-[background-color,color,filter] duration-300 hover:brightness-[0.88] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring" />
      </header>

      {/* The story card fades in with the scene. */}
      <aside
        inert={!sceneReady}
        className={cn(
          // Warm frosted glass: a hairline highlight along the top edge, a long soft shadow.
          "absolute inset-x-4 bottom-[clamp(1rem,3vh,1.5rem)] z-20 rounded-2xl border border-white/80 bg-card/65 p-[clamp(1rem,2.6vh,1.5rem)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_32px_64px_-32px_rgba(72,44,37,0.42)] backdrop-blur-[20px] backdrop-saturate-[1.2] transition-[opacity,translate,background-color,border-color] duration-1000 ease-out md:right-auto md:bottom-[clamp(2rem,7vh,4.5rem)] md:left-[max(48px,calc(50%-560px))] md:w-[300px] dark:border-primary/20 dark:bg-card/55 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_32px_64px_-32px_rgba(0,0,0,0.6)]",
          sceneReady ? "opacity-100" : "translate-y-4 opacity-0",
        )}
      >
        {/* Re-keyed on every change, so the text rises in fresh each time */}
        <div aria-live="polite" key={`${inside}-${current}`}>
          <p
            className={cn(
              "text-caption tracking-[0.08em] text-muted-foreground tabular-nums",
              ENTER,
            )}
          >
            {inside && "Layer "}
            <span className="text-primary">
              {inside ? layer + 1 : `0${step + 1}`}
            </span>
            {inside ? ` / ${LAYERS.length}` : ` / 0${CHAPTERS.length}`}
          </p>
          <p
            className={cn(
              "mt-2 font-heading text-[2rem]/[2.375rem] tracking-[-0.3px]",
              ENTER,
              "[animation-delay:90ms]",
            )}
          >
            {caption.title}
          </p>
          <p
            className={cn(
              "mt-2 text-[0.9375rem]/[1.4rem] text-muted-foreground",
              ENTER,
              "[animation-delay:180ms]",
            )}
          >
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
              onClick={() => pick(i)}
              className="flex h-8 w-10 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
            >
              {/* A progress line: done stages full, the current one filling
                  over its time on screen, the rest pale. */}
              <span
                aria-hidden="true"
                className="relative h-0.5 w-7 overflow-hidden rounded-full bg-border dark:bg-primary/25"
              >
                {i <= current && (
                  <span
                    key={`${inside}-${current}-${playing}`}
                    className="absolute inset-0 origin-left rounded-full bg-primary"
                    style={
                      i === current && playing
                        ? {
                            animation: `story-fill ${sliceOf(inside, i).ms}ms linear forwards`,
                          }
                        : undefined
                    }
                  />
                )}
              </span>
            </button>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="mt-3 mb-2 h-px bg-border/60 dark:bg-primary/20"
        />
        <button
          type="button"
          onClick={() => {
            const out = zoomOut.current;
            if (!inside) {
              out?.pause();
              setLeaving(false);
              if (layers.current) layers.current.currentTime = 0;
            } else if (playing && out) {
              // Zoom back out, mirroring the way in; paused, it just fades.
              out.currentTime = 0;
              setLeaving(true);
              out.play().catch(() => setLeaving(false));
            }
            setInside(!inside);
            setLayer(0);
          }}
          className="group flex min-h-11 items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <span
            aria-hidden="true"
            className="flex size-[30px] items-center justify-center rounded-full border border-border transition-colors duration-300 group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground dark:border-primary/35"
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
