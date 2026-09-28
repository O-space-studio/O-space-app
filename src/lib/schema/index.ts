import { z } from "zod";

export const Point = z.object({ x: z.number(), y: z.number() });

export const Room = z.object({
  id: z.string(),
  name: z.string(),
  polygon: z.array(Point).min(3), // floor outline, in metres
});

export const Layout = z.object({
  version: z.literal(1),
  rooms: z.array(Room),
});

export type Layout = z.infer<typeof Layout>;
