import type { Metadata } from "next";
import { BuyFlow } from "./BuyFlow";

export const metadata: Metadata = {
  title: "Your price · O.space",
};

export default function Buy() {
  return <BuyFlow />;
}
