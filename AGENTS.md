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
