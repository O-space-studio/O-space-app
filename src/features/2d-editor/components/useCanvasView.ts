"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { Vec } from "../geometry";
import { PAD, useSidePanelBleed } from "./sidePanelBleed";

export interface View {
  /** Screen pixels per drawing unit. */
  k: number;
  tx: number;
  ty: number;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const MIN_K = 0.02;
const MAX_K = 60;
const MARGIN = 48;
const FALLBACK_BOX: Box = { minX: 0, minY: 0, maxX: 1000, maxY: 700 };

const clampK = (k: number) => Math.max(MIN_K, Math.min(MAX_K, k));

/** The strips round the canvas that plans must keep clear of. */
export const padFor = (right: number) => ({ ...PAD, right });

/**
 * Fits `box` in the canvas. `pad` is the strips at its edges that aren't
 * free (the bleed past the plan's box, the header, bar and floating panel).
 */
export function fitView(
  box: Box | null,
  size: { w: number; h: number },
  { left = 0, right = 0, top = 0, bottom = 0 } = {},
): View {
  const b = box ?? FALLBACK_BOX;
  const bw = Math.max(b.maxX - b.minX, 1);
  const bh = Math.max(b.maxY - b.minY, 1);
  if (size.w === 0 || size.h === 0) return { k: 1, tx: 0, ty: 0 };
  const free = size.w - left - right;
  const freeH = size.h - top - bottom;
  const k = clampK(
    Math.min((free - 2 * MARGIN) / bw, (freeH - 2 * MARGIN) / bh),
  );
  return {
    k,
    tx: left + (free - bw * k) / 2 - b.minX * k,
    ty: top + (freeH - bh * k) / 2 - b.minY * k,
  };
}

/**
 * Pan and zoom for an SVG canvas. Until the user moves the view it follows
 * `initialBox`; after that it is whatever they last set.
 */
export function useCanvasView(
  svgRef: RefObject<SVGSVGElement | null>,
  initialBox: Box | null,
) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  const [manual, setManual] = useState<View | null>(null);
  // The canvas runs past its box and under the floating panel; plans fit and
  // centre in the space between.
  const right = useSidePanelBleed();
  const view = manual ?? fitView(initialBox, size, padFor(right));

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      sizeRef.current = next;
      setSize(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [svgRef]);

  const zoomAt = useCallback(
    (px: number, py: number, factor: number) => {
      setManual((current) => {
        const v =
          current ?? fitView(initialBox, sizeRef.current, padFor(right));
        const k = clampK(v.k * factor);
        const wx = (px - v.tx) / v.k;
        const wy = (py - v.ty) / v.k;
        return { k, tx: px - wx * k, ty: py - wy * k };
      });
    },
    [initialBox, right],
  );

  // React attaches wheel listeners as passive, so zooming needs a native one.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(
        e.clientX - rect.left,
        e.clientY - rect.top,
        Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [svgRef, zoomAt]);

  const toWorld = useCallback(
    (clientX: number, clientY: number): Vec => {
      const rect = svgRef.current?.getBoundingClientRect();
      // Nothing can be dropped on the part under the panel.
      const x = rect ? Math.min(clientX, rect.right - right) : clientX;
      return {
        x: (x - (rect?.left ?? 0) - view.tx) / view.k,
        y: (clientY - (rect?.top ?? 0) - view.ty) / view.k,
      };
    },
    [svgRef, view, right],
  );

  return {
    view,
    size,
    setView: setManual,
    toWorld,
    right,
    zoomBy: (factor: number) =>
      zoomAt(
        (sizeRef.current.w + PAD.left - right) / 2,
        (sizeRef.current.h + PAD.top - PAD.bottom) / 2,
        factor,
      ),
    fit: (box: Box | null) =>
      setManual(fitView(box, sizeRef.current, padFor(right))),
  };
}
