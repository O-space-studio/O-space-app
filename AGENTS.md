<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Spatial Studio: team rules

Everything above the END marker is managed by Next.js. Add team rules below this line.

Read `README.md` → Architecture before making changes. In short:

- **Organise by feature.** New work goes in `src/features/<feature-name>/` (`components/`, `server/`, `schema.ts`). Files in `src/app/` only render feature components. Don't import from another feature's folder. Shared code goes in `src/lib/`.
- **`src/lib/` is shared core.** Only change `lib/schema`, `lib/llm` or `lib/db` when the task explicitly asks for it, and say so in the PR description.
- **LLM calls go only through `generateStructured` from `@/lib/llm`.** Never import a provider SDK anywhere else.
- **Server files start with `import "server-only";`** (everything in `server/` and `lib/llm`). Server action files put `"use server";` first.
- **Parse every input** with a zod schema (`schema.parse()`) before using it in API routes and server actions.
- **Never put secrets in `NEXT_PUBLIC_` variables**, code, or committed files.
- **Before finishing**, run `npm run lint && npm run typecheck && npm run format:check`.
- Commit and PR titles use Conventional Commits, e.g. `feat(room-editor): rename rooms`. See `CONTRIBUTING.md`.

## Tech Stack Constraints

- Next.js 15+ (App Router only, no `pages/` directory).
- React 19 / Server Components by default. Use `"use client";` only for interactive UI components.
- Styling: Tailwind CSS v4 + `shadcn/ui`. Do not invent raw inline styles or custom CSS modules.
- Colours: by default, use the theme's colours (`background`, `foreground`, `muted`, `primary`, `border` and the other tokens in `src/app/globals.css`). They have light and dark values, so they follow the system's light or dark mode. A fixed Tailwind colour (`amber-50`, `blue-500`, …) stays the same in both modes, so only use one when the design calls for it, and give it a `dark:` partner for everything it pairs with (fill, text, border), e.g. `bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-50`. Never mix a fixed background with theme text, or the reverse: one of them won't flip. Leave a colour fixed in both modes only where the code says why.
- Database: Drizzle ORM + PostgreSQL (`src/lib/db`).

## Development & Verification Commands

- Install: `npm install`
- Dev server: `npm run dev`
- Verification suite (run before finalizing code):
  - Lint: `npm run lint`
  - Typecheck: `npm run typecheck`
  - Format: `npm run format:check`

## Agent Behavior & Safety

- **No speculative edits:** If a requested change touches `src/lib/db` or `src/lib/schema` without explicit instruction, stop and ask.
- **Error recovery:** If `npm run typecheck` fails after an edit, fix the types before suggesting the task is complete. Do not disable strict TypeScript checks or use `any`.
- **Refactoring rule:** Edit only files related to the specific feature request. Do not refactor unrelated codebase components.

## Commits & PRs

- **Plan first.** For anything beyond a one-file change, list the planned commits before writing code.
- **One logical change per commit**, ideally under ~200 changed lines. Never mix a refactor, a rename or a formatting change with a feature or fix — give each its own commit.
- **Commit after each step works.** Run `npm run lint && npm run typecheck && npm run format:check` before _every_ commit, not only at the end.
- **One feature per PR.** If work spans two features or touches `src/lib/`, split it into separate PRs (the `lib` change first).
- **Stay current.** Rebase on `origin/main` before starting work and before opening a PR.
- **Next.js-managed block:** if `next dev` re-adds the block above, commit it on its own as `chore: update next.js agent rules`, never mixed into feature commits.
