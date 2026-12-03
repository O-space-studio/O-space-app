import type { Metadata } from "next";
import { BuyFlow } from "./BuyFlow";
import { JourneyBill } from "../JourneyBill";

export const metadata: Metadata = {
  title: "Your price · O.space",
  description:
    "The price of your O.space walls, finishes and power outlets, then check out.",
};

export default function Buy() {
  return (
    <>
      <BuyFlow />
      <JourneyBill />
    </>
  );
}
