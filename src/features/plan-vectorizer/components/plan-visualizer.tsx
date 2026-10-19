"use client";

// Temporary: a debugging view for vectorize.py. Draws the OpenCV output over the source image so
// misses are easy to spot, and lets you set the plan's scale when the plan doesn't carry one.

import { useRouter } from "next/navigation";
import { useRef, useState, type PointerEvent } from "react";
import { Button } from "@/lib/ui/button";
import { Slider } from "@/lib/ui/slider";
import { UploadResult, type VectorPlan } from "../schema";

type Pt = [number, number];
type Shown = {
  name: string;
  plan: VectorPlan;
  imageUrl: string;
  scaleNote?: string | null;
};

const LAYERS = {
  image: "Source image",
  walls: "Walls",
  windows: "Windows",
  doors: "Doors",
  dims: "Dimension lines read",
  grid: "Grid",
} as const;
type Layer = keyof typeof LAYERS;

const ring = (r: Pt[]) => `M${r.join("L")}Z`;
const dist = ([a, b]: Pt, [c, d]: Pt) => Math.hypot(c - a, d - b);
const mm = (m: number) => `${Math.round(m * 1000).toLocaleString()} mm`;

export function PlanVisualizer({
  names,
  initial,
}: {
  names: string[];
  initial: Shown;
}) {
  const router = useRouter();
  const svg = useRef<SVGSVGElement>(null);
  const [shown, setShown] = useState<Shown>(initial);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({
    image: true,
    walls: true,
    windows: true,
    doors: true,
    dims: true,
    grid: false,
  });
  const [opacity, setOpacity] = useState(60);
  const [manualMpp, setManualMpp] = useState<number | null>(null);
  const [measure, setMeasure] = useState<Pt[] | null>(null); // null = not measuring
  const [knownMm, setKnownMm] = useState("");
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { plan } = shown;
  const [W, H] = plan.size;
  const detected = plan.scale;
  const mpp = manualMpp ?? detected?.metresPerPx ?? null;
  const grid = mpp ? 1 / mpp : 50; // 1 m squares once there's a scale
  const lw = Math.max(W, H) / 400; // stroke width that reads at any image size

  const pts = plan.walls.flatMap((w) => w.outer);
  const extent: Pt = pts.length
    ? [
        Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])),
        Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])),
      ]
    : [0, 0];
  const line = measure?.length === 2 ? dist(measure[0], measure[1]) : null;

  function toImage(e: PointerEvent<SVGSVGElement>): Pt | null {
    const m = svg.current?.getScreenCTM()?.inverse();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [Math.round(p.x), Math.round(p.y)];
  }

  function onClick(e: PointerEvent<SVGSVGElement>) {
    const p = toImage(e);
    if (!measure || !p) return;
    setMeasure(measure.length === 1 ? [measure[0], p] : [p]);
  }

  function applyKnownLength() {
    const value = Number(knownMm);
    if (!line || !(value > 0)) return;
    setManualMpp(value / 1000 / line);
    setKnownMm("");
  }

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/plans/vectorize", { method: "POST", body });
      const json: unknown = await res.json();
      if (!res.ok) {
        throw new Error((json as { error?: string }).error ?? res.statusText);
      }
      const { plan, scaleNote } = UploadResult.parse(json);
      if (shown.imageUrl.startsWith("blob:"))
        URL.revokeObjectURL(shown.imageUrl);
      setShown({
        name: file.name,
        plan,
        imageUrl: URL.createObjectURL(file),
        scaleNote,
      });
      setManualMpp(null);
      setMeasure(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-6 lg:flex-row">
      <aside className="flex w-full shrink-0 flex-col gap-6 text-sm lg:w-80">
        <section className="flex flex-col gap-2">
          <h1 className="text-lg font-semibold">Plan vectorizer</h1>
          <p className="text-xs text-muted-foreground">
            Temporary debug view of what vectorize.py extracts.
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">Bundled plan</span>
            <select
              className="h-8 rounded-lg border bg-background px-2"
              value={names.includes(shown.name) ? shown.name : ""}
              onChange={(e) => router.push(`/plans?plan=${e.target.value}`)}
            >
              {!names.includes(shown.name) && (
                <option value="">{shown.name} (uploaded)</option>
              )}
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">
              …or upload a floor plan (PNG/JPEG)
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              className="text-xs file:mr-2 file:rounded-md file:border file:bg-muted file:px-2 file:py-1"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = "";
              }}
            />
          </label>
          {busy && (
            <p className="text-muted-foreground">
              Vectorising… (a few seconds)
            </p>
          )}
          {error && <p className="text-destructive">{error}</p>}
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-medium">Detected</h2>
          <p className="text-muted-foreground">
            {plan.walls.length} walls · {plan.windows.length} windows ·{" "}
            {plan.doors.length} doors · {W}×{H} px
          </p>
          {(Object.keys(LAYERS) as Layer[]).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={layers[k]}
                onChange={(e) =>
                  setLayers({ ...layers, [k]: e.target.checked })
                }
              />
              {LAYERS[k]}
              {k === "grid" && (
                <span className="text-muted-foreground">
                  ({mpp ? "1 m" : "50 px"})
                </span>
              )}
            </label>
          ))}
          <label className="flex flex-col gap-2">
            <span className="text-muted-foreground">
              Image opacity {opacity}%
            </span>
            <Slider
              value={[opacity]}
              onValueChange={(v) => setOpacity(Array.isArray(v) ? v[0] : v)}
              max={100}
              step={5}
            />
          </label>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-medium">Scale</h2>
          {manualMpp ? (
            <p>
              Set by hand: 1 px = {(manualMpp * 1000).toFixed(2)} mm.{" "}
              {detected && (
                <Button
                  variant="link"
                  size="xs"
                  onClick={() => setManualMpp(null)}
                >
                  Use detected
                </Button>
              )}
            </p>
          ) : detected ? (
            <p>
              Read from {detected.samples.length} dimension string
              {detected.samples.length > 1 ? "s" : ""} (
              {detected.samples.map((s) => s.text).join(", ")}): 1 px ={" "}
              {(detected.metresPerPx * 1000).toFixed(2)} mm.
              {detected.confidence === "low" && (
                <span className="text-amber-600 dark:text-amber-400">
                  {" "}
                  Only one dimension to go on, so check it with a measurement.
                </span>
              )}
            </p>
          ) : (
            <p className="text-amber-600 dark:text-amber-400">
              No scale on this plan
              {shown.scaleNote ? ` (${shown.scaleNote})` : ""}. Measure
              something whose length you know to set one.
            </p>
          )}
          {mpp && (
            <p className="text-muted-foreground">
              Plan is about {(extent[0] * mpp).toFixed(2)} ×{" "}
              {(extent[1] * mpp).toFixed(2)} m.
            </p>
          )}
          <Button
            variant={measure ? "secondary" : "outline"}
            onClick={() => setMeasure(measure ? null : [])}
          >
            {measure ? "Stop measuring" : "Measure a length"}
          </Button>
          {measure && (
            <p className="text-muted-foreground">
              {measure.length < 2
                ? `Click the ${measure.length ? "second" : "first"} end on the plan.`
                : `${line!.toFixed(0)} px${mpp ? ` = ${mm(line! * mpp)}` : ""}. Click again to start over.`}
            </p>
          )}
          {line !== null && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                applyKnownLength();
              }}
            >
              <input
                inputMode="decimal"
                placeholder="Real length"
                value={knownMm}
                onChange={(e) => setKnownMm(e.target.value)}
                className="h-8 w-28 rounded-lg border bg-background px-2"
              />
              <span className="text-muted-foreground">mm</span>
              <Button type="submit" size="sm" disabled={!(Number(knownMm) > 0)}>
                Set scale
              </Button>
            </form>
          )}
          <p className="text-xs text-muted-foreground">
            Tip: if nothing is dimensioned, a room door is roughly 800 to 900 mm
            wide. Measure several doors and compare.
          </p>
        </section>

        <p className="font-mono text-xs text-muted-foreground">
          {cursor
            ? `x ${cursor[0]}, y ${cursor[1]} px` +
              (mpp
                ? ` · ${(cursor[0] * mpp).toFixed(2)}, ${(cursor[1] * mpp).toFixed(2)} m`
                : "")
            : "Hover the plan for coordinates"}
        </p>
      </aside>

      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className={`max-h-[calc(100vh-3rem)] w-full rounded-lg border bg-background ${measure ? "cursor-crosshair" : ""}`}
        onPointerMove={(e) => setCursor(toImage(e))}
        onPointerLeave={() => setCursor(null)}
        onClick={onClick}
      >
        {layers.image && (
          <image
            href={shown.imageUrl}
            width={W}
            height={H}
            opacity={opacity / 100}
          />
        )}
        {layers.grid && (
          <>
            <pattern
              id="plan-grid"
              width={grid}
              height={grid}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M${grid} 0H0V${grid}`}
                className="fill-none stroke-border"
                strokeWidth={lw / 2}
              />
            </pattern>
            <rect width={W} height={H} fill="url(#plan-grid)" />
          </>
        )}
        {layers.walls && (
          <path
            d={plan.walls
              .map((wl) => [wl.outer, ...wl.holes].map(ring).join(""))
              .join("")}
            fillRule="evenodd"
            className="fill-red-500/40 stroke-red-500"
            strokeWidth={lw / 2}
          />
        )}
        {layers.windows &&
          plan.windows.map(([a, b, c, d], i) => (
            <rect
              key={i}
              x={a}
              y={b}
              width={c - a}
              height={d - b}
              className="fill-sky-500/30 stroke-sky-500"
              strokeWidth={lw / 2}
            />
          ))}
        {layers.doors &&
          plan.doors.map(({ hinge: [hx, hy], radius, closed, open }, i) => {
            // sweep the arc the short way round from the open leaf to the doorway
            const cw =
              (open[0] - hx) * (closed[1] - hy) -
                (open[1] - hy) * (closed[0] - hx) >
              0;
            return (
              <g key={i} className="fill-none stroke-emerald-500">
                <path d={`M${hx} ${hy}L${closed}`} strokeWidth={lw * 1.5} />
                <path
                  d={`M${hx} ${hy}L${open}A${radius} ${radius} 0 0 ${+cw} ${closed}`}
                  strokeWidth={lw / 2}
                />
              </g>
            );
          })}
        {layers.dims &&
          detected?.samples.map(({ a, b, text }, i) => (
            <g key={i} className="fill-fuchsia-500 stroke-fuchsia-500">
              <path d={`M${a}L${b}`} strokeWidth={lw} />
              <circle cx={a[0]} cy={a[1]} r={lw * 1.5} />
              <circle cx={b[0]} cy={b[1]} r={lw * 1.5} />
              <text
                x={(a[0] + b[0]) / 2}
                y={(a[1] + b[1]) / 2 - lw * 2}
                fontSize={lw * 8}
                textAnchor="middle"
                className="stroke-none"
              >
                {text}
              </text>
            </g>
          ))}
        {measure?.length ? (
          <g className="fill-amber-500 stroke-amber-500">
            {measure.length === 2 && (
              <path d={`M${measure[0]}L${measure[1]}`} strokeWidth={lw} />
            )}
            {measure.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={lw * 1.5} />
            ))}
          </g>
        ) : null}
      </svg>
    </main>
  );
}
