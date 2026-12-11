"use client";

import { useEffect } from "react";

/** `?bg=flat` swaps the canvas gradients for the flat page colour, to compare. */
export function useFlatCanvas() {
  useEffect(() => {
    const flat = new URLSearchParams(location.search).get("bg") === "flat";
    document.documentElement.toggleAttribute("data-bg-flat", flat);
    return () => document.documentElement.removeAttribute("data-bg-flat");
  }, []);
}
