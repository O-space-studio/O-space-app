"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/** Whether this is a Mac, for showing ⌘ rather than Ctrl. False on the server. */
export function useIsMac() {
  return useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

/** The undo and redo shortcuts, written the way this computer shows them. */
export function useUndoKeys() {
  const mac = useIsMac();
  return mac
    ? { undo: "⌘Z", redo: "⇧⌘Z" }
    : { undo: "Ctrl Z", redo: "Ctrl ⇧ Z" };
}
