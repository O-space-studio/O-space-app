import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { FloorplanDraft } from "@/lib/schema";
import {
  inPlanVectorizerQueue,
  PYTHON_TIMEOUT_MS,
  RETRY_AFTER_SECONDS,
} from "./PlanVectorizerQueue";
import { UploadInput } from "../schema";

const exec = promisify(execFile);
const SCRIPT = path.join(
  process.cwd(),
  "src/features/plan-vectorizer/vectorize.py",
);

// Uploads wait in line so only a few are read at once. The limits are tuned in
// PlanVectorizerQueue.ts; a "busy" answer is a 503 that the editor quietly retries.

// POST /api/plans/vectorize, multipart with one `file`. Runs vectorize.py on it, so it needs a local
// Python with OpenCV (see the script's docstring); PLAN_VECTORIZER_PYTHON picks the interpreter.
// In production it only runs where that variable is set, which the Dockerfile does: the image
// carries its own Python. Anywhere else a production build has no Python to call.
export async function POST(request: Request) {
  if (
    process.env.NODE_ENV === "production" &&
    !process.env.PLAN_VECTORIZER_PYTHON
  ) {
    return new Response(null, { status: 404 });
  }
  // Turn an oversized upload away before it takes a place in line or is read.
  // The form's own fields add a little over the file's 20 MB limit.
  if (Number(request.headers.get("content-length")) > 21 * 1024 * 1024) {
    return Response.json(
      { error: "Upload a PNG or JPEG under 20 MB" },
      { status: 413 },
    );
  }
  // The upload is read only once its turn comes, so uploads waiting in line don't fill memory.
  const result = await inPlanVectorizerQueue(request.signal, () =>
    vectorize(request),
  );
  if (result === "busy") {
    return Response.json(
      {
        error:
          "Lots of floor plans are being read right now. Try again in a few seconds.",
      },
      { status: 503, headers: { "Retry-After": String(RETRY_AFTER_SECONDS) } },
    );
  }
  return result;
}

async function vectorize(request: Request) {
  const parsed = UploadInput.safeParse({
    file: (await request.formData()).get("file"),
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Upload a PNG or JPEG under 20 MB" },
      { status: 400 },
    );
  }
  const { file } = parsed.data;
  const dir = await mkdtemp(path.join(tmpdir(), "plan-vectorizer-"));
  try {
    const image = path.join(
      dir,
      file.type === "image/png" ? "in.png" : "in.jpg",
    );
    const out = path.join(dir, "out.json");
    await writeFile(image, Buffer.from(await file.arrayBuffer()));
    // signal: if the visitor leaves or cancels, stop Python and free the slot for the next in line.
    await exec(
      process.env.PLAN_VECTORIZER_PYTHON ?? "python",
      [SCRIPT, "--image", image, "--out", out],
      {
        timeout: PYTHON_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        signal: request.signal,
      },
    );
    return Response.json(
      FloorplanDraft.parse(JSON.parse(await readFile(out, "utf8"))),
    );
  } catch (err) {
    // vectorize.py exits with UNREADABLE (2) for a corrupt image or one over its MAX_PIXELS.
    if ((err as { code?: unknown }).code === 2) {
      return Response.json(
        {
          error:
            "Couldn't read that image. Try a PNG or JPEG of the plan under 25 megapixels.",
        },
        { status: 400 },
      );
    }
    // Setup problems (no Python or OpenCV) show here, not to the user.
    console.error("vectorize.py failed", err);
    return Response.json(
      { error: "Couldn't read that floor plan. Please try again." },
      { status: 500 },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
