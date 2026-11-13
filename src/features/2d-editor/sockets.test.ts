// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/sockets.test.ts
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import { docFromLayout, docToLayout, initialState, reducer } from "./state";

const socket = {
  type: "usb",
  x: 10,
  y: 20,
  facing: "south",
  heightM: 0.3,
} as const;

// Plans saved before sockets existed still open, with none.
const old = Layout.parse({
  version: 3,
  scale: null,
  ceilingHeightM: null,
  nodes: [],
  walls: [],
  openings: [],
});
assert.deepEqual(old.sockets, []);

// Placing gives each socket its own id; removing takes only that one.
let state = { ...initialState, doc: docFromLayout(old) };
state = reducer(state, { type: "place-socket", socket });
state = reducer(state, {
  type: "place-socket",
  socket: { ...socket, type: "3-pin" },
});
const ids = state.doc.sockets!.map((s) => s.id);
assert.equal(new Set(ids).size, 2);

// They survive being saved and reopened (the buy step reads the saved plan).
const saved = docToLayout(state.doc);
assert.deepEqual(saved.sockets, state.doc.sockets);

state = reducer(state, { type: "delete-socket", id: ids[0] });
assert.deepEqual(
  state.doc.sockets!.map((s) => s.id),
  [ids[1]],
);

// A socket can't be below the floor or have an unknown kind.
for (const bad of [{ heightM: -1 }, { type: "plug" }]) {
  assert.ok(
    !Layout.safeParse({ ...old, sockets: [{ id: "s1", ...socket, ...bad }] })
      .success,
  );
}
console.log("sockets: ok");
