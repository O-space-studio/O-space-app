# Spatial Studio

AI-assisted home design for everyone. Describe your space and get an editable layout.

> Replace this tagline, and add a screenshot or GIF once there's UI to show.

## Stack

TypeScript end to end. Web app and API in one project (e.g. Next.js), 3D/2D editor in the browser, LLM calls server-side.
A separate Python service may be added later if we need ML or geometry tooling that only exists in Python.

## Repo layout (planned)

```
.
├── src/
│   ├── app/          # Pages + API routes
│   ├── components/   # UI and editor components
│   └── lib/
│       ├── schema/   # Shared layout data model (rooms, walls, openings, furniture)
│       └── llm/      # Prompts, model calls, output validation
├── docs/             # Architecture notes, decisions (ADRs)
└── .github/          # CI, templates, CODEOWNERS, rulesets
```

## Getting started

**Prerequisites:** Git and Node 22+.

```bash
git clone git@github.com:YOUR-ORG/YOUR-REPO.git
cd YOUR-REPO
cp .env.example .env.local      # then fill in your own dev keys
npm ci                          # also installs the git hooks
npm run dev                     # http://localhost:3000
```

> Goal: a new teammate goes from clone to running app in **under 10 minutes**. If a step here is wrong or missing, fixing this README is a great first PR.

## Common commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run lint` | Lint |
| `npm run typecheck` | Type-check without building |
| `npm run format` | Auto-format with Prettier |
| `npm test` | Run tests |
| `npm run build` | Production build |

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for branching, commits, reviews and PRs.

## Team

| Name | GitHub | Focus |
| --- | --- | --- |
| Cy | @cy-handle | Repo admin, security |
|  |  |  |
