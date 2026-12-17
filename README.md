# Spatial Studio

AI-assisted home design for everyone. Describe your space in plain language and get an editable floor plan you can refine yourself.

> Add a screenshot or GIF here once there's UI to show.

## Stack

| Layer      | Choice                                                                            |
| ---------- | --------------------------------------------------------------------------------- |
| Language   | TypeScript, end to end                                                            |
| Framework  | Next.js (App Router): pages, API routes and server actions in one project         |
| UI         | Tailwind CSS + shadcn/ui components (in `src/lib/ui`), next-themes for light/dark |
| Validation | zod: every API input and every LLM output is parsed against a schema              |
| LLM        | Called server-side only, through a single wrapper in `src/lib/llm`                |
| Tooling    | ESLint, Prettier, Husky + lint-staged, GitHub Actions CI                          |

A separate Python service may be added later (under `services/`) if we need ML or geometry tooling that only exists in Python.

## Architecture

We build by **feature, not by layer**. Whoever builds a feature owns it end to end: UI, server code and LLM integration.

```mermaid
flowchart LR
  subgraph Browser
    UI["Feature UI<br/>features/*/components"]
  end
  subgraph Server["Next.js server"]
    H["Feature server code<br/>features/*/server"]
    LLM["lib/llm<br/>keys · limits · output validation"]
    DB["lib/db"]
  end
  S[("lib/schema<br/>shared layout model")]
  P(["LLM provider"])

  UI -- "request (zod-validated)" --> H
  H --> LLM --> P
  H --> DB
  UI -.-> S
  H -.-> S
  LLM -.-> S
```

### Folder layout

```
src/
├── app/                      # Next.js routes: thin, only wire features together
├── features/
│   └── <feature-name>/
│       ├── components/       # UI for this feature
│       ├── server/           # API handlers / server actions for this feature
│       ├── schema.ts         # zod schemas for this feature's inputs and outputs
│       └── *.test.ts
└── lib/                      # Shared core: changes here affect every feature
    ├── schema/               # The layout model: walls, openings, surfaces, finishes
    ├── llm/                  # The ONLY place that talks to the LLM provider
    ├── db/                   # Database access
    ├── ui/                   # shadcn/ui components (Button, Slider…) + ThemeProvider
    └── utils.ts              # cn() helper for merging Tailwind classes
```

### Where does my code go?

| I want to…                                         | Put it in                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| Build a screen, button, form, canvas…              | `src/features/<feature>/components/`                                            |
| Use a basic UI component (button, slider, dialog…) | Import from `@/lib/ui/<name>`. Missing one? `npx shadcn@latest add <name>`      |
| Run code on the server (save data, call the LLM)   | `src/features/<feature>/server/`                                                |
| Describe the shape of my feature's inputs/outputs  | `src/features/<feature>/schema.ts`                                              |
| Add a new page/URL (e.g. `/editor`)                | `src/app/editor/page.tsx`, which just renders your feature's component          |
| Change what a room/wall/layout _is_                | `src/lib/schema/`: shared, needs a tech lead's review                           |
| Call the LLM                                       | Import `generateStructured` from `@/lib/llm`. Don't touch the provider directly |
| Use something from another feature                 | Ask first. If two features need it, it probably belongs in `src/lib/`           |
| Add an image, icon or other static file            | `public/`, served from the site root (`public/logo.svg` → `/logo.svg`)          |
| Write docs longer than a README section            | `docs/`                                                                         |
| Add a new package                                  | `npm i <package>`, then commit both `package.json` and `package-lock.json`      |

**Almost all day-to-day work happens in `src/`.** Outside it, the root folder holds config files that tools require to be there (`package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.github/` etc.). Only change those on purpose, in their own PR, and expect a tech lead to review. Don't add new files to the root unless a tool requires them there.

Feature folder names are short and kebab-case, matching the `feature:` label on the board, e.g. `src/features/room-editor/` ↔ `feature:room-editor`. `@/` is a shortcut for `src/`, so `@/lib/llm` means `src/lib/llm`.

### The shared starter files in `src/lib`

The logic folders in `src/lib` (`schema`, `llm`, `db`) each have an `index.ts`. That's the file you get when you `import ... from "@/lib/<folder>"`, so it's the folder's public "front door". Right now there are two:

