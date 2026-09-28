# Spatial Studio

AI-assisted home design for everyone. Describe your space in plain language and get an editable floor plan you can refine yourself.

> Add a screenshot or GIF here once there's UI to show.

## Stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript, end to end |
| Framework | Next.js (App Router): pages, API routes and server actions in one project |
| Validation | zod: every API input and every LLM output is parsed against a schema |
| LLM | Called server-side only, through a single wrapper in `src/lib/llm` |
| Tooling | ESLint, Prettier, Husky + lint-staged, GitHub Actions CI |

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
    ├── schema/               # The layout model: rooms, walls, openings, furniture
    ├── llm/                  # The ONLY place that talks to the LLM provider
    └── db/                   # Database access
```

### Rules for server code

Everyone writes server code here, so these apply to every PR:

1. **All LLM calls go through `src/lib/llm`.** Never import a provider SDK in a feature. The wrapper holds the API key, model choice, timeouts and token limits, and validates model output against `lib/schema` before returning it.
2. **Server files start with `import "server-only";`** (everything in `server/` and `lib/llm`). If one gets imported into a browser component, the build fails instead of leaking secrets.
3. **Parse every input.** API routes and server actions run `schema.parse()` on their input before doing anything else.
4. **No secrets in `NEXT_PUBLIC_` variables.** Anything with that prefix is shipped to the browser.
5. **`lib/schema` is the contract between features.** Changing it needs a tech lead's review (enforced by CODEOWNERS), since it affects everyone.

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

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run lint` | Lint |
| `npm run typecheck` | Type-check without building |
| `npm run format` | Auto-format with Prettier |
| `npm test` | Run tests |
| `npm run build` | Production build (run this before pushing if you changed config) |

## How we work

- Every change goes through a pull request into `main`: one approval plus green CI, then squash-merge.
- Branches: `type/issue-short-desc`, e.g. `feat/12-room-resize`.
- PR titles follow Conventional Commits, e.g. `feat(editor): drag to resize rooms` (CI checks this).
- Full details: **[CONTRIBUTING.md](CONTRIBUTING.md)**. Repo admin setup: **[SETUP.md](SETUP.md)**.

## Team

| Name | GitHub | Role |
| --- | --- | --- |
| Cy | [@MimosaNinosa](https://github.com/MimosaNinosa) | Tech lead |
| LuLu | [@Dabberina](https://github.com/Dabberina) | Tech lead |
| Reina | [@Reinatay](https://github.com/Reinatay) | Developer |
| Fion  | [@nothingfuns](https://github.com/nothignfuns) | Developer and PM |
| 123 | [@singaporeangoose](https://github.com/singaporeangoose) | Developer |
