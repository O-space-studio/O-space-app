"use client";

import { useEffect, useState } from "react";

/**
 * TEMPORARY, development only: sliders for the canvas background gradients,
 * applied live. "Copy CSS" gives the line to paste into `globals.css`. To
 * remove it, delete this file and its two usages.
 */
const START = {
  "2d": {
    shape: "ellipse",
    cx: 50,
    cy: 45,
    angle: 135,
    from: 35,
    to: 100,
    edge: 35,
  },
  "3d": {
    shape: "ellipse",
    cx: 50,
    cy: 45,
    angle: 135,
    from: 20,
    to: 100,
    edge: 35,
  },
};

type Values = (typeof START)["2d"];

function build(kind: "2d" | "3d", v: Values) {
  const edge = `color-mix(in oklab, var(--background), var(--border) ${v.edge}%)`;
  const stops = `var(--background) ${v.from}%, ${edge} ${v.to}%`;
  return kind === "2d"
    ? `radial-gradient(${v.shape} at ${v.cx}% ${v.cy}%, ${stops})`
    : `linear-gradient(${v.angle}deg, ${stops})`;
}

function Slider({
  label,
  value,
  max = 100,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0">{label}</span>
      <input
        type="range"
        min={0}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-0 flex-1"
      />
      <span className="w-8 text-right tabular-nums">{value}</span>
    </label>
  );
}

export function CanvasBgTuner({ kind }: { kind: "2d" | "3d" }) {
  return process.env.NODE_ENV === "development" ? <Tuner kind={kind} /> : null;
}

function Tuner({ kind }: { kind: "2d" | "3d" }) {
  const [v, setV] = useState<Values>(START[kind]);
  const [open, setOpen] = useState(true);
  const [flat, setFlat] = useState(false);
  const css = build(kind, v);
  const set = (patch: Partial<Values>) => setV((cur) => ({ ...cur, ...patch }));

  // Flat leaves the stylesheet's flat value in charge: an inline value would win.
  useEffect(() => {
    const root = document.documentElement;
    if (!flat) root.style.setProperty(`--canvas-bg-${kind}`, css);
    return () => {
      root.style.removeProperty(`--canvas-bg-${kind}`);
    };
  }, [kind, css, flat]);

  return (
    <div className="fixed top-24 left-4 z-50 w-64 rounded-xl border bg-card p-3 text-card-foreground shadow-lg">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between text-xs font-medium"
      >
        Canvas background ({kind}) · temporary
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-1.5">
          {kind === "2d" ? (
            <>
              <label className="flex items-center gap-2 text-xs">
                <span className="w-20 shrink-0">Shape</span>
                <select
                  value={v.shape}
                  onChange={(e) => set({ shape: e.target.value })}
                  className="flex-1 rounded border bg-background px-1 py-0.5"
                >
                  <option value="ellipse">ellipse</option>
                  <option value="circle">circle</option>
                </select>
              </label>
              <Slider
                label="Centre X %"
                value={v.cx}
                onChange={(cx) => set({ cx })}
              />
              <Slider
                label="Centre Y %"
                value={v.cy}
                onChange={(cy) => set({ cy })}
              />
            </>
          ) : (
            <Slider
              label="Angle °"
              value={v.angle}
              max={360}
              onChange={(angle) => set({ angle })}
            />
          )}
          <Slider
            label="Start stop %"
            value={v.from}
            onChange={(from) => set({ from })}
          />
          <Slider
            label="End stop %"
            value={v.to}
            onChange={(to) => set({ to })}
          />
          <Slider
            label="Edge darkness"
            value={v.edge}
            onChange={(edge) => set({ edge })}
          />
          <div className="mt-1 flex gap-1.5 text-xs *:rounded *:border *:px-2 *:py-1">
            <button
              type="button"
              onClick={() => {
                document.documentElement.toggleAttribute("data-bg-flat", !flat);
                setFlat(!flat);
              }}
            >
              {flat ? "Show gradient" : "Show flat"}
            </button>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard.writeText(
                  `--canvas-bg-${kind}: ${css};`,
                )
              }
            >
              Copy CSS
            </button>
            <button type="button" onClick={() => setV(START[kind])}>
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
