"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SuggestRequest, SuggestResult } from "../suggest";
import type { SuggestMessage } from "../suggest.worker";

export type SuggestState =
  | { status: "idle" }
  | { status: "running"; progress: number; req: SuggestRequest }
  | { status: "done"; result: SuggestResult; req: SuggestRequest };

/**
 * Layout suggestions, worked out in a worker. `run` starts a search and
 * replaces any search still going; `clear` drops the results.
 */
export function useSuggestions(on: boolean) {
  const [state, setState] = useState<SuggestState>({ status: "idle" });
  const worker = useRef<Worker | null>(null);
  const runId = useRef(0);
  const req = useRef<SuggestRequest | null>(null);

  useEffect(() => {
    if (!on) return;
    const w = new Worker(new URL("../suggest.worker.ts", import.meta.url));
    w.onmessage = (e: MessageEvent<SuggestMessage>) => {
      const msg = e.data;
      const r = req.current;
      if (msg.runId !== runId.current || !r) return;
      setState(
        "result" in msg
          ? { status: "done", result: msg.result, req: r }
          : { status: "running", progress: msg.progress, req: r },
      );
    };
    worker.current = w;
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, [on]);

  const run = useCallback((next: SuggestRequest) => {
    runId.current++;
    req.current = next;
    setState({ status: "running", progress: 0, req: next });
    worker.current?.postMessage({ runId: runId.current, req: next });
  }, []);

  const clear = useCallback(() => {
    runId.current++;
    req.current = null;
    setState({ status: "idle" });
  }, []);

  return { state: on ? state : ({ status: "idle" } as const), run, clear };
}
