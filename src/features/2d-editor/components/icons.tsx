import {
  Bed,
  BedDouble,
  DoorClosed,
  Flower2,
  LampDesk,
  Plug,
  RectangleHorizontal,
  Sofa,
  Usb,
  type LucideIcon,
} from "lucide-react";
import type { Furniture, Socket } from "@/lib/schema";

/** A low table seen from the side: a top on four legs. */
function CoffeeTable({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="9" width="18" height="4" rx="1" />
      <path d="M6 13v6M18 13v6" />
    </svg>
  );
}

export const FURNITURE_ICON: Record<
  Furniture["type"],
  LucideIcon | typeof CoffeeTable
> = {
  sofa: Sofa,
  rug: RectangleHorizontal,
  "coffee-table": CoffeeTable,
  plant: Flower2,
  "double-bed": BedDouble,
  "kids-bed": Bed,
  wardrobe: DoorClosed,
  desk: LampDesk,
};

export const SOCKET_ICON: Record<Socket["type"], LucideIcon> = {
  "3-pin": Plug,
  usb: Usb,
};
