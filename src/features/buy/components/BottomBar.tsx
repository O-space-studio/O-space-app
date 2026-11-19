import type { ReactNode } from "react";

/** The floating bar of back and next buttons along the bottom of a step. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-10 mx-auto flex max-w-[1100px] items-center justify-between gap-3 rounded-full border bg-card p-2.5 shadow-lg">
      {children}
    </div>
  );
}
