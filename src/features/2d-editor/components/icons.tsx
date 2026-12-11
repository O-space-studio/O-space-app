import {
  Archive,
  Armchair,
  Bath,
  Bed,
  BedDouble,
  BedSingle,
  Columns2,
  CookingPot,
  Droplet,
  DoorClosed,
  Flower2,
  FolderArchive,
  Lamp,
  LampFloor,
  Library,
  Martini,
  RectangleHorizontal,
  Refrigerator,
  ShowerHead,
  Sofa,
  Toilet,
  Tv,
  Utensils,
  UtensilsCrossed,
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

/** A desk and its chair, from the side: a table top on legs, a seat and back beside it. */
function DeskChair({ className }: { className?: string }) {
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
      <path d="M2 8h12M4 8v11M12 8v11" />
      <path d="M21 6v8M16 14h5M17 14v5M21 14v5" />
    </svg>
  );
}

export const FURNITURE_ICON: Record<
  Furniture["type"],
  LucideIcon | typeof CoffeeTable | typeof DeskChair
> = {
  sofa: Sofa,
  rug: RectangleHorizontal,
  "coffee-table": CoffeeTable,
  plant: Flower2,
  "double-bed": BedDouble,
  "kids-bed": Bed,
  wardrobe: DoorClosed,
  desk: DeskChair,
  armchair: Armchair,
  "tv-console": Tv,
  sideboard: Columns2,
  "floor-lamp": LampFloor,
  bookshelf: Library,
  "dining-table": UtensilsCrossed,
  "bar-stools": Martini,
  "bedside-table": Lamp,
  dresser: Archive,
  "single-bed": BedSingle,
  "filing-cabinet": FolderArchive,
  toilet: Toilet,
  vanity: Droplet,
  shower: ShowerHead,
  bathtub: Bath,
  "kitchen-counter": Utensils,
  stove: CookingPot,
  fridge: Refrigerator,
};

type SvgProps = React.ComponentProps<"svg">;

/** The round O.space outlet, seen face on, with its sockets drawn in `children`. */
function Outlet({ children, ...props }: SvgProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="10.5" fill="currentColor" opacity="0.18" />
      <circle
        cx="12"
        cy="12"
        r="10.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <g fill="currentColor">{children}</g>
    </svg>
  );
}

/** UK 3-pin, 13A: earth slot on top, live and neutral below. */
function ThreePinOutlet(props: SvgProps) {
  return (
    <Outlet {...props}>
      <rect x="10.75" y="5.5" width="2.5" height="5" rx="0.5" />
      <rect x="6" y="13.5" width="4" height="2.5" rx="0.5" />
      <rect x="14" y="13.5" width="4" height="2.5" rx="0.5" />
    </Outlet>
  );
}

/** USB A+C: a USB-A port above a USB-C port. */
function UsbOutlet(props: SvgProps) {
  return (
    <Outlet {...props}>
      <rect x="8.5" y="7.5" width="7" height="3.5" rx="0.5" />
      <rect x="9.5" y="13.5" width="5" height="2.25" rx="1.1" />
    </Outlet>
  );
}

export const SOCKET_ICON: Record<
  Socket["type"],
  (props: SvgProps) => React.JSX.Element
> = {
  "3-pin": ThreePinOutlet,
  usb: UsbOutlet,
};
