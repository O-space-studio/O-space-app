"use client";

import type { Dispatch } from "react";
import { Card, CardContent } from "@/lib/ui/card";
import type { Action, EditorState } from "../state";
import type { Ruler, Selection, Settings, Tool } from "../types";
import { ReviewCard } from "./ReviewCard";
import { ScaleCard } from "./ScaleCard";
import { SelectionCard } from "./SelectionCard";
import { SettingsCard } from "./SettingsCard";

export function SidePanel({
  state,
  dispatch,
  tool,
  settings,
  selection,
  ruler,
  onTool,
  onSettings,
  onSelect,
  onRuler,
}: {
  state: EditorState;
  dispatch: Dispatch<Action>;
  tool: Tool;
  settings: Settings;
  selection: Selection;
  ruler: Ruler | null;
  onTool: (tool: Tool) => void;
  onSettings: (change: Partial<Settings>) => void;
  onSelect: (selection: Selection) => void;
  onRuler: (ruler: Ruler | null) => void;
}) {
  const { doc, phase } = state;

  if (phase === "empty") {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          Load a sample or open a file from the File menu to begin.
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {phase === "review" && (
        <ReviewCard
          doc={doc}
          warnings={state.warnings}
          selection={selection}
          onSelect={onSelect}
          onConfirm={() => {
            dispatch({ type: "confirm" });
            onSelect(null);
          }}
        />
      )}
      <ScaleCard
        doc={doc}
        tool={tool}
        ruler={ruler}
        dispatch={dispatch}
        onTool={onTool}
        onRuler={onRuler}
      />
      <SelectionCard
        doc={doc}
        phase={phase}
        selection={selection}
        dispatch={dispatch}
        onSelect={onSelect}
      />
      <SettingsCard
        doc={doc}
        settings={settings}
        onSettings={onSettings}
        dispatch={dispatch}
      />
    </>
  );
}
