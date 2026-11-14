"use client";

import { useEffect, useRef, useState } from "react";
import type { VisField } from "../isovist";
import type { Doc } from "../types";

/**
 * The whole-plan visibility field for `doc`, worked out in a worker. Null
 * while off or before the first result.
 */
export function useVisibility(doc: Doc, on: boolean) {
  const [field, setField] = useState<VisField | null>(null);
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    if (!on) return;
    const w = new Worker(new URL("../isovist.worker.ts", import.meta.url));
    w.onmessage = (e: MessageEvent<VisField | null>) => setField(e.data);
    worker.current = w;
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, [on]);

  // Runs after the effect above, so the worker exists by now.
  useEffect(() => {
    worker.current?.postMessage({ doc });
  }, [on, doc]);

  return on ? field : null;
}
