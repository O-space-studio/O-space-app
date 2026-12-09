import { notFound } from "next/navigation";
import { SceneRecorder } from "@/features/landing/components/SceneRecorder";
import { RecorderParams } from "@/features/landing/schema";

/** Dev-only tool for recording the landing video. See docs/landing-video.md. */
export default async function RecordLanding({
  searchParams,
}: PageProps<"/dev/record-landing">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { clip, theme, w, h } = RecorderParams.parse(await searchParams);
  return <SceneRecorder clip={clip} theme={theme} width={w} height={h} />;
}
