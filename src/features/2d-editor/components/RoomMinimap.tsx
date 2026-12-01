"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { cn } from "@/lib/utils";
import { roomAtFloor, type Rooms } from "../rooms";

/** The map's size on screen, px, and its margin around the plan. */
const W = 200;
const H = 148;
const PAD = 12;

/** Room colours on the dark map: a room, one under the pointer, the one picked. */
const FILL = "#8b8a84";
const HOVER = "#a3a29b";
const PICKED = "#7b9460";

/**
 * The plan from above, each room drawn as the floor it really covers, so
 * walls show as the gaps between rooms. Point at a room to see its full name;
 * click it, or its name, to fly the camera there. North is up.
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(-1);
  const k = Math.min((W - PAD * 2) / size[0], (H - PAD * 2) / size[1]);
  const ox = (W - size[0] * k) / 2;
  const oy = (H - size[1] * k) / 2;
  /** A point on the 3D floor, metres, on the map, px. */
  const toMap = (x: number, y: number) => ({
    x: ox + (x + size[0] / 2) * k,
    y: oy + (y + size[1] / 2) * k,
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = W * dpr;
    el.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const { nx, minX, minZ, cell } = found.grid;
    const px = cell * k;
    found.rooms.forEach((r, i) => {
      ctx.fillStyle = i === room ? PICKED : i === hover ? HOVER : FILL;
      for (const c of r.cells) {
        const ci = c % nx;
        const at = {
          x: ox + (minX + ci * cell + size[0] / 2) * k,
          y: oy + (minZ + ((c - ci) / nx) * cell + size[1] / 2) * k,
        };
        // A hair over a cell, so neighbouring cells don't leave seams.
        ctx.fillRect(at.x, at.y, px + 0.5, px + 0.5);
      }
    });
  }, [found, size, room, hover, k, ox, oy]);

  /** Where each room's name goes: its floor cell nearest its middle. */
  const labels = useMemo(() => {
    const { nx, minX, minZ, cell } = found.grid;
    return found.rooms.map((r) => {
      let best = { x: r.centre.x, y: r.centre.y };
      let near = Infinity;
      for (const c of r.cells) {
        const ci = c % nx;
        const x = minX + (ci + 0.5) * cell;
        const y = minZ + ((c - ci) / nx + 0.5) * cell;
        const d = (x - r.centre.x) ** 2 + (y - r.centre.y) ** 2;
        if (d < near) [near, best] = [d, { x, y }];
      }
      return best;
    });
  }, [found]);

  /** The room under the pointer, or -1. */
  const roomAt = (e: MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left - ox) / k - size[0] / 2;
    const y = (e.clientY - box.top - oy) / k - size[1] / 2;
    return roomAtFloor(found, { x, y });
  };

  return (
    <div
      className="absolute bottom-4 left-4 overflow-hidden rounded-xl bg-[#1b1b19] shadow-md"
      style={{ width: W, height: H }}
      role="group"
      aria-label="Rooms"
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={cn(
          "absolute inset-0 size-full",
          hover >= 0 && "cursor-pointer",
        )}
        onPointerMove={(e) => setHover(roomAt(e))}
        onPointerLeave={() => setHover(-1)}
        onClick={(e) => {
          const r = roomAt(e);
          if (r >= 0) onRoom(r);
        }}
      />
      <span className="pointer-events-none absolute top-1 left-1.5 text-[11px] font-medium text-white">
        N
      </span>
      {found.rooms.map((r, i) => {
        const at = toMap(labels[i].x, labels[i].y);
        // As wide as the room, so a name doesn't spill over its neighbours.
        const wide = (r.bounds.maxX - r.bounds.minX) * k;
        return (
          // Open while the pointer is on the name or anywhere in the room, so
          // a name cut short can still be read in full.
          <Tooltip
            key={i}
            open={hover === i}
            onOpenChange={(open) =>
              setHover((h) => (open ? i : h === i ? -1 : h))
            }
            // Lets the pointer through to the map underneath, so a tip over a
            // neighbouring room doesn't flicker or block it.
            disableHoverablePopup
          >
            <TooltipTrigger
              type="button"
              aria-pressed={room === i}
              onClick={() => onRoom(i)}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(-1)}
              className="absolute max-w-(--name-w) -translate-x-1/2 -translate-y-1/2 truncate rounded-[2px] px-0.5 text-[11px] leading-tight font-medium text-[#1b1b19] outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={
                {
                  left: at.x,
                  top: at.y,
                  "--name-w": `${Math.max(16, wide - 4)}px`,
                } as CSSProperties
              }
            >
              {r.name}
            </TooltipTrigger>
            <TooltipContent side="top">{r.name}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
