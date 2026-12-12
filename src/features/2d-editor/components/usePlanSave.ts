"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { savePlan } from "../persist";
import type { Doc } from "../types";

/**
 * Keep the plan in this browser, so it survives the other steps and
 * closing the tab. Saved after every finished input (anything that adds
 * an undo step, or the end of a drag), a second after any other change,
 * and straight away on Next, the Save button and leaving the page. A drag
 * in progress changes the plan on every move but isn't saved until it ends.
 *
 * `saving` is off while there's nothing to keep yet; `undoSteps` is how many
 * undo steps there are, so a finished input can be told from a drag.
 */
export function usePlanSave(doc: Doc, saving: boolean, undoSteps: number) {
  const unsaved = useRef<Doc | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The plan as last saved, and whether that save failed, for the status
  // beside the bar: saving while the plan differs, then saved or not.
  const [savedDoc, setSavedDoc] = useState<Doc | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // Saving on request, shown even when nothing has changed.
  const [savingNow, setSavingNow] = useState(false);
  const writeSave = useCallback((plan: Doc) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    setSaveFailed(!savePlan(plan));
    setSavedDoc(plan);
    unsaved.current = null;
  }, []);
  /** Save now, showing "Saving…" first so the status always moves. */
  const saveNow = () => {
    if (!saving) return;
    const plan = doc;
    setSavingNow(true);
    // Two frames: the status paints "Saving…" before the save runs.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        writeSave(plan);
        setSavingNow(false);
      }),
    );
  };
  const lastSteps = useRef(undoSteps);
  useEffect(() => {
    if (!saving) return;
    unsaved.current = doc;
    // A finished input adds an undo step: save on the next frame. Anything
    // else waits for a second's quiet.
    const finished = undoSteps !== lastSteps.current;
    lastSteps.current = undoSteps;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => writeSave(doc), finished ? 16 : 1000);
  }, [doc, saving, undoSteps, writeSave]);
  // Leaving the page or switching away saves what's waiting.
  useEffect(() => {
    const flush = () => {
      if (unsaved.current) writeSave(unsaved.current);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      // Leaving the editor for another step saves too, and only once.
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (unsaved.current) savePlan(unsaved.current);
    };
  }, [writeSave]);

  return { saveNow, saveFailed, savingNow, savedDoc };
}
