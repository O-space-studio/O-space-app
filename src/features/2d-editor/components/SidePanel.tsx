"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { GLASS } from "@/lib/ui/glass";
import { cn } from "@/lib/utils";
import { PAD, publishBleed } from "./sidePanelBleed";

const KEY = "ospace:panel-width";
const MIN = 300;
const MAX = 600;
const DEFAULT = 352;
const ROW_QUERY = { md: "(min-width: 768px)", lg: "(min-width: 1024px)" };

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
 * next time. The view beside it runs on underneath, so the card floats.
 * `rowAt` is the width from which the page puts it beside the view.
 */
export function SidePanel({
  label,
  children,
  footer,
  className,
  rowAt = "md",
  flushTop = false,
}: {
  label: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  rowAt?: "md" | "lg";
  /** No top padding, so a sticky first child can sit flush with the top edge. */
  flushTop?: boolean;
}) {
  const [width, setWidth] = useState(storedWidth);
  useEffect(() => {
    const beside = matchMedia(ROW_QUERY[rowAt]);
    const update = () =>
      publishBleed(beside.matches ? width + 2 * PAD.left : 0);
    update();
    beside.addEventListener("change", update);
    return () => {
      beside.removeEventListener("change", update);
      publishBleed(0);
    };
  }, [width, rowAt]);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const keep = (w: number) => {
    try {
      localStorage.setItem(KEY, String(w));
    } catch {
      // Storage blocked: the width lasts while the page is open.
    }
  };
  return (
    <div
      style={{ "--panel-w": `${width}px` } as CSSProperties}
      className={cn(
        "relative z-30 flex max-h-[55vh] w-full shrink-0 md:max-h-none md:w-(--panel-w)",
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
        // Over the gutter to the panel's left, so it's easy to grab; a thin
        // grip line shows while it's hovered, focused or dragged.
        className="group absolute inset-y-0 -left-4 z-10 hidden w-4 cursor-col-resize justify-center outline-none md:flex"
      >
        <span
          aria-hidden="true"
          className="my-auto h-12 w-1 rounded-full bg-transparent transition-colors group-hover:bg-primary/40 group-focus-visible:w-1.5 group-focus-visible:bg-ring group-active:bg-primary/60"
        />
      </div>
      <aside
        aria-label={label}
        className={cn(
          "flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl",
          GLASS,
        )}
      >
        {/* Sections keep their full height and the panel scrolls; without
            `shrink-0` they'd be squashed to fit and their ends cut off. */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-5 pb-5 *:shrink-0",
              flushTop ? "pt-0" : "pt-5",
            )}
          >
            {children}
          </div>
          {/* Soft edges so cut-off content fades out rather than stopping hard.
              They sit over the list, not in it, so cards stay crisp. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-linear-to-b from-background to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-linear-to-b from-transparent to-background"
          />
        </div>
        {footer && <footer className="shrink-0 border-t">{footer}</footer>}
      </aside>
    </div>
  );
}
