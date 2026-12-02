import type { Metadata } from "next";
import { QuizPage } from "@/features/quiz/components/QuizPage";
import { JourneyBill } from "../JourneyBill";

export const metadata: Metadata = {
  title: "Find your look · O.space",
  description:
    "Three quick questions to a starting look of real O.space finishes, then your flat in 3D.",
};

export default function Quiz() {
  return (
    <>
      <QuizPage />
      <JourneyBill />
    </>
  );
}
