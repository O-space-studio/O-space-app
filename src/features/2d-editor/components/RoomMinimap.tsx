"use client";

import { cn } from "@/lib/utils";
import type { Rooms } from "../rooms";

/**
 * The plan from above, one tile per room. Click a room to fly the camera
 * there. North is up.
 */
export function RoomMinimap({
  found,
  size,
  room,
  onRoom,
}: {
  found: Rooms;
  /** The plan's extent on the 3D floor, metres (east–west, north–south). */
  size: [number, number];
  room: number;
  onRoom: (room: number) => void;
}) {
  const W = 148;
  const H = 108;
  const pad = 14;
  const k = Math.min((W - pad * 2) / size[0], (H - pad * 2) / size[1]);
  const [ox, oy] = [(W - size[0] * k) / 2, (H - size[1] * k) / 2];
  return (
    <div
      className="absolute bottom-4 left-4 rounded-xl bg-[#1b1b19] p-0 shadow-md"
      style={{ width: W, height: H }}
      role="group"
      aria-label="Rooms"
    >
      <span className="absolute top-1 left-1.5 text-[9px] font-medium text-white">
        N
      </span>
      {found.rooms.map((r, i) => (
        <button
          key={r.name}
          type="button"
          title={r.name}
          aria-label={r.name}
          aria-pressed={room === i}
          onClick={() => onRoom(i)}
          className={cn(
            "absolute flex items-start rounded-[2px] p-[3px] text-left text-[9px] leading-none font-medium text-[#1b1b19]",
            room === i ? "bg-[#7b9460]" : "bg-[#8b8a84] hover:bg-[#a3a29b]",
          )}
          style={{
            left: ox + (r.bounds.minX + size[0] / 2) * k,
            top: oy + (r.bounds.minY + size[1] / 2) * k,
            width: (r.bounds.maxX - r.bounds.minX) * k - 2,
            height: (r.bounds.maxY - r.bounds.minY) * k - 2,
          }}
        >
          <span className="truncate">{r.name.replace("Room ", "")}</span>
        </button>
      ))}
    </div>
  );
}
