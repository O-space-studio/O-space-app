"use client";

import { useEffect, useRef, useState } from "react";
import type { Airflow, Wind } from "../airflow";
import type { Doc } from "../types";

/**
 * The live airflow for `doc`, simulated in a worker that keeps posting frames
 * while the air settles. Null while off or before the first frame.
 */
export function useAirflow(doc: Doc, wind: Wind, on: boolean) {
  const [airflow, setAirflow] = useState<Airflow | null>(null);
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    if (!on) return;
    const w = new Worker(new URL("../airflow.worker.ts", import.meta.url));
    w.onmessage = (e: MessageEvent<Airflow | null>) => setAirflow(e.data);
    worker.current = w;
    return () => {
      w.terminate();
      worker.current = null;
      // Turned back on, it waits for a fresh frame rather than showing this one.
      setAirflow(null);
    };
  }, [on]);

  // Runs after the effect above, so the worker exists by now.
  useEffect(() => {
    worker.current?.postMessage({ doc, wind });
  }, [on, doc, wind]);

  return on ? airflow : null;
}
