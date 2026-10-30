import type { Metadata } from "next";
import { LandingPage } from "@/features/landing/components/LandingPage";

export const metadata: Metadata = {
  title: "O.space · Spaces that evolve with you",
  description:
    "Solidity of a real room without the commitment of a drywall. Plan walls that move as your life changes.",
};

export default function Home() {
  return <LandingPage />;
}
