"use client";

import { X } from "lucide-react";
import { useEffect } from "react";

export interface ToastMessage {
  /** Changes for every new message, so the same text shown twice restarts its timer. */
  id: number;
  text: string;
  /** Offer to undo what just happened. */
  undo?: boolean;
  /** What the undo button says, where "Undo" alone could mislead. */
  undoLabel?: string;
}

/**
 * A short message above the tools that goes away by itself. The live region
 * is always there, so screen readers announce each new message.
 */
export function Toast({
  toast,
  undoKeys,
  onUndo,
  onDismiss,
}: {
  toast: ToastMessage | null;
  undoKeys: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, toast.undo ? 6000 : 4500);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-3 bottom-36 flex justify-center @3xl:bottom-24"
    >
      {toast && (
        <div className="pointer-events-auto flex max-w-full items-center gap-4 rounded-lg bg-foreground py-2 pr-2 pl-4 text-sm text-background shadow-md">
          <span className="min-w-0">{toast.text}</span>
          {toast.undo && (
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onUndo}
                className="rounded-sm px-1 underline underline-offset-3 outline-none focus-visible:ring-2 focus-visible:ring-background/60"
              >
                {toast.undoLabel ?? "Undo"}
              </button>
              <span className="text-xs text-background/75">{undoKeys}</span>
            </span>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={onDismiss}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-background/75 outline-none hover:bg-background/10 hover:text-background focus-visible:ring-2 focus-visible:ring-background/60"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
