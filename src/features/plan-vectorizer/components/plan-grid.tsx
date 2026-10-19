import plansJson from "../plans.json";
import { VectorPlans } from "../schema";

const plans = VectorPlans.parse(plansJson);
const GRID = 50; // px of the source image per grid square
const PAD = 25;

const ring = (r: [number, number][]) => `M${r.join("L")}Z`;

export function PlanGrid() {
  return (
    <main className="grid gap-8 p-6 lg:grid-cols-2">
      {Object.entries(plans).map(([name, plan]) => {
        const pts = plan.walls.flatMap((w) => w.outer);
        const x0 = Math.min(...pts.map((p) => p[0])) - PAD;
        const y0 = Math.min(...pts.map((p) => p[1])) - PAD;
        const w = Math.max(...pts.map((p) => p[0])) + PAD - x0;
        const h = Math.max(...pts.map((p) => p[1])) + PAD - y0;
        return (
          <figure key={name}>
            <figcaption className="mb-2 text-sm text-muted-foreground">
              {name} · {plan.walls.length} walls · {plan.windows.length} windows
              · {plan.doors.length} doors · grid {GRID}px
            </figcaption>
            <svg
              viewBox={`${x0} ${y0} ${w} ${h}`}
              className="w-full rounded-lg border bg-background"
            >
              <pattern
                id={`grid-${name}`}
                width={GRID}
                height={GRID}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M${GRID} 0H0V${GRID}`}
                  className="fill-none stroke-border"
                />
              </pattern>
              <rect
                x={x0}
                y={y0}
                width={w}
                height={h}
                fill={`url(#grid-${name})`}
              />
              <path
                d={plan.walls
                  .map((wl) => [wl.outer, ...wl.holes].map(ring).join(""))
                  .join("")}
                fillRule="evenodd"
                className="fill-foreground"
              />
              {plan.windows.map(([a, b, c, d], i) => (
                <rect
                  key={i}
                  x={a}
                  y={b}
                  width={c - a}
                  height={d - b}
                  className="fill-sky-500/30 stroke-sky-500"
                  strokeWidth={2}
                />
              ))}
              {plan.doors.map(
                ({ hinge: [hx, hy], radius, closed, open }, i) => {
                  // sweep the arc the short way round from the open leaf to the doorway
                  const cw =
                    (open[0] - hx) * (closed[1] - hy) -
                      (open[1] - hy) * (closed[0] - hx) >
                    0;
                  return (
                    <g key={i} className="fill-none stroke-emerald-500">
                      <path d={`M${hx} ${hy}L${closed}`} strokeWidth={4} />
                      <path
                        d={`M${hx} ${hy}L${open}A${radius} ${radius} 0 0 ${+cw} ${closed}`}
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                },
              )}
            </svg>
          </figure>
        );
      })}
    </main>
  );
}
