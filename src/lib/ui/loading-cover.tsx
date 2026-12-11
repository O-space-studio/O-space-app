"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { FADE_MS, PageLoading } from "./page-loading";

/**
 * A full-screen cover for work that freezes the page: moving to another page,
 * or a big re-render like opening the 3D view. The heavy work blocks the
 * browser from painting, so the cover is painted first, then the work runs.
 */
let visible = false;
/** Up at once, no delay: work is about to freeze the page. */
let urgent = false;
/** Pages and views still loading, from `useLoadingCover`. */
let holds = 0;
let failsafe: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setVisible(on: boolean) {
  if (!on) urgent = false;
  if (on === visible) return;
  visible = on;
  clearTimeout(failsafe);
  // shortcut: a navigation that never lands (offline, error) hides the cover
  // after 10s; replace with real error handling if that ever happens.
  if (on) failsafe = setTimeout(() => setVisible(false), 10_000);
  for (const listener of listeners) listener();
}

const isUrgent = () => urgent;
const isOn = () => visible || holds > 0;

/** Keep the cover up while `active`: for a page or view still loading. */
export function useLoadingCover(active: boolean) {
  useEffect(() => {
    if (!active) return;
    holds++;
    for (const listener of listeners) listener();
    return () => {
      holds--;
      for (const listener of listeners) listener();
    };
  }, [active]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Show the cover until the next page has rendered. Call before `router.push`. */
export function coverNavigation() {
  flushSync(() => setVisible(true));
}

/** Lift the cover, for a link click that stays on the page after all. */
export function cancelCover() {
  setVisible(false);
}

/**
 * Run `fn` behind the cover: fade the cover in at once, run `fn` once it's
 * up, and lift the cover once the frame after its render has painted.
 */
export function withCover(fn: () => void) {
  urgent = true;
  flushSync(() => setVisible(true));
  // A frozen page can't animate the fade, so the work waits for it to end.
  setTimeout(() => {
    fn();
    // A frame can't start until the work's render has committed.
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(false)));
  }, FADE_MS);
}

/** The cover itself, once in the root layout. */
export function LoadingCover() {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  const now = useSyncExternalStore(subscribe, isUrgent, () => false);
  const pathname = usePathname();

  // Clicking a link to another page covers the screen until it renders.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target === "_blank") return;
      const url = new URL(a.href);
      if (url.origin !== location.origin || url.pathname === location.pathname)
        return;
      setVisible(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // The new page has rendered.
  useEffect(() => setVisible(false), [pathname]);

  return <PageLoading show={on} delayed={!now} />;
}
