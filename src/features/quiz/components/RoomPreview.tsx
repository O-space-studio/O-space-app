import { useId } from "react";
import { cn } from "@/lib/utils";
import {
  FLOORS,
  SOFAS,
  finish,
  type FloorId,
  type Look,
  type SofaId,
} from "@/lib/looks";

/** Where the accent panel sits on the right wall, as a share of its height. */
const rightTop = (x: number) => 80 - (x - 600) * 0.4;
const rightBottom = (x: number) => 340 + (x - 600) * 0.8;
const onRight = (x: number, t: number) =>
  rightTop(x) + (rightBottom(x) - rightTop(x)) * t;
const ACCENT = [655, 735] as const;
const accentPoints = [
  [ACCENT[0], 0.22],
  [ACCENT[1], 0.22],
  [ACCENT[1], 0.7],
  [ACCENT[0], 0.7],
]
  .map(([x, t]) => `${x},${onRight(x, t)}`)
  .join(" ");

/** Leaf shadows from a tree outside: [cx, cy, rx, ry, angle], as on the landing page. */
const DAPPLE = [
  [470, 130, 26, 9, 30],
  [520, 160, 22, 8, -20],
  [560, 118, 18, 7, 50],
  [500, 205, 20, 7, 10],
  [330, 372, 34, 8, -15],
  [400, 395, 28, 7, 20],
  [470, 365, 30, 7, -35],
  [255, 410, 32, 8, 25],
  [560, 440, 36, 9, -10],
] as const;

/** A finish as an SVG fill: its catalogue photo, tiled, or its colour. */
function FinishPattern({ id, finishId }: { id: string; finishId: string }) {
  const f = finish(finishId);
  return (
    <pattern id={id} width="160" height="160" patternUnits="userSpaceOnUse">
      <rect width="160" height="160" fill={f.color} />
      {f.swatch && (
        <image
          href={f.swatch}
          width="160"
          height="160"
          preserveAspectRatio="xMidYMid slice"
        />
      )}
    </pattern>
  );
}

/**
 * A simple living room with a look on its walls: the main walls either side,
 * the highlight wall at the back and the accent panel on the right, with the
 * home's own floor and sofa.
 */
