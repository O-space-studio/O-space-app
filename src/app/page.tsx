import { Button } from "@/lib/ui/button";
import { Slider } from "@/lib/ui/slider";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Spatial Studio</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        Describe your space in plain language and get an editable floor plan.
        Coming soon.
      </p>

      <Button>Import works</Button>
      <Button variant="outline">Outline variant</Button>

      <Slider defaultValue={[50]} max={100} step={1} className="w-64" />
    </main>
  );
}