**`src/lib/schema/index.ts`: the layout model.** It uses [zod](https://zod.dev) to describe the data the whole app agrees on, from two files:

- **`layout.ts`: the `Layout`** the 2D editor loads, edits and saves (version 3).
  - Each wall is a centreline between two `nodes` plus a `thickness`, and every wall runs north–south or east–west. The faces of a wall, and the corners where faces meet, aren't stored: they're computed from the walls (see `src/features/2d-editor/faces.ts`).
  - A wall may have a `kind` (structural, non-structural or gable end) when the floor plan it was read from says.
  - Coordinates are drawing units (pixels of the uploaded plan). `scale` converts them to metres and records which wall surface it was measured on.
  - Doors and windows are `openings` on a wall.
  - Finishes live on `surfaces`: straight stretches of wall face, identified by their coordinates and the compass direction they face (north is the top of the drawing), so they survive walls being split.
  - Rooms aren't stored.
- **`draft.ts`: the `FloorplanDraft`** a floor plan reader produces for the user to review: the same geometry plus confidence scores. `confirmDraft()` turns it into a `Layout`.

`samples/` has an example of each. A zod schema does two jobs at once:

- **A TypeScript type** for your editor and the type checker: `type Layout = z.infer<typeof Layout>`.
- **A runtime check:** `Layout.parse(data)` throws if `data` doesn't have that shape. This matters because TypeScript types disappear when the code runs, so they can't protect you from a bad request or a confused LLM. `parse()` can.

Since every feature depends on it, changes need a tech lead's review.

**`src/lib/llm/index.ts`: the one door to the LLM.** It exports `generateStructured({ prompt, schema })`: you give it a prompt and a zod schema, and it gives you back data guaranteed to match that schema (or throws). It:

- starts with `import "server-only"`, so if anyone imports it into browser code the build fails instead of leaking the API key;
- reads the key from `LLM_API_KEY` (set in `.env.local`, never committed);
- runs `schema.parse()` on the model's answer, so malformed output never reaches your feature.

For images it also exports `generateImage({ prompt, image })`, which edits `image` (or makes a new one) and returns a JPEG or PNG as base64, or throws. Its model is `LLM_IMAGE_MODEL`, by default `gemini-nano-banana-3`.

The actual provider call is a `TODO` until we pick a provider, so for now it always throws "LLM provider not wired up yet". Features can still be written against it today.

`src/lib/db/` is an empty placeholder until we choose a database.

**`src/lib/ui/`: shared UI components from [shadcn/ui](https://ui.shadcn.com).** There's no `index.ts` here: import each component from its own file, e.g. `import { Button } from "@/lib/ui/button"`. A few things to know:

- **Adding a component:** run `npx shadcn@latest add <name>` (e.g. `card`, `input`). `components.json` in the root tells the CLI to put it in `src/lib/ui/`. Commit the new file plus any `package.json` / `package-lock.json` changes.
- **Don't run `npx shadcn@latest init` again.** It was already run once for the repo and its output is committed. Re-running it can overwrite `globals.css` and `components.json`. A fresh clone only needs `npm ci`.
- **Theme colours and fonts** live as CSS variables in `src/app/globals.css` (`:root` for light, `.dark` for dark). Use Tailwind classes like `bg-background` and `text-muted-foreground` instead of hard-coded colours so both themes work.
- **Dark mode is class-based.** `ThemeProvider` (`src/lib/ui/theme-provider.tsx`, wrapped around the app in `src/app/layout.tsx`) uses [next-themes](https://github.com/pacocoursey/next-themes) to set the theme class on `<html>`. The app is light mode only for now (`forcedTheme="light"`); the comment in `layout.tsx` says how to bring dark mode back. `<html>` has `suppressHydrationWarning` because that class is set in the browser, so it can differ from the server-rendered HTML. Call `useTheme()` from `next-themes` in a client component to read or change the theme.

The Next.js Dev Tools button in the bottom-left corner during `npm run dev` has its own theme setting. It only affects the Dev Tools panel, not the app.

### Example: adding a feature

Say you're building `room-editor`. You'd end up with something like this (branch: `feat/12-room-editor`):

`src/features/room-editor/schema.ts`: what goes in and out of your server code.

```ts
import { z } from "zod";

export const RenameRoomInput = z.object({
  roomId: z.string(),
  name: z.string().min(1).max(50),
});
```

`src/features/room-editor/server/actions.ts`: runs only on the server.

```ts
"use server"; // lets browser components call these functions
import "server-only"; // build fails if this file ends up in the browser

import { RenameRoomInput } from "../schema";

export async function renameRoom(input: unknown) {
  const { roomId, name } = RenameRoomInput.parse(input); // rule 3: parse first
  // ...save it via lib/db once we have one
  return { roomId, name };
}
```

`src/features/room-editor/components/RoomEditor.tsx`: runs in the browser.

```tsx
"use client"; // needed for anything interactive (state, clicks, inputs)
import { renameRoom } from "../server/actions";

export function RoomEditor() {
  return (
    <button onClick={() => renameRoom({ roomId: "r1", name: "Kitchen" })}>
      Rename
    </button>
  );
}
```

`src/app/editor/page.tsx`: the route stays thin and just shows the feature.

```tsx
import { RoomEditor } from "@/features/room-editor/components/RoomEditor";

export default function EditorPage() {
  return <RoomEditor />;
}
```

Then open http://localhost:3000/editor. If you need the LLM, call `generateStructured` from your `server/` code with a schema from `lib/schema` or your own `schema.ts`.

### Rules for server code

Everyone writes server code here, so these apply to every PR:

1. **All LLM calls go through `src/lib/llm`.** Never import a provider SDK in a feature. The wrapper holds the API key, model choice, timeouts and token limits, and validates model output against `lib/schema` before returning it.
2. **Server files start with `import "server-only";`** (everything in `server/` and `lib/llm`). If one gets imported into a browser component, the build fails instead of leaking secrets.
3. **Parse every input.** API routes and server actions run `schema.parse()` on their input before doing anything else.
4. **No secrets in `NEXT_PUBLIC_` variables.** Anything with that prefix is shipped to the browser.
5. **`lib/schema` is the contract between features.** Changing it needs a tech lead's review (enforced by CODEOWNERS), since it affects everyone.

### Airflow and temperature model

The 3D view's **Airflow** button simulates air moving through the plan, live. The model is an estimate for comparing layouts, not an engineering calculation.

**Method: "stable fluids"** (Jos Stam, 1999), the standard light real-time fluid solver used in games and visual effects. It runs on a 2D slice through the plan at 1.2 m (below door and window heads), with 0.1 m cells. Each 0.05 s step:

1. **Forces.** Air outside is pulled toward a fixed **2 m/s wind** from the chosen direction. Fans and aircons pull the air in front of them toward what they blow. Indoor air loses a little speed each second, standing in for the floor, ceiling and furniture the slice doesn't see.
2. **Advection.** The air carries itself along: each cell looks back along the flow and takes the velocity it finds there, by bilinear sampling ("semi-Lagrangian"). This is unconditionally stable, so it can't blow up.
3. **Projection.** A pressure field is solved so that as much air leaves every cell as enters it, then the air is pushed down that pressure. The solver is red-black over-relaxed Gauss–Seidel, 30 sweeps, starting from the last step's answer. This is what makes air go round walls and through doorways instead of through walls.

**Boundaries.**

- Walls are solid.
- Doors and windows let air through in proportion to how far open they are (0–100 %), set per opening. In a room with an aircon that's on, they start shut.
- The edge of the grid, 1 m outside the walls, is open, so the wind can enter and leave.

**Appliances.**

- A floor fan blows a 0.5 m wide stream at up to 3 m/s, at its set speed and direction.
- An aircon blows 2 m/s out of its wall.
- A ceiling fan's downdraft lands on the slice from above, so it's modelled as air arriving under its hub (spreading at 1 m/s) and rising again evenly across the rest of the indoors.

**Temperature** (only while an aircon is on).

- It is carried by the same flow and mixed by turbulence.
- Each aircon holds the air at its outlet at **25 °C**, and the outdoors stays at **32 °C**.
- Every indoor cell slowly warms toward 32 °C, standing in for heat through walls and roof, and from people.
- Temperature changes slowly compared with the air, so it is stepped 4× faster to settle in seconds.

**The numbers in the Airflow card**, averaged over the last 2 s so eddies don't make them flicker:

- **Fresh air (air changes per hour).** How many times an hour outdoor air replaces the indoor air. It is the inflow across every indoor/outdoor boundary × a 1.2 m opening height × a 0.6 discharge coefficient, divided by the indoor volume. The original plan's value is simulated the same way for comparison.
- **Average breeze.** Mean indoor air speed, in m/s.
- **Still air.** Share of the indoor floor under 0.1 m/s.
- **Mean temperature, and the share at or below 26 °C.** Shown with an aircon.

**Limits.**

- It's 2D: no flow over or under things, and no warm air rising (stack effect).
- The wind is fixed at 2 m/s, and the opening height and discharge coefficient are typical values, not measured ones.
- Treat the numbers as good for comparing one layout with another, not as absolutes.

**Where the code lives** (all in `src/features/2d-editor/`):

| File                                   | What it does                                                                                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `airflow.ts`                           | The grid. It works out walls, indoors and outdoors, where each door and window is, how far open each one is (and the aircon default), and where each appliance acts.          |
| `fluid.ts`                             | `AirSim`, the solver above.                                                                                                                                                   |
| `airflow.worker.ts`                    | Runs `AirSim` in a Web Worker. It steps the current plan and the original one, posts about 15 frames a second while the air settles, and then sleeps until something changes. |
| `components/useAirflow.ts`             | Feeds the worker from the editor.                                                                                                                                             |
| `components/View3D.tsx` (`addAirflow`) | Draws the speed or temperature heatmap and the drifting streaks.                                                                                                              |
| `airflow.test.ts`                      | Behaviour checks: cross-ventilation, partly open windows, doorways, fans, aircon cooling.                                                                                     |

### Isovists and room goals

An **isovist** is everything that can be seen from one spot on the floor. It is computed on the same 1.2 m slice grid as the airflow, so the two line up cell for cell.

- **Sight** passes through open indoor floor and stops at walls and at the outdoors. A window shows its own gap but not the street. Doorways are see-through, but a door inside the home can also be shut (`doorsShut`): a room with a door of its own counts as seen with the door open or shut, whichever is closer to what's wanted. The front door stays open, since that's where a visitor stands.
- **From one spot**, 720 rays are walked cell by cell (Amanatides & Woo), so none can slip through a thin wall. The tips of the rays make the visible outline, which gives its area, perimeter, furthest and mean view, and compactness (4πA/P², which is 1 for a circle).
- **Across the plan**, every second cell each way casts 64 rays, and its neighbours share the value. The visible area is ½ Σ d² Δθ.
- **Rooms** are pieces of open indoor floor split at doors and windows. Pieces under 1.5 m² count as slivers or ledges, not rooms.
- **Each room's numbers:**
  - mean visible area
  - **openness**: visible area ÷ the room's area
  - **reach**: visible area ÷ the whole plan's floor area
  - mean breeze, still-air share and mean temperature, once airflow is known
- **Room types.** Each room is a Living room, Bedroom, Study, Kitchen, Bathroom, Store, Hallway or Other.
  - **Printed on the plan.** The plan reader (`vectorize.py`) keeps the room names it reads alongside the dimensions ("MAIN BEDROOM", "BEDROOM 2", "BATH / WC", "HOUSEHOLD SHELTER", words on stacked lines joined). They're saved with the plan (`labels` in the draft and layout schema) and name the rooms they fall in (`labelRoom`): "Master bedroom", "Bedroom 2", Bath, Household shelter, Service yard. A note like "SUGGESTED STUDY" isn't a room. An open living room with a KITCHEN label in it stays the living room, and its card suggests drawing where the kitchen ends. A space with three or more kinds of room printed in it means the reader missed walls or doors: it isn't named, its card says so, and layout ideas skip it until the walls are fixed.
  - **Guessed** from the plan, when it prints no name: the room with the front door (a door that opens onto the outdoors), or else the largest, is Living. A room narrower than 1.5 m (or over 3 : 1 long) with two or more doors is a Hallway. Under 4.5 m² with no door or window is a Store (like a household shelter); with a door or window, a Bathroom. 7–16 m² with one door and a window is a Bedroom. If the user tags the front-door room as something else, the largest untagged room becomes Living.
  - **Tagged** by the user in the Analyse step. A tag is a point on the plan with a type and, optionally, a visibility, a name ("Nursery") and whether daylight and fresh air matter there. It applies to whichever room the point falls in, so it survives walls moving and rooms being renumbered. Tags are kept in sessionStorage under `ospace:rooms`. A room can be renamed; changing its type drops a name it was given (so a room called "Nursery" made a study is called Study), and **Reset room** forgets the tag (`retag`, `untag`). Undoing an applied idea also takes back the room name and boundaries it added.
- **Room dividers.** Where the plan finds two rooms as one (a kitchen open to the living room through a doorway with no door drawn), the user can draw a divider across the gap in the Check panel ("Missing a room?"). It splits the room for the analysis only: it isn't a wall, so sight and air still pass, and it never counts as a panel. Dividers are kept with the tags under `ospace:rooms`.
- **Should people see into it?** Each room is Out of sight, Doesn't matter, or In view of the living room. It defaults from the type: a bedroom or bathroom is out of sight, a study doesn't matter. The user can set it per room, for example keeping a study in view so children can be watched. (Older saved plans have in-between levels, shown as the nearest of the three, `visibilityChoice`.)
- **Sight checks** (`sightChecks.ts`) turn that into things people can picture, each with exact lines of sight:
  - **Who looks:** a guest half a metre inside the front door, and someone at every metre along the walking routes to the living room, kitchen and bathroom (not routes into the room itself).
  - **At what:** the room's floor at least 1 m in from its doorway, gap or boundary (standing in a doorway isn't being seen; windows don't count as ways in).
  - **Out of sight** is met when they see under 10 % of it. A room with its own door counts with the door shut. The goal reads "A guest at the front door can see into Bedroom", or "Nobody walking past can see into Bedroom", with how much is seen.
  - **In view** is met when from the middle of the living room or kitchen you see at least 10 % of it.
  - "Show what they see" in the room's card puts the eye where they stand, so the plan draws their view. The "Seen from where you sit" overlay shows what the sofa, the dining table and the kitchen can see.
- **Exposure.** The share of a room's open floor a guest can see (from the same spots as the sight checks), used only to tell apart layouts that meet the same goals.
- **Room goals** (`roomGoals.ts`) are what people see instead of a score. The Check panel says how many things there are to fix, and each room shows ✓ when its goals are met, or how many it misses, in the panel and on its label on the plan. Each goal not met is a fix.

  | Goal     | Rooms                                                              | Met when                                                                                        |
  | -------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
  | Privacy  | all but living rooms, stores and hallways, unless "Doesn't matter" | its sight check: out of sight of guests and passers-by, or in view of the living room           |
  | Daylight | living, bedroom, study, kitchen, other (switchable per room)       | it touches a window                                                                             |
  | Air      | living, bedroom, study, kitchen, bathroom (switchable per room)    | air moves over at least half its floor; a room with a door of its own also needs an open window |
  | Cool     | living and bedrooms, with an aircon on                             | 26 °C or less on average                                                                        |
  | Open     | living rooms                                                       | a spot takes in at least half the home                                                          |

  Fresh air waits for the airflow and is left out of the count until then.

- **`layoutScore`** is a finer 0–1 number the layout ideas use to tell apart ones that meet the same goals. Each room's parts are scored 0–1, weighted by what its type needs (`NEEDS`) times fixed weights, and averaged by floor area. Parts with no data are left out. The parts are:
  - **visibility**: 1 − |exposure − target|. It is a target, not "more is better", so a hidden bedroom and a study in full view can both score 1.
  - **reach**: used instead of openness, so splitting a room never looks like opening it up.
  - **breeze**, **moving air**, and **cool floor** when an aircon is on.

| File                  | What it does                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `isovist.ts`          | `isovist` (one spot) and `visibilityField` (every cell).                                                                            |
| `analysis.ts`         | `CellField` adapters, `rooms`, `roomScores` and `layoutScore`: the shared layer for both analyses.                                  |
| `roomTypes.ts`        | Room types, visibility levels, `NEEDS`, guessing types, resolving tags to rooms.                                                    |
| `roomGoals.ts`        | Room goals: what each room needs, met or not, in plain words.                                                                       |
| `homeRules.ts`        | The rules every layout change keeps (shared by layout ideas and, later, re-planning after hacking).                                 |
| `circulation.ts`      | Walking routes from the front door and the floor kept clear for them and in front of doors.                                         |
| `sightChecks.ts`      | Whether a guest or someone walking past can see into each room (or you can see into it from the living room).                       |
| `circulation.test.ts` | Checks: the route to an inside door, a wall that makes a long way round fails, one in a corner is fine.                             |
| `sightChecks.test.ts` | Checks: a bedroom straight through a gap from the front door is seen; with a door it can shut, or the way in to the side, it isn't. |
| `isovist.test.ts`     | Checks: an empty room is seen whole, a partition hides half, a door shows more, score ordering.                                     |
| `suggest.ts`          | Layout ideas: candidates, rules and ranking; `suggest.worker.ts` runs it a slice at a time.                                         |
| `goalPresets.ts`      | The five goals and their rules and weights.                                                                                         |
| `suggest.test.ts`     | Checks: nursery splits with doors, too-small rooms, open-ended nooks, opening up, progress.                                         |
| `fixes.ts`            | “What to fix”: a fix for each room goal not met, each with one action where there is one.                                           |
| `roomGoals.test.ts`   | Checks: a door that can be shut makes a room private, fresh air with the door shut, switching goals off.                            |
| `fixes.test.ts`       | Checks: exposed study, merged room, stuffy room with a shut window, nothing to fix.                                                 |
| `state.test.ts`       | Checks: reopening a confirmed plan to fix the flat’s walls, and freezing it again.                                                  |
| `sample.test.ts`      | The 2-room Flexi sample: wind through both north windows, stores, ideas around user boundaries.                                     |
| `rooms.test.ts`       | Checks: type guessing, exposure, visibility targets deciding which plan wins, tags, dividers.                                       |

### Layout ideas

In the **Check & improve** step (route `/editor?view=analyse`), **Layout ideas** suggests changes to the user's own panel walls for a goal. It is rule-based and gives the same answer every time; no AI is involved. Imported walls are never moved or removed (a new wall may join one, splitting it in two at the joint).

**Add a space** (`spaces.ts`, `components/check/SpaceCard.tsx`). The user describes the space in their own words instead of picking a room type:

- **Kind:** a room (walls and a door), a nook (a screen, open on one side) or an open area (only marked out).
- **What for:** sleep, guests, work, kids' play, exercise or chill. This picks what makes a spot good and the furniture.
- **Size:** S, M or L, each with what it fits, e.g. an M room 7–10 m² fits a queen bed and wardrobe, or a cot, wardrobe and nursing chair (open areas are smaller).
- **Find spots,** or **I'll pick where** (click roughly where it should go; the nearest option comes first).

Each spot found must pass the rules, come out the chosen size, and fit its furniture (`furniture.ts`: real sizes with clear floor in front, placed against walls, never on a walking route or in front of a door or window). Instead of the top three of one score, the search shows up to three different options, each labelled with what it's best at, and only if it really is: **Quietest** (fewest trips past it), **Most in view** (for kids), **Brightest** (has a window), **Fewest panels**, **Where you pointed**. Each shows plain facts (size, what fits, window, trips a day past it, seen from the sofa / table / kitchen, panels) and a "Why here" line, and its furniture is drawn on the plan.

**Several spaces at once** (`planSearch.ts`). "+ Add another space" keeps the one described and starts the next (up to three, e.g. a study S and a play area M). Each space's best five spots are found on their own, then every way to have one of each is tried: their floors mustn't overlap, no space's walls may run through another's floor, every door and room must still be reached from the front door without a walk more than 2 m longer, and each space must be walkable into. The best two combinations are shown as one idea ("Study + Play area", labelled **Fits together**), with each space's furniture and facts; Apply builds and names them all. When none work, it says whether one space doesn't fit at all, or each fits but not together.

**Knocking down walls** (`knockDowns` in `planSearch.ts`). With "Allow knocking down walls" on, the walls the plan marks non-structural (or the user's own panels) are grouped by the two rooms they separate, and each partition is tried taken out: never a wall of a bathroom, the kitchen, the store or a hallway, and never an outside wall. The space search then runs on each opened-up plan, where a room the right size can also be used as it is ("Use Bedroom as the study"), and what's left of a room only has to be 4 m². Ideas that need a knock-down say which wall (dashed red on the plan), which room joins which, and the floor gained, and are ranked best first after any that need nothing knocked down. "Make it feel bigger" with knock-downs on offers each partition coming down. Every idea shown gets one airflow run for how much fresh air the home gains or loses.

**A day at home** (`dayMaps.ts`) gives those facts and the two overlays that replace Guest view and Openness:

- **Footfall:** a typical day of trips (bed to bathroom ×4, bed to kitchen ×2, front door to each bedroom ×2, front door to kitchen ×2 and sofa ×3, kitchen to table ×6, sofa to bathroom ×2) walked along the shortest paths, 0.6 m wide. Quiet floor suits sleeping and working.
- **Seen from where you sit:** what the sofa (the living room's middle, away from walls), the dining table (the living room's side nearest the kitchen) and the kitchen can see. Good for a kids' corner; a bedroom wants the opposite. Who can see into a new room is measured with it built.

**Goals** (`goalPresets.ts`). "Make it feel bigger" and "Hide the kitchen" stay as buttons under Add a space; "Make a room more private" comes from the fix list. The older room goals below (nursery, home office, guest room) are still in the code and its tests, but the app no longer offers them: Add a space replaces them.

| Goal                | Door                            | Each part at least | New room                           |
| ------------------- | ------------------------------- | ------------------ | ---------------------------------- |
| Add a nursery       | 900 mm door                     | 6.5 m²             | Bedroom, Fully private             |
| Add a home office   | door, solid, or open at one end | 4 m²               | Study, Mostly private              |
| Add a guest room    | 900 mm door                     | 7.5 m²             | Bedroom, Fully private             |
| Hide the kitchen    | door, solid, or open at one end | 2.5 m²             | Kitchen, Fully private             |
| Make it feel bigger | n/a                             | n/a                | every room Open to the living room |

**Where it looks.** By default the search tries every room big enough for the goal (twice the minimum area; for a space, its size plus 4 m² left over), skipping bathrooms, stores, hallways and kitchens. A space can also take a room that is already its size, as it is. ("Hide the kitchen" only builds along a boundary the user drew where the kitchen ends: we can't tell where cooking happens in an open room, so we never carve a new kitchen out of one.) The user can instead click the room themselves.

**Ideas are rooms.** Each idea is a proposed room, shaded on the plan with its name and size, and offered in every way to build it, each scored with a plain reason. The best is marked "Recommended":

- **Wall with a door:** a panel wall with a 900 mm door.
- **Open screen:** a panel wall stopping a door's width short, so there's no door.
- **Just mark it:** no panels; the room is only marked with boundaries.

Rooms can be a straight split, an **L-shaped corner**, or a room the user already bounded. Corners are tried at every 15 cm and in line with existing walls (carrying on a wall that ends inside the room, so a stub is continued rather than doubled), then checked roughly on the plan as it is (big enough, a plain shape, clear of the walking routes and door approaches, with a window if needed) and the likeliest 30 per room are tried in full. Each wall runs only to where the room's own floor ends, never on through a gap. A new room must be buildable: an idea isn't offered only as "Just mark it". When ranking, a goal the new room itself misses counts double, so a nursery comes with a door rather than left in view.

**The home keeps working** (`checkLayout` in `homeRules.ts`, helpers in `analysis.ts`). A rule that fails says why. When no idea passes, the message counts the spots each rule ruled out ("5 spots would block the way through; 2 would run along a window"), and the walls of those spots are drawn dashed on the plan, coloured by the rule: amber the way through, purple a window, orange a door, grey size or shape (hover one for its reason):

- **Walking routes** (`circulation.ts`): the shortest routes from the front door to every door, and to the middle of every room that has no door (an open kitchen or study), on paths at least 0.6 m wide, keeping to the middle of the floor, kept clear 0.9 m wide. No new wall, door or gap stands on them, and no new room takes them in: nobody walks through the nursery to reach the bathroom. They show as grey stripes on the plan while looking at a room or an idea.
- **Door approaches:** 1 m of floor each side of every door, 15 cm wider than the door, is kept clear, so a wall never hugs a door or blocks the way up to it.
- **No long way round:** after the change, every door and room is still reached, and no walk from the front door gets more than 2 m longer.
- **Doors and windows:** no part of a new wall comes within 30 cm of a door, or 5 cm of a window's glass (`nearOpening`: ending beside one, running across in front of one, or ending on a wall's face). A wall may meet a window wall at a mullion, where two windows meet end to end, as HDB partitions do. No new wall runs along a window within 60 cm of the glass (`windowApproaches`); one meeting the window wall square on may cross that strip.
- **In its room:** a new wall stays inside the room it divides, never running on through a doorway into the next room.
- **Plain shapes:** a new room fills at least 75 % of the box around it, and a corner room comes out within 25 % of the size its walls were meant to enclose, so no room wraps around a wall stub.
- **Daylight:** no room that had a window loses it. A nursery or guest room must have one.
- **New doors:** a new door has 0.9 m clear each side to open, and goes at the end of its wall nearest the walking route.
- **Size:** a new room is at most 60 % of the room it comes from, and at least 2.1 m wide for a nursery or guest room.

**The Check panel** (`components/check/CheckPanel.tsx`) is the one column beside the plan, top to bottom: the things to fix, the rooms (click one, here or on the plan, to rename it, set its type, privacy and needs, see its goals, or reset it), Add a space, then marking a missing room, fixing the flat's walls and the panel count. The idea being looked at floats over the plan at the top right, next to the panel, with Apply; the colour key and the view switcher sit together in the plan's bottom-right corner, so nothing is spread around the screen.

**Rooms that are never divided:** bathrooms, kitchens, stores and hallways (`isLocked`).

**What to fix** (`fixes.ts`) has a fix for each room goal not met, biggest rooms first, each with one button:

- privacy: ideas for more privacy; when the room has no boundary of the user's along it, "Show ways to fix" first asks for a line across its open side, then looks for ideas there (`then` on the `boundary` action); or ways to open it up
- fresh air: open its window fully, or add a fan in 3D
- staying cool: add a fan in 3D
- a living room that feels closed in: ways to open up
- no daylight: advice (use it for storage or sleeping, or switch daylight off for that room)
- and a big living room that may hide a bedroom: mark the room

**What a wall is built as.** Plans mark walls structural, non-structural or gable end (`Wall.kind`, set by the plan reader). While checking the plan or fixing the flat's walls, a wall's type can be corrected in its card (`set-wall-kind`). Non-structural walls can be hacked (`canHack`); a later step will suggest layouts with them taken out.

**The Editor's steps** in the nav bar are always Plan, Check the plan, and Scale & height (done already when the plan came with a scale and ceiling height). Every step already done can be clicked to go back: Plan shows the start options, Check the plan reopens the flat's walls (below), and Scale & height brings up its card with the calibrate tool.

**Fixing the flat's own walls (step 1b).** After the plan is confirmed, clicking "Check the plan" in the nav bar (or "Plan read wrong?" in the Check panel) unfreezes the flat's walls, doors and windows after a confirmation. Anything drawn while fixing counts as the flat's own; panel walls stay the user's. **Done** freezes them again and keeps everything else (height, finishes, appliances). This is the `reopen` action in `state.ts`.

**How a search runs** (`suggest.ts`, in `suggest.worker.ts`):

1. **Candidates.**
   - **Boundary walls:** a panel wall along each room boundary the user drew, with a door near either end or stopping short of one end. The boundary already says where a room ends (a bedroom corner, a kitchen open to the living room). On Apply, the boundary is replaced by the wall.
   - **Splits:** straight walls across a room, both ways, every 0.3 m (0.45 m when searching several rooms) from a fifth to four fifths of the way. Each runs from wall to wall, or stops at a user boundary, and is tried with a door near either end. Where the goal allows, it's also tried solid or stopping a door's width short of one side.
   - **Slides:** the user's walls along that room, moved by up to 0.9 m.
   - **Make it feel bigger:** taking out user walls, and widening user windows.
2. **Rules.** Every candidate goes through `checkLayout` (see "The home keeps working" above). A split must also leave the room in exactly two parts, each big enough for the goal and at least 1.8 m across. The new room is the part away from the front door, and no bigger than what's left. An open-ended wall's gap gets a room boundary, so the nook still counts as a room.
3. **Sight.** Each candidate is judged by its room goals (fewest missed first), then the finer layout score with the goal's weights. The new room carries the goal's name, so its goals read "Nobody walking past can see into Nursery".
4. **Air.** The best of each kind of idea (up to four) is run through the airflow, starting from the current plan's air. It scores breeze, still air in the new room, a window for a home office, and keeping at least 85 % of the fresh air when hiding the kitchen.
5. **Results.**
   - Up to three ideas, each with a plain reason, its panel change, the room goals it gains and loses compared with the plan as it is (✓ "Nobody walking past can see into Nursery", ✗ "No longer: living feels open"), a preview on the plan, and **Apply** (one undo step). The idea floats over the plan, top right, beside the Check panel.
   - The recommended way to build each is the one missing the fewest goals.
   - Ideas that make a room are shown even when they cost something, since the user asked for that room. Other goals only show changes that do better than the plan.

A search on a 6 × 5 m room, or on the 2-room Flexi sample, takes about 8–11 s in the tests (Node), about 80 % of it the airflow. In the app it's quicker, since it reuses the airflow already running for the current plan, and it runs in a worker so the page stays responsive.

### Needs more research

The engine works on the sample plans, but these two choices still need research before users rely on them:

- **Which spots to suggest for a space.** Spots come from corners, straight splits, the user's boundaries and whole rooms, and are labelled by what each is best at (quietest, brightest, fewest panels). Check against real HDB renovations and designers: which layouts people actually build, the room sizes they accept, and whether footfall, sight lines and daylight are the right reasons, with the right weights.
- **Which wall to knock down.** Every partition marked non-structural is tried, and knock-downs are ranked only by how well the space then works. Not yet weighed: the cost and mess of hacking a wall, services inside it, HDB approval for that wall, whether losing a room matters to the household, and knocking down more than one partition. Verify the plan reader's non-structural labels against HDB's own floor plans.

### Not built yet

- **"I'm usually here" pins** for the bed, desk, sofa and stove. The sight checks guess where people sit and sleep from the room's shape; pins would make them exact, and are the base for persona scenes ("6:30 pm, cooking: can you see the play corner?").
- **Hack & re-layout:** taking out non-structural walls (`canHack`) and laying the rooms out again with a solver (HiGHS), with bathrooms and kitchens fixed (`isLocked`), judged by the same rules, goals and airflow.
- **Furniture,** and checking that a bed or desk fits in a new room.
- **A faster search:** fewer or coarser airflow runs per idea.
- **Sound:** walls and doors between rooms as a stand-in for noise, next to sight.
- **Room types from the plan's labels** (the plan reader sees "BEDROOM"; we still guess from shape).
- **An end-to-end test in a browser** of the Check step (load a plan, mark a room, apply an idea, undo).

### Feng shui model

The model lays the year's **annual flying stars** over the plan and suggests finishes for each part of it. The 3D view no longer has a button for it, so none of this is shown to users at the moment.

**Setting north.** The user clicks any wall face and a blue arrow points out of it. They read the bearing of that arrow off a phone compass. The plan stores the bearing of the top of the drawing as `northDeg` (`Layout` in `src/lib/schema`). The editor itself uses no compass words: wall faces are top, bottom, left and right.

**The grid.**

- A 3 × 3 grid spans the house's extreme ends.
- A part with under 25 % floor is a **missing corner**.
- An arrow from the middle points north. The ring cell it leaves through is **North**, and the other seven follow clockwise.
- If the arrow is within **2°** of the line between two cells, the user is asked to check the reading.

**The stars.**

- The year starts at **Li Chun**, when the sun reaches 315° of ecliptic longitude (about 4 February). The time is computed from the abridged VSOP87 series (Meeus ch. 25), with nutation and aberration. Tests check it to within 2 minutes of the almanac for 2019–2027.
- The centre star is 9 in 2000 and drops by one each year. The other stars fly along the Lo Shu path.
- What each star means, and whether it's good or bad (as read in Period 9, 2024–2043), is in `stars.json`. Add an aspect to a star there to have the lens suggest it.

**Suggestions.**

- A part needs a clear **900 × 900 mm** of floor for any changes.
- Good stars get one line per aspect they bring (Academics, Career, Relationship, Health, Wealth), plus finishes that **feed** them: the element that produces theirs, or the same element.
- Bad stars get finishes that **drain** them: the element theirs produces. Earth stars 2 and 5 are drained by Metal, for example. Draining is gentler than overcoming a star head on.
- A finish's element comes from its material first (timber is Wood, stone Earth, metallic Metal, glossy Water), then from its colour.
- Only walls the user drew can take finishes. Those in the chosen part show in amber, and the finish picker dots the finishes that suit them.

| File                          | What it does                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `fengshui.ts`                 | Li Chun, the annual chart, the grid and its directions, floor checks, and finish elements.  |
| `stars.json`, `elements.json` | What each star means, and the five elements' producing cycle.                               |
| `components/View3D.tsx`       | Draws the grid, the North arrow and the arrow out of the wall being read.                   |
| `fengshui.test.ts`            | Li Chun times, annual charts for 2024–2027, which cell is North, missing corners, elements. |

### Orders and order emails

The app takes no payment. When a buyer clicks **Place order** at checkout, the app emails the order out, and O.space and the buyer agree on the invoice and payment between themselves.

**What happens on Place order** (`placeOrder` in `src/features/buy/server/actions.ts`):

1. The server checks the buyer's details and the design's part counts, then prices the design again from its own price list. It never uses a price sent by the browser.
2. It makes a reference ID and emails an order summary to O.space (`ORDER_CLIENT_EMAIL`). If that email fails, the order fails and the buyer is asked to try again, because otherwise O.space would never hear about it.
3. It emails a copy to the buyer. If only this one fails, the order still stands, and the buyer is told to note down their reference.

Replying to O.space's email writes to the buyer, and replying to the buyer's copy writes to O.space.

**The reference ID is random and not stored.**

- It's `OS-` followed by the first 8 characters of a random UUID (`crypto.randomUUID()`), in capitals, like `OS-D752984D`. Those 8 characters are hexadecimal, so there are about 4.3 billion possible references.
- **Nothing is saved.** There is no orders table and no database lookup. The two emails are the only record of an order.
- **So two orders can get the same reference.** Nothing checks for this. The chance is small: about 0.01 % across 1,000 orders and about 1 % across 10,000. Each email also carries the buyer's name, contact details and the time the order was placed, so two orders with the same reference can still be told apart.
- **We accept this on purpose.** Invoices, payment and the money changing hands are O.space's job, not this app's. The app only has to get each order to O.space and the buyer reliably, so we haven't built a database for it.
- **If O.space takes the project over** and needs unique references or an order history, they can save each order before sending its emails, and reject or regenerate a reference that's already taken. A database (Drizzle and PostgreSQL in `src/lib/db`) or their own order system would do.

**Settings.** Copy them from `.env.example` into `.env.local`, and into the hosting provider's environment settings for a deployment. Without them, every order shows "We couldn't send your order", and the server log names the missing setting.

| Setting                  | What it is                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `SMTP_USER`              | The Gmail address the emails are sent from.                                         |
| `SMTP_PASS`              | A Gmail app password for that account (needs 2-Step Verification turned on).        |
| `ORDER_CLIENT_EMAIL`     | Where new orders go. During testing it's a team member's inbox, not O.space's.      |
| `SMTP_HOST`, `SMTP_PORT` | Leave blank for Gmail (`smtp.gmail.com`, 465). Set them to use another mail server. |

| File (in `src/features/buy`) | What it does                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| `server/actions.ts`          | `placeOrder`: checks the order, prices it again, makes the reference and sends both emails. |
| `server/email.ts`            | Reads the mail settings and sends an email through SMTP (nodemailer).                       |
| `email.json`                 | Wording for both emails: sender name, subjects, and the text above and below the table.     |
| `orderEmail.ts`              | Builds each email's HTML and plain text, including the parts table.                         |
| `orderEmail.test.ts`         | Placeholders, escaping of what buyers type, the parts table, totals and the order schema.   |

### Running total

A **Price** line sits at the bottom left of the editor, quiz and buy pages, and updates after each save. It shows the same total as the buy page, because both read the plan through `src/app/readPriceInput.ts`; prices come from `src/lib/pricing/`. Items without a price are counted as "not priced" and left out of the total. Opening it lists every room with its amount; pressing a room (or clicking it on the plan) shows its items, one room at a time. A finish or socket belongs to the room it faces, a new wall, door or joint between rooms is split equally and marked "shared", and furniture, appliances and flooring show as "not priced". Room amounts are shares of the whole-home lines (`split.ts`), so with "Others" (anything no room could be found for) they add up to the total. `src/features/2d-editor/roomItems.ts` works out what is in each room. The code is in `src/app/JourneyBill.tsx` and `src/features/running-bill/`.

### Desktop notice on touch devices and small screens

The floor plan editor is built for a computer, so the app nudges phone and tablet users towards one without blocking them.

- **Where:** the landing page's **Start planning your home** button (`src/features/landing/components/StartPlanningLink.tsx`). The landing page itself shows on every device.
- **The rule: a mouse and a big enough screen.** The button goes straight to `/editor` only when both are true:
  1. **Mouse or trackpad:** the browser's main pointer is fine, per the CSS media query `(pointer: fine)`. Desktops and laptops pass, touchscreen laptops too. Phones and tablets, iPads included, don't.
  2. **Screen at least 1024 × 600 CSS pixels** (`MIN_SCREEN`), either way round. This is the whole screen (`window.screen`), not the browser window, so a PC with a narrow window still passes. Typical laptops pass even with display scaling: 1366 × 768 at 125 % is 1093 × 614.
- Otherwise a popup says the editor is best on a PC or laptop with a mouse (it doesn't mention screen size: almost every computer screen passes, so the size check mostly catches small or very zoomed-in screens), with **Continue anyway** (goes to `/editor`) and **Stay here**.
- **Why not the window width:** a PC with a narrow browser window would get the warning, and a large tablet held sideways would not.
- **Browser zoom may count:** some browsers report a smaller screen when the page is zoomed in, so a small laptop zoomed to 150 % or more may get the popup.
- **Why not the User-Agent:** iPads report themselves as Macs, and the check only needs to happen on a click, in the browser, so the server doesn't need to know the device.
- This is a nudge, not a lock. Anyone can go on, and the editor's canvas uses pointer events, so it takes one-finger taps and drags. There's no pinch-to-zoom: on a phone, zoom with the + and – buttons.

## Getting started

**Prerequisites:** Git, Node 22+, and access to this repo (ask a tech lead).

```bash
# Clone using the URL from the green "Code" button on this repo's GitHub page
git clone <repo-url>
cd <repo-folder>

cp .env.example .env.local      # then fill in your own dev keys
npm ci                          # installs dependencies and the git hooks
npm run dev                     # http://localhost:3000
```

> Goal: a new teammate goes from clone to running app in **under 10 minutes**. If a step here is wrong or missing, fixing this README is a good first PR.

### Common commands

| Command             | What it does                                                                       |
| ------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`       | Start the dev server                                                               |
| `npm run lint`      | Lint                                                                               |
| `npm run typecheck` | Type-check without building                                                        |
| `npm run format`    | Auto-format with Prettier                                                          |
| `npm test`          | Run every `*.test.ts` under `src/`; `npm test -- airflow` runs only matching files |
| `npm run build`     | Production build (run this before pushing if you changed config)                   |

## How we work

- Every change goes through a pull request into `main`: one approval plus green CI, then squash-merge.
- Branches: `type/issue-short-desc`, e.g. `feat/12-room-resize`.
- PR titles follow Conventional Commits, e.g. `feat(editor): drag to resize rooms` (CI checks this).
- Full details: **[CONTRIBUTING.md](CONTRIBUTING.md)**. Repo admin setup: **[docs/SETUP.md](docs/SETUP.md)**.

## AI coding assistants

We use AI coding tools (Claude Code, Cursor, Copilot, Codex…). Two files in the repo root tell them how this project works:

| File        | Read by                                   | What's in it                                                                |
| ----------- | ----------------------------------------- | --------------------------------------------------------------------------- |
| `AGENTS.md` | Most tools (Cursor, Copilot, Codex, etc.) | The actual instructions: the Next.js notice plus our team rules             |
| `CLAUDE.md` | Claude Code                               | Just `@AGENTS.md`, meaning "read AGENTS.md", so there's one source of truth |

The tool loads these automatically when you open the project, so you don't need to paste them in.

**The Next.js block.** The part of `AGENTS.md` between `<!-- BEGIN:nextjs-agent-rules -->` and `<!-- END:nextjs-agent-rules -->` is managed by Next.js: `npm run dev` rewrites it if it's missing or outdated. It tells the AI that this Next.js version is newer than what it was trained on and to check the docs bundled in `node_modules/next/dist/docs/`. Don't edit inside the markers. If `npm run dev` changes that block, commit the change.

**Our rules.** Everything below the END marker is ours. It restates the rules for server code so the AI follows them too. When the team agrees on a new convention, add it there in a normal PR, like any other change.

**Using AI responsibly:**

- **You own what you commit.** Read and understand every line before you open a PR. "The AI wrote it" isn't an answer in code review.
- **Never paste secrets** (API keys, `.env.local`) or user data into a chat with an AI tool.
- Keep AI changes as small as a normal PR, and ask it to follow the folder layout above.
- If the AI suggests calling an LLM provider SDK directly, or putting a key in a `NEXT_PUBLIC_` variable, it's wrong. See the rules for server code.

## Team

| Name  | GitHub                                                   | Role               |
| ----- | -------------------------------------------------------- | ------------------ |
| Cy    | [@MimosaNinosa](https://github.com/MimosaNinosa)         | Tech lead          |
| LuLu  | [@Dabberina](https://github.com/Dabberina)               | Developer          |
| Reina | [@Reinatay](https://github.com/Reinatay)                 | Designer           |
| Fion  | [@nothingfuns](https://github.com/nothignfuns)           | Design lead and PM |
| 123   | [@singaporeangoose](https://github.com/singaporeangoose) | Designer           |