export function RoomPreview({
  look,
  floor,
  sofa,
  className,
}: {
  look: Look;
  floor: FloorId | null;
  sofa: SofaId | null;
  className?: string;
}) {
  // SVG ids must be unique on the page and plain enough for url(#…).
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const fl = FLOORS[floor ?? "none"];
  const so = SOFAS[sofa ?? "none"];
  const fill = (part: string) => `url(#${uid}${part})`;

  const joints: React.ReactNode[] = [];
  if (fl.lines) {
    // Boards or tile joints converge toward the back wall.
    for (let i = 0; i <= 8; i++) {
      joints.push(
        <line key={`v${i}`} x1={200 + i * 50} y1={340} x2={i * 100} y2={500} />,
      );
    }
    if (fl.lines === "tile") {
      for (const y of [362, 392, 432, 486]) {
        const k = (y - 340) / 160;
        joints.push(
          <line
            key={`h${y}`}
            x1={200 - 200 * k}
            y1={y}
            x2={600 + 200 * k}
            y2={y}
          />,
        );
      }
    }
  }

  return (
    <svg
      viewBox="0 0 800 500"
      role="img"
      aria-label={`${look.name} in a living room`}
      className={cn("block h-auto w-full", className)}
    >
      <defs>
        <FinishPattern id={`${uid}m`} finishId={look.main} />
        <FinishPattern id={`${uid}h`} finishId={look.highlight} />
        <FinishPattern id={`${uid}a`} finishId={look.accent} />
        <linearGradient id={`${uid}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={fl.back} />
          <stop offset="1" stopColor={fl.front} />
        </linearGradient>
        {/* Sunlight from the upper right, as DAY_LIGHT on the quiz page. */}
        <radialGradient id={`${uid}d`} cx=".88" cy=".06" r=".7">
          <stop offset="0" stopColor="#FFFBF2" stopOpacity=".45" />
          <stop offset="1" stopColor="#FFFBF2" stopOpacity="0" />
        </radialGradient>
        {/* User space, so thin lines (no bounding-box width) still blur. */}
        <filter
          id={`${uid}s`}
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="800"
          height="500"
        >
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <filter
          id={`${uid}l`}
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="800"
          height="500"
        >
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <polygon points="0,0 800,0 600,80 200,80" fill="#F7F5F0" />
      <polygon points="0,0 200,80 200,340 0,500" fill={fill("m")} />
      <polygon points="0,0 200,80 200,340 0,500" fill="#000" opacity=".12" />
      <polygon points="800,0 600,80 600,340 800,500" fill={fill("m")} />
      <polygon
        points="800,0 600,80 600,340 800,500"
        fill="#000"
        opacity=".03"
      />
      <polygon points="200,80 600,80 600,340 200,340" fill={fill("h")} />
      <polygon points={accentPoints} fill={fill("a")} />
      <polygon points="0,500 200,340 600,340 800,500" fill={fill("f")} />
      <g stroke={fl.back} strokeWidth="1.5">
        {joints}
      </g>
      {/* Soft shade where walls and floor meet */}
      <path
        d="M200,80 V340 H600 V80 M0,500 L200,340 M600,340 L800,500"
        fill="none"
        stroke="#000"
        strokeWidth="12"
        opacity=".12"
        filter={`url(#${uid}s)`}
      />
      <g fill="#000" opacity=".08" filter={`url(#${uid}l)`}>
        {DAPPLE.map(([cx, cy, rx, ry, a]) => (
          <ellipse
            key={`${cx},${cy}`}
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            transform={`rotate(${a} ${cx} ${cy})`}
          />
        ))}
      </g>
      {/* Window on the left wall */}
      <polygon
        points="60,110 150,140 150,250 60,268"
        fill="#DCE8F0"
        stroke="#F7F5F0"
        strokeWidth="6"
      />
      {/* Rug, sofa, coffee table, lamp and plant */}
      <ellipse cx="400" cy="425" rx="200" ry="38" fill="#E9E1D3" opacity=".9" />
      {/* Contact shadows under the sofa, table, lamp and plant */}
      <g fill="#000" opacity=".22" filter={`url(#${uid}s)`}>
        <ellipse cx="400" cy="342" rx="150" ry="10" />
        <ellipse cx="400" cy="430" rx="64" ry="6" />
        <ellipse cx="232" cy="341" rx="14" ry="4" />
        <ellipse cx="575" cy="341" rx="20" ry="5" />
      </g>
      <rect x="270" y="262" width="260" height="46" rx="14" fill={so.back} />
      <rect x="262" y="296" width="276" height="44" rx="12" fill={so.seat} />
      <rect x="252" y="280" width="30" height="62" rx="12" fill={so.back} />
      <rect x="518" y="280" width="30" height="62" rx="12" fill={so.back} />
      <rect x="300" y="276" width="56" height="34" rx="9" fill={so.cushion} />
      <rect x="444" y="276" width="56" height="34" rx="9" fill={so.cushion} />
      <rect x="340" y="390" width="120" height="16" rx="8" fill="#8A6A4C" />
      <rect x="352" y="406" width="8" height="22" fill="#6E5440" />
      <rect x="440" y="406" width="8" height="22" fill="#6E5440" />
      <line
        x1="230"
        y1="200"
        x2="230"
        y2="340"
        stroke="#3B3A38"
        strokeWidth="3"
      />
      <path d="M212 200 L248 200 L240 176 L220 176 Z" fill="#F3E6CC" />
      <rect x="560" y="300" width="26" height="40" rx="4" fill="#C9BBA6" />
      <ellipse cx="573" cy="282" rx="22" ry="30" fill="#7D8C6A" />
      {/* Daylight from the upper right */}
      <rect width="800" height="500" fill={fill("d")} />
    </svg>
  );
}
