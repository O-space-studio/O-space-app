"use client";

import { useRef, useState } from "react";
import { FloorplanDraft } from "@/lib/schema";

/**
 * Send an image to the floor plan reader and hand its draft to `onDraft` for
 * review. The server queues uploads when it's busy; if even the queue is full
 * it answers 503, and we quietly try again so the user just sees one wait. The
 * server's queue limits are in
 * src/features/plan-vectorizer/server/PlanVectorizerQueue.ts.
 */
export function useReadPlan(
  onDraft: (draft: FloorplanDraft) => void,
  notify: (text: string | null) => void,
) {
  const [reading, setReading] = useState(false);
  const readAbort = useRef<AbortController | null>(null);

  const readPlan = async (file: File) => {
    const abort = new AbortController();
    readAbort.current = abort;
    setReading(true);
    notify(null);
    const giveUpAt = Date.now() + 3 * 60_000;
    try {
      const body = new FormData();
      body.append("file", file);
      let res = await fetch("/api/plans/vectorize", {
        method: "POST",
        body,
        signal: abort.signal,
      });
      while (res.status === 503 && Date.now() < giveUpAt) {
        const after = Number(res.headers.get("Retry-After"));
        const seconds = Number.isFinite(after) ? after : 5;
        // Wait before retrying, but stop waiting at once if the user cancels.
        await new Promise<void>((done) => {
          const timer = setTimeout(
            done,
            Math.min(Math.max(seconds, 2), 15) * 1000,
          );
          abort.signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              done();
            },
            { once: true },
          );
        });
        if (abort.signal.aborted) return;
        res = await fetch("/api/plans/vectorize", {
          method: "POST",
          body,
          signal: abort.signal,
        });
      }
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const error = (json as { error?: unknown } | null)?.error;
        notify(
          typeof error === "string"
            ? error
            : "Reading floor plans isn't available here.",
        );
        return;
      }
      onDraft(FloorplanDraft.parse(json));
    } catch {
      // Cancelling is the user's choice, not an error worth a notice.
      if (!abort.signal.aborted) notify("Couldn't read that floor plan.");
    } finally {
      if (readAbort.current === abort) readAbort.current = null;
      setReading(false);
    }
  };

  return { reading, readPlan, cancelRead: () => readAbort.current?.abort() };
}
