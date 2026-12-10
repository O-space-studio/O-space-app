/**
 * The surface of everything that floats over the plan or 3D view (the side
 * panel, toolbar, pills, legend and zoom): frosted, with a faint light rim
 * and a soft shadow instead of a drawn outline. `--panel-opacity` (in
 * `globals.css`) sets how solid it is.
 */
export const GLASS =
  "border border-card/75 bg-background/(--panel-opacity) backdrop-blur-[20px] shadow-[inset_0_1px_0_color-mix(in_oklab,var(--card)_80%,transparent),0_12px_32px_color-mix(in_oklab,var(--foreground)_8%,transparent)]";
