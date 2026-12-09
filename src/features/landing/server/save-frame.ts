import "server-only";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FrameInput } from "../schema";

/** Gitignored; docs/landing-video.md encodes from here. */
const FRAMES = path.join(process.cwd(), ".landing-frames");
const MAX_BYTES = 64 * 1024 * 1024;

// POST /api/dev/landing-frames?name=overview-light-wide&index=0, body: one PNG.
// Dev-only: saves frames from /dev/record-landing. Frame 0 clears the clip's old frames.
export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return new Response(null, { status: 404 });
  }
  const url = new URL(request.url);
  const parsed = FrameInput.safeParse({
    name: url.searchParams.get("name") ?? undefined,
    index: url.searchParams.get("index") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "Bad frame name or index" }, { status: 400 });
  }
  const png = Buffer.from(await request.arrayBuffer());
  if (png.length === 0 || png.length > MAX_BYTES) {
    return Response.json(
      { error: "Empty or oversized frame" },
      { status: 400 },
    );
  }
  const { name, index } = parsed.data;
  const dir = path.join(FRAMES, name);
  if (index === 0) await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, `frame_${String(index).padStart(5, "0")}.png`),
    png,
  );
  return new Response(null, { status: 204 });
}
