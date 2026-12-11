"use client";

import { Popover } from "@base-ui/react/popover";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/lib/ui/button";
import {
  markTourSeen,
  tourSeen,
  TOURS,
  type TourId,
  type TourStep,
} from "../tours";

/** Room around the lit element, in px. */
const PAD = 6;
/** The gap between the lit element and the card. */
const GAP = PAD + 8;

/** The tour on screen. Another that wants to open waits for it to close. */
let showing: object | null = null;

/**
 * A step-by-step tour of a part of the editor: the page dims, one element at
 * a time is lit, and a card beside it says what it's for. It opens by itself
 * the first time the part does (or when `replay` asks), and Skip, Esc or Done
 * close it for good on this device.
 */
export function Tour({
  id,
  replay,
  onClose,
}: {
  id: TourId;
  /** Show it again, though it was seen before. */
  replay: boolean;
  onClose: () => void;
}) {
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [at, setAt] = useState(0);
  const [target, setTarget] = useState<{
    el: Element;
    rect: DOMRect;
    /** No side of the element has room for the card. */
    inside: boolean;
  } | null>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  // This tour's place in `showing`.
  const me = useRef({});

  // Start once the part has laid out, with only the steps whose element
  // shows, and once no other tour is on screen.
  useEffect(() => {
    if (!replay && tourSeen(id)) return;
    let frame = 0;
    const start = () => {
      if (showing && showing !== me.current) {
        frame = requestAnimationFrame(start);
        return;
      }
      const shown = TOURS[id].filter((s) => document.querySelector(s.target));
      if (!shown.length) return;
      showing = me.current;
      setAt(0);
      setSteps(shown);
    };
    frame = requestAnimationFrame(start);
    return () => cancelAnimationFrame(frame);
  }, [id, replay]);
  // Gone before it was closed (its part left): let the next tour in.
  useEffect(() => {
    const mine = me.current;
    return () => {
      if (showing === mine) showing = null;
    };
  }, []);

  // Follow the lit element every frame, so resizes, scrolling and panels
  // settling never leave the light behind.
  const step = steps?.[at];
  useEffect(() => {
    if (!step) return;
    document
      .querySelector(step.target)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    let frame = 0;
    let lastEl: Element | null = null;
    let lastRect = "";
    const follow = () => {
      const el = document.querySelector(step.target);
      if (el) {
        const rect = el.getBoundingClientRect();
        // An element too big for the card on any side (the plan on a small
        // screen) gets the card just inside its top edge instead.
        const w = (card.current?.offsetWidth ?? 288) + GAP;
        const h = (card.current?.offsetHeight ?? 160) + GAP;
        const inside =
          rect.top < h &&
          innerHeight - rect.bottom < h &&
          rect.left < w &&
          innerWidth - rect.right < w;
        const key = `${rect.x},${rect.y},${rect.width},${rect.height},${inside}`;
        if (el !== lastEl || key !== lastRect) {
          lastEl = el;
          lastRect = key;
          setTarget({ el, rect, inside });
        }
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [step]);

  if (!steps || !step || !target) return null;

  const close = () => {
    markTourSeen(id);
    showing = null;
    setSteps(null);
    setTarget(null);
    onClose();
  };
  const last = at === steps.length - 1;
  const { rect, inside } = target;

  return (
    <>
      {createPortal(
        // Covers the page so nothing behind is pressed by mistake; the
        // shadow of the lit box is the dim.
        <div aria-hidden="true" className="fixed inset-0 z-60">
          <div
            // The dim is black in both themes: it darkens whatever is behind.
            className="absolute rounded-lg shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)] ring-2 ring-ring motion-safe:transition-all motion-safe:duration-300"
            style={{
              left: rect.left - PAD,
              top: rect.top - PAD,
              width: rect.width + PAD * 2,
              height: rect.height + PAD * 2,
            }}
          />
        </div>,
        document.body,
      )}
      <Popover.Root
        open
        modal
        onOpenChange={(open, { reason }) => {
          // A press on the dim does nothing; Esc and the close button skip.
          if (!open && (reason === "escape-key" || reason === "close-press"))
            close();
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            anchor={
              inside
                ? {
                    getBoundingClientRect: () =>
                      new DOMRect(rect.left, rect.top + GAP, rect.width, 0),
                  }
                : target.el
            }
            side="bottom"
            sideOffset={inside ? 0 : GAP}
            collisionPadding={12}
            className="z-70"
          >
            <Popover.Popup
              ref={card}
              initialFocus={nextButton}
              className="flex w-72 flex-col gap-3 rounded-lg bg-popover p-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden"
            >
              <div className="flex items-start justify-between gap-2">
                <Popover.Title className="text-h4">{step.title}</Popover.Title>
                <Popover.Close
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Skip the tour"
                      className="-mt-1 -mr-2"
                    />
                  }
                >
                  <X />
                </Popover.Close>
              </div>
              <Popover.Description className="text-muted-foreground">
                {step.body}
              </Popover.Description>
              <div className="flex items-center gap-2">
                <span className="mr-auto text-xs text-muted-foreground tabular-nums">
                  {at + 1} of {steps.length}
                </span>
                {at > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAt(at - 1)}
                  >
                    Back
                  </Button>
                )}
                <Button
                  ref={nextButton}
                  size="sm"
                  onClick={() => (last ? close() : setAt(at + 1))}
                >
                  {last ? "Done" : "Next"}
                </Button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
