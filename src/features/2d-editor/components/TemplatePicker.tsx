"use client";

import { ArrowLeft } from "lucide-react";
import Image from "next/image";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/lib/ui/tabs";
import { TEMPLATES, type Template, type TemplateKind } from "../templates";

const TABS: { kind: TemplateKind; label: string; note: string }[] = [
  {
    kind: "default",
    label: "Default",
    note: "Laid out as built, with the bedroom walls in place.",
  },
  {
    kind: "white",
    label: "White flat",
    note: "Most bedroom walls are left out, so you can place your own.",
  },
];

/** The HDB flat templates, in a tab for each kind of flat. */
export function TemplatePicker({
  onPick,
  onBack,
}: {
  onPick: (template: Template) => void;
  onBack: () => void;
}) {
  return (
    <Card className="pointer-events-auto max-h-full w-full max-w-xl overflow-y-auto">
      <CardHeader>
        <CardTitle>Start with a template</CardTitle>
        <CardDescription>
          Each plan is to scale and ready to use. Add your partition walls, then
          go on to the style quiz.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Tabs defaultValue="default" className="gap-3">
          <TabsList>
            {TABS.map((tab) => (
              <TabsTrigger key={tab.kind} value={tab.kind} className="px-3">
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {TABS.map((tab) => (
            <TabsContent
              key={tab.kind}
              value={tab.kind}
              className="flex flex-col gap-3"
            >
              <p className="text-xs text-muted-foreground">{tab.note}</p>
              <div className="grid grid-cols-2 gap-3">
                {TEMPLATES.filter((t) => t.kind === tab.kind).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onPick(t)}
                    className="flex flex-col overflow-hidden rounded-xl border bg-background/60 text-left transition-[border-color,box-shadow] duration-300 outline-none hover:border-primary/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="relative block aspect-3/2 border-b">
                      <Image
                        src={t.image}
                        alt=""
                        fill
                        sizes="(max-width: 640px) 45vw, 260px"
                        className="object-contain p-2"
                      />
                    </span>
                    <span className="flex items-baseline justify-between gap-2 px-3 py-2">
                      <span className="text-sm font-medium">
                        {t.rooms}-room
                      </span>
                      <span className="text-xs text-muted-foreground">
                        about {t.areaM2} m²
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </TabsContent>
          ))}
        </Tabs>
        <Button variant="ghost" className="self-start" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
      </CardContent>
    </Card>
  );
}
