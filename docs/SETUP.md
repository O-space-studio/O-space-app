# One-time GitHub setup (for the org owner)

Work through this once, in order. It takes about 30 minutes.

## 0. The free-plan catch (read first)

On **GitHub Free**, a **private repo in an organization** gets none of these:

| Feature                                                                    | Free org, private repo | GitHub Team (free via GitHub Education, see step 1) |
| -------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------- |
| Branch protection / rulesets (block pushes to `main`, require review + CI) | ❌                     | ✅                                                  |
| CODEOWNERS auto-review requests                                            | ❌ (file is ignored)   | ✅                                                  |
| Auto-merge                                                                 | ❌                     | ✅                                                  |
| Actions minutes (private repos)                                            | 2,000/month            | 3,000/month                                         |
| Dependabot alerts + security updates                                       | ✅                     | ✅                                                  |
| Issues, Projects, Discussions, Actions, templates                          | ✅                     | ✅                                                  |
| GitHub secret scanning / CodeQL on private repos                           | ❌ (paid add-on)       | ❌ (paid add-on)                                    |

These fail **silently**: the settings page just says "upgrade". So step 1 matters.

## 1. Get GitHub Team for free through GitHub Education

**Important:** the Student Developer Pack upgrades your _personal account_ to GitHub Pro. It does **not** upgrade the organization. The org upgrade is a separate request.

1. Apply for the **GitHub Student Developer Pack** at <https://education.github.com/pack> with your school email. Upload proof of enrolment if asked.
2. Create the org: **+ → New organization → Free**.
3. Request the org upgrade, in this order:
   1. **Student request:** submit the education organization request form at <https://education.github.com/discount_requests/organization>, describing it as a university team project. (Community reports say this works for students and clubs, but the form has been unavailable at times.)
   2. **Faculty request:** GitHub's official docs support verified faculty applying for GitHub Team for teaching or research. Ask your course lead or supervisor to apply for this org.
4. Check it worked: **Org → Settings → Billing and licensing** should show **GitHub Team**.
5. Each teammate should claim the Student Pack too, for Pro and Copilot on their own accounts.

**Until the upgrade comes through:** everything except steps marked _(Team plan)_ still works. Treat "always open a PR, never push to `main`" as a team rule, and rely on the git hooks and CI (they run on any plan).
**Last resort:** transfer the repo to a personal account that has Pro (Repo → Settings → Danger zone → Transfer). Pro supports rulesets on personal private repos, but teammates become collaborators with no org teams or roles.

## 2. Organization settings

**Org → Settings**

- **Authentication security:** ✅ Require two-factor authentication.
- **Member privileges:**
  - Base permissions: **Read** (grant Write per repo through a team)
  - Repository creation: owners only (keeps the org tidy)
  - Repository forking: off for private repos
- **Teams:** create `core` (everyone, **Write** on the repo). Keep yourself plus one backup person as **Owners**. Two owners means you're never locked out if one person is unavailable.

## 3. Create the repo and push these files

```bash
# In an empty folder containing these starter files:
git init -b main
git add .
git commit -m "chore: initial repo scaffolding"
gh repo create YOUR-ORG/YOUR-REPO --private --source=. --push
```

(No `gh`? Create an **empty** repo in the web UI with no README, .gitignore or license, then `git remote add origin ...` and `git push -u origin main`.)

This first push goes straight to `main`. That's fine: there's nothing to protect yet.

### 3b. Scaffold the app as the first PR

This first PR also shows the team the workflow they'll use from now on.

It sets up Next.js plus the folder structure and guardrails described in README → Architecture.

```bash
git switch main && git pull
git switch -c chore/scaffold-app

# 1. Next.js app. create-next-app refuses non-empty folders, so scaffold next door and copy in.
#    cp -n keeps our README, .gitignore etc. instead of overwriting them.
npx create-next-app@latest ../scaffold-tmp --ts --eslint --app --src-dir \
  --import-alias "@/*" --use-npm --disable-git --yes
cp -rn ../scaffold-tmp/. .
rm -rf ../scaffold-tmp node_modules && npm install
# Open .gitignore and add lines from Next's version we don't have (e.g. next-env.d.ts, .vercel)

# 2. Runtime libraries the architecture relies on
npm i zod server-only

# 3. Dev tooling: formatting + git hooks
npm i -D prettier husky lint-staged
npx husky init
echo "npx lint-staged" > .husky/pre-commit

# 4. Feature-based folder skeleton (see README → Folder layout)
mkdir -p src/features src/lib/schema src/lib/llm src/lib/db
touch src/features/.gitkeep src/lib/db/.gitkeep
```

Create two small starter files so the conventions exist from day one:

`src/lib/schema/index.ts`: the shared layout model. The team fleshes this out in the first sprint.

```ts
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
```

`src/lib/llm/index.ts`: the single entry point for LLM calls. The provider call is added once the provider is chosen.

