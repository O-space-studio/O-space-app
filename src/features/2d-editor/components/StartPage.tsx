"use client";

import { ChevronRight, LoaderCircle, Upload } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { Button } from "@/lib/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/lib/ui/card";
import { ISSUE_RING, IssueNote } from "@/lib/ui/step-nav";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/lib/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { cn } from "@/lib/utils";
import { TEMPLATES, type Template, type TemplateKind } from "../templates";

/** The kinds of plan the reader can read. */
const READABLE = ["image/png", "image/jpeg"];

const TABS: { kind: TemplateKind; label: string; tip?: string }[] = [
  { kind: "default", label: "Standard" },
  {
    kind: "white",
    label: "White flat",
    tip: "A white flat is handed over by HDB with most bedroom walls left out, so you choose where the rooms go.",
  },
];

/** The most templates in one tab, so every tab is as tall as the fullest. */
const MOST = Math.max(
  ...TABS.map(({ kind }) => TEMPLATES.filter((t) => t.kind === kind).length),
);

/**
 * The Plan part of the editor: upload a floor plan, or start from an HDB
 * flat template. A blank plan is a quiet link under the upload.
 */
export function StartPage({
  reading,
  onBrowse,
  onFile,
  onPick,
  onBlank,
  onOpenProject,
  onNotice,
  issue,
}: {
  /** A floor plan is being read. */
  reading: boolean;
  /** Choose a plan with the file picker. */
  onBrowse: () => void;
  /** A plan was dropped on the page. */
  onFile: (file: File) => void;
  onPick: (template: Template) => void;
  onBlank: () => void;
  /** Open a project file someone exported. */
  onOpenProject: () => void;
  onNotice: (message: string) => void;
  /** Nothing picked yet, and Next was pressed. */
  issue?: string | null;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      id="start-options"
      tabIndex={-1}
      className={cn(
        "pointer-events-auto grid max-h-full w-full max-w-5xl gap-4 overflow-y-auto rounded-xl outline-none md:grid-cols-2",
        issue && ISSUE_RING,
      )}
    >
      <Card>
        <CardHeader>
          <CardTitle>Upload your floor plan</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const file = e.dataTransfer.files[0];
              if (!file) return;
              if (READABLE.includes(file.type)) onFile(file);
              else onNotice("That file can't be read. Use a JPG or PNG.");
            }}
            className={cn(
              "flex min-h-72 flex-1 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-muted/50 p-6 text-center transition-colors",
              over && "border-primary bg-muted",
            )}
          >
            <span className="flex size-11 items-center justify-center rounded-full border bg-card">
              {reading ? (
                <LoaderCircle className="size-5 animate-spin" />
              ) : (
                <Upload className="size-5" />
              )}
            </span>
            <p className="text-sm font-medium">
              {reading
                ? "Reading your floor plan…"
                : "Drag and drop your floor plan here"}
            </p>
            {!reading && (
              <>
                <span className="text-sm text-muted-foreground">or</span>
                <Button variant="outline" onClick={onBrowse}>
                  Browse files
                </Button>
                <span className="text-sm text-muted-foreground">
                  JPG or PNG
                </span>
              </>
            )}
          </div>
          <Button
            variant="link"
            className="self-start px-0 text-muted-foreground"
            onClick={onBlank}
          >
            Start with a blank plan instead
          </Button>
          <Button
            variant="link"
            className="-mt-3 self-start px-0 text-muted-foreground"
            onClick={onOpenProject}
          >
            Open a project file someone shared
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Start from a template</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="default" className="gap-3">
            <TabsList>
              {TABS.map((tab) =>
                tab.tip ? (
                  <Tooltip key={tab.kind}>
                    <TooltipTrigger
                      render={<TabsTrigger value={tab.kind} className="px-3" />}
                    >
                      {tab.label}
                    </TooltipTrigger>
                    <TooltipContent className="max-w-60">
                      {tab.tip}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  <TabsTrigger key={tab.kind} value={tab.kind} className="px-3">
                    {tab.label}
                  </TabsTrigger>
                ),
              )}
            </TabsList>
            {TABS.map((tab) => (
              <TabsContent
                key={tab.kind}
                value={tab.kind}
                className="flex flex-col gap-3"
              >
                <div className="grid grid-cols-2 gap-3">
                  {TEMPLATES.filter((t) => t.kind === tab.kind).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPick(t)}
                      className="group flex flex-col overflow-hidden rounded-xl border bg-muted/40 text-left transition-[border-color,box-shadow] outline-none hover:border-primary/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="relative block aspect-4/3 bg-card">
                        <Image
                          src={t.image}
                          alt=""
                          fill
                          sizes="(max-width: 768px) 45vw, 240px"
                          className="object-contain p-3"
                        />
                      </span>
                      <span className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                        <span>
                          {t.rooms}-room flat
                          <span className="ml-1.5 text-sm text-muted-foreground">
                            {t.areaM2} m²
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </button>
                  ))}
                  {/* Empty places, so a shorter tab keeps the same height. */}
                  {Array.from(
                    {
                      length:
                        MOST -
                        TEMPLATES.filter((t) => t.kind === tab.kind).length,
                    },
                    (_, i) => (
                      <span
                        key={`empty-${i}`}
                        aria-hidden="true"
                        className="invisible flex flex-col rounded-xl border"
                      >
                        <span className="block aspect-4/3" />
                        <span className="px-3 py-2.5 text-sm">&nbsp;</span>
                      </span>
                    ),
                  )}
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>
      </Card>

      {issue && <IssueNote className="md:col-span-2">{issue}</IssueNote>}
    </div>
  );
}
