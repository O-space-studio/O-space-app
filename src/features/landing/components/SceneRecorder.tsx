"use client";

import type { RootState } from "@react-three/fiber";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  CHAPTER_MS,
  CHAPTERS,
  INSIDE_CLIP_MS,
  finishAt,
  layerAt,
} from "../story";
import type { Schedule, View } from "./RoomScene";

// The scene reads window while setting up, so it only renders in the browser.
const RoomScene = dynamic(() => import("./RoomScene"), { ssr: false });

/**
 * Dev-only: renders the landing page's 3D flat frame by frame and saves PNGs,
 * which docs/landing-video.md turns into the videos the landing page plays.
 */

const FPS = 30;
/**
 * --background (globals.css) behind each clip: the page's light one for the
 * home, its .dark one for the dimmed room around an opened wall.
 */
const BACKGROUND: Record<Clip, string> = {
  overview: "#f7f5f0",
  inside: "#242525",
};

interface Shot {
  step: number;
  view: View;
  layer: number;
  /** The opened wall's finish (see RoomSceneProps). */
  finish: number;
  /** Time into the inside clip (see RoomSceneProps); none for the overview. */
  ms?: number;
}

/** What each clip shows at `t` seconds; `before` is where it warms up and settles. */
const SCRIPTS: Record<
  Clip,
  { before: Shot; seconds: number; at: (t: number) => Shot }
> = {
  // Starts settled on the last stage, so the clip loops without a jump.
  overview: {
    before: {
      step: CHAPTERS.length - 1,
      view: "overview",
      layer: 0,
      finish: -1,
    },
    seconds: (CHAPTERS.length * CHAPTER_MS) / 1000,
    at: (t) => ({
      step: Math.floor((t * 1000) / CHAPTER_MS),
      view: "overview",
      layer: 0,
      finish: -1,
    }),
  },
  // Two passes through the layers: the first flies in, the second loops on the
  // landing page (see INSIDE_LOOP_START_MS in story.ts).
  inside: {
    before: { step: 0, view: "overview", layer: 0, finish: -1 },
    seconds: INSIDE_CLIP_MS / 1000,
    // Rounded to whole ms, so each change lands on its exact frame.
    at: (t) => ({
      step: 0,
      view: "inside",
      layer: layerAt(Math.round(t * 1000)),
      finish: finishAt(Math.round(t * 1000)),
      ms: Math.round(t * 1000),
    }),
  },
};

export type Clip = "overview" | "inside";

/** Timers for the scene's wall moves, run on the recording's clock instead of the wall clock. */
function recordingClock() {
  const queue = new Map<number, { at: number; run: () => void }>();
  let id = 0;
  let now = 0;
  const schedule: Schedule = (run, ms) => {
    const key = ++id;
    queue.set(key, { at: now + ms, run });
    return () => queue.delete(key);
  };
  const tick = (ms: number) => {
    now = ms;
    const due = [...queue].filter(([, t]) => t.at <= ms);
    due.sort((a, b) => a[1].at - b[1].at);
    for (const [key, t] of due) {
      queue.delete(key);
      t.run();
    }
  };
  return { schedule, tick };
}

export function SceneRecorder({
  clip,
  width,
  height,
}: {
  clip: Clip;
  width: number;
  height: number;
}) {
  const script = SCRIPTS[clip];
  const [time] = useState(recordingClock);
  const [shot, setShot] = useState<Shot>(script.before);
  const [status, setStatus] = useState("Loading…");
  const scene = useRef<RootState | null>(null);
  const recording = useRef(false);
  /** Seconds on the recording's clock. */
  const seconds = useRef(0);

  const step = (state: RootState, next?: Shot) => {
    seconds.current += 1 / FPS;
    if (next) {
      flushSync(() =>
        setShot((s) =>
          s.step === next.step &&
          s.view === next.view &&
          s.layer === next.layer &&
          s.finish === next.finish &&
          s.ms === next.ms
            ? s
            : next,
        ),
      );
    }
    flushSync(() => time.tick(seconds.current * 1000));
    state.advance(seconds.current);
  };

  // Preview: keep the scene running until recording starts, so it settles.
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      if (scene.current && !recording.current) step(scene.current);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  });

  async function record() {
    const state = scene.current;
    if (!state) return;
    // The files in public/landing take these names, plus INSIDE_CLIP_VERSION
    // for inside clips (see story.ts videoUrl and docs/landing-video.md).
    const shape = width > height ? "wide" : "tall";
    const name =
      clip === "inside" ? `inside-${shape}` : `overview-light-${shape}`;
    recording.current = true;
    const frames = Math.round(script.seconds * FPS);
    for (let i = 0; i < frames; i++) {
      step(state, script.at(i / FPS));
      const blob = await new Promise<Blob | null>((done) =>
        state.gl.domElement.toBlob(done, "image/png"),
      );
      if (!blob) throw new Error(`Frame ${i} could not be captured`);
      const saved = await fetch(
        `/api/dev/landing-frames?name=${name}&index=${i}`,
        { method: "POST", body: blob },
      );
      if (!saved.ok) {
        setStatus(
          `Frame ${i} failed to save (${saved.status}). Reload to retry.`,
        );
        return;
      }
      setStatus(`Saved ${i + 1} / ${frames}`);
    }
    setStatus(`Done: ${frames} frames in .landing-frames/${name}`);
  }

  return (
    <main className="flex flex-col items-start gap-3 p-4">
      <div className="flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => void record()}
          disabled={status === "Loading…"}
          className="rounded-md border px-3 py-1.5"
        >
          Record {clip} ({width}×{height})
        </button>
        <span aria-live="polite">{status}</span>
      </div>
      {/* Canvas size has to match the output exactly, so it's set inline. */}
      <div style={{ width, height }}>
        <RoomScene
          step={shot.step}
          view={shot.view}
          layer={shot.layer}
          finish={shot.finish}
          clipMs={shot.ms}
          instant={false}
          capture={{ background: BACKGROUND[clip], schedule: time.schedule }}
          onReady={(state) => {
            scene.current = state;
            setStatus("Ready (let it settle, then record)");
          }}
        />
      </div>
    </main>
  );
}