```ts
import "server-only";
import type { z } from "zod";

/**
 * The ONLY way features should call an LLM.
 * Keeps the API key server-side and validates output against a schema.
 */
export async function generateStructured<T extends z.ZodTypeAny>(opts: {
  prompt: string;
  schema: T;
}): Promise<z.infer<T>> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error("LLM_API_KEY is not set");

  // TODO: call the provider here, with a timeout and a max-token limit
  const raw: unknown = await Promise.reject(
    new Error("LLM provider not wired up yet"),
  );

  return opts.schema.parse(raw); // never return unvalidated model output
}
```

In `package.json`, change `"name": "scaffold-tmp"` to `"name": "spatial-studio"`, then add (merging into the existing `scripts` block):

```json
"scripts": {
  "typecheck": "next typegen && tsc --noEmit",
  "format": "prettier --write .",
  "format:check": "prettier --check ."
},
"lint-staged": {
  "*.{ts,tsx,js,jsx}": ["eslint --fix", "prettier --write"],
  "*.{json,md,css,yml,yaml}": ["prettier --write"]
}
```

Format everything once, since the generated files and our docs don't match Prettier's style yet and the CI `format:check` step would fail. Then check it all works:

```bash
npm run format
npm run lint && npm run typecheck && npm run format:check && npm run build
npm run dev    # open http://localhost:3000 to confirm the starter page loads
```

Recent versions of create-next-app also add `AGENTS.md` and `CLAUDE.md` (notes for AI coding tools). Keep them if the team uses those tools, otherwise delete them.

Then commit, push, open a PR titled `chore: scaffold Next.js app`, wait for CI to go green, and squash-merge it. **Then** import the rulesets (step 4).

## 4. Repo settings

**Repo → Settings → General**

- Pull Requests:
  - ✅ Allow squash merging. Default commit message: **Pull request title and description**.
  - ❌ Allow merge commits, ❌ Allow rebase merging
  - ✅ Always suggest updating pull request branches
  - ✅ Allow auto-merge _(Team plan)_
  - ✅ Automatically delete head branches
- Features: ✅ Issues, ✅ Projects, ✅ Discussions (needed for the "Questions & ideas" link on the new-issue page, or remove `contact_links` from `.github/ISSUE_TEMPLATE/config.yml`). ❌ Wiki (keep docs in the repo).

These settings work on the Free plan, so do them now.

_(Team plan)_ **Repo → Settings → Rules → Rulesets → New ruleset → Import a ruleset**, once per file:

- `.github/rulesets/main.json` on `main`:
  - a PR with 1 approval, stale approvals dismissed on new pushes, all review threads resolved
  - squash-only, linear history, no force-push, no deletion
  - passing checks: `secret-scan`, `app`, `pr-title`
- `.github/rulesets/tags.json` makes `v*` release tags admin-only to create and impossible to move or delete.

Import `main.json` **after** the first PR (step 3b) has run CI. GitHub only recognises status check names it has already seen.

Repo admins can bypass the ruleset for emergencies. Every bypass shows up in the audit log.

CODEOWNERS routes shared-core changes (`src/lib/schema`, `src/lib/llm`, `src/lib/db`, `.github`) to the tech leads. To make that a hard requirement, turn on **Require review from Code Owners** in the ruleset. Feature folders fall back to `*`, so every PR would then need a tech lead's approval. Only turn it on if the team is fine with that.

## 5. Security (free parts)

**Repo → Settings → Advanced Security** (may be labelled "Code security")

- ✅ Dependency graph
- ✅ Dependabot alerts
- ✅ Dependabot security updates
- ✅ Private vulnerability reporting (if shown)

GitHub's own secret scanning isn't free on private repos. To cover that gap, **gitleaks** runs in CI (`secret-scan`) on every PR, and teammates can optionally run it locally (see CONTRIBUTING.md).

**Actions secrets:** keep real API keys (LLM provider, deploy tokens) in **Settings → Secrets and variables → Actions**. Never put them in code or `.env` files that get committed. Give each teammate a separate dev key where the provider allows it, so a leaked key can be revoked without breaking everyone else.

**Settings → Actions → General:** set workflow permissions to **Read repository contents** (least privilege).

## 6. Project board and labels

- **Org → Projects → New project → Board.** Columns: `Backlog`, `Ready`, `In progress`, `In review`, `Done`. Link it to the repo.
- Turn on the built-in workflows: _Item closed → Done_, _PR merged → Done_, _Item added → Backlog_.
- Labels: `bug`, `enhancement`, `triage`, `blocked`, `good first issue`, plus one label per feature (e.g. `feature:room-editor`, `feature:prompt-to-layout`) and `core` for changes to `src/lib`.
- Milestones: one per sprint or project deadline.

## 7. Onboard the team

Send everyone:

1. Enable 2FA on GitHub, accept the org invite, and claim the Student Pack.
2. Clone the repo and follow **README → Getting started**.
3. Read **README → Architecture**, especially the rules for server code, since everyone writes server code here, and **CONTRIBUTING.md** (5 minutes).
4. Make a first tiny PR, such as adding their name to the team table in the README, to practise the whole flow end to end.
