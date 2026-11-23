"use client";

import type { Dispatch } from "react";
import type { Action } from "../state";
import type { Doc } from "../types";
import { ScaleStatus } from "./ScaleCard";
import { Section } from "./Section";
import { CeilingField } from "./SettingsCard";

/**
 * The Scale & height part of the editor: the scale and the ceiling height
 * together, at the top of the panel, with what's still missing marked once
 * Next is pressed.
 */
export function SizeCard({
  doc,
  dispatch,
  onSetScale,
  scaleIssue,
  ceilingIssue,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  onSetScale: () => void;
  scaleIssue?: string | null;
  ceilingIssue?: string | null;
}) {
  return (
    <Section
      title="Scale & ceiling height"
      description="Real sizes for the 3D view and your price."
      className="rounded-lg bg-muted p-4"
    >
      <ScaleStatus doc={doc} onSetScale={onSetScale} issue={scaleIssue} />
      <CeilingField doc={doc} dispatch={dispatch} issue={ceilingIssue} />
    </Section>
  );
}
