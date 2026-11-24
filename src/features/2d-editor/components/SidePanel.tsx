"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const KEY = "ospace:panel-width";
const MIN = 300;
const MAX = 600;
const DEFAULT = 352;

const clamp = (w: number) => Math.min(MAX, Math.max(MIN, Math.round(w)));

/** The width the user last dragged the panel to, or the default. */
function storedWidth() {
  try {
    const w = Number(localStorage.getItem(KEY));
    return Number.isFinite(w) && w > 0 ? clamp(w) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/**
 * The side panel beside the plan, the same on every step of the editor,
 * Check & improve and the 3D visualiser: a card whose body scrolls, with an
 * optional `footer` pinned below it. Its left edge can be dragged (or moved
 * with the arrow keys) to make it wider or narrower; the width is kept for
 * next time.
 */
export function SidePanel({
  label,
  children,
  footer,
  className,
}: {
  label: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const [width, setWidth] = useState(storedWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const keep = (w: number) => {
    try {
      localStorage.setItem(KEY, String(w));
    } catch {
      // Storage blocked: the width lasts while the page is open.
    }
  };
  return (
    <aside
      aria-label={label}
      style={{ "--panel-w": `${width}px` } as CSSProperties}
      className={cn(
        "relative flex max-h-[55vh] w-full shrink-0 flex-col overflow-hidden rounded-xl border bg-card md:max-h-none md:w-(--panel-w)",
        className,
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the panel"
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, width };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          // The panel is on the right, so dragging left widens it.
          setWidth(clamp(drag.current.width + drag.current.x - e.clientX));
        }}
        onPointerUp={() => {
          drag.current = null;
          keep(width);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const next = clamp(width + (e.key === "ArrowLeft" ? 16 : -16));
          setWidth(next);
          keep(next);
        }}
        className="absolute inset-y-0 left-0 z-10 hidden w-1.5 cursor-col-resize transition-colors outline-none hover:bg-primary/20 focus-visible:bg-primary/30 md:block"
      />
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
        {children}
      </div>
      {footer && <footer className="shrink-0 border-t">{footer}</footer>}
    </aside>
  );
}
