// Run from the repo root:
// npm test -- photo
import assert from "node:assert/strict";
import { LOOKS } from "@/lib/looks";
import { MAX_PHOTO_CHARS, PhotoRequest, photoPrompt } from "./photo";
import { materialById } from "./schema";

const shot = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const look = LOOKS[0];
const ok = {
  shot,
  finishes: [look.main, look.main, "nope"],
  lighting: "night",
};

// A JPEG data URL, the look's finishes and a time of day: taken.
const req = PhotoRequest.parse(ok);

// Anything else is refused before it reaches the AI.
for (const bad of [
  { ...ok, shot: "data:image/png;base64,iVBORw0KGgo=" }, // not a JPEG
  { ...ok, shot: "data:image/jpeg;base64,<script>" }, // not base64
  { ...ok, shot: shot + "A".repeat(MAX_PHOTO_CHARS) }, // too big to send
  { ...ok, lighting: "noon" },
  { ...ok, finishes: Array(21).fill(look.main) },
]) {
  assert.ok(
    !PhotoRequest.safeParse(bad).success,
    JSON.stringify(bad).slice(0, 80),
  );
}

// The prompt names each real finish once, skips unknown ids, and asks for
// the same room at the chosen time of day.
const prompt = photoPrompt(req);
const name = materialById.get(look.main)!.name;
assert.equal(prompt.split(name).length - 1, 1);
assert.ok(!prompt.includes("nope"));
assert.match(prompt, /night/);
assert.match(prompt, /Add nothing and take nothing away/);
assert.match(prompt, /Do not restyle, replace or remove any furniture/);
assert.match(prompt, /Do not add any object that is not in the render/);
// No finishes on the walls yet: no line about them.
assert.ok(!photoPrompt({ ...req, finishes: [] }).includes("O.space finishes"));

console.log("photo: all checks passed");
