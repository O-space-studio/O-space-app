import type { Metadata } from "next";
import { Editor2D } from "@/features/2d-editor/components/Editor2D";
import { JourneyBill } from "../JourneyBill";

export const metadata: Metadata = {
  title: "2D editor · Spatial Studio",
};

export default function EditorPage() {
  return (
    <>
      <Editor2D />
      <JourneyBill />
    </>
  );
}
