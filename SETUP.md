# One-time GitHub setup (for the org owner)

Work through this once, in order. It takes about 30 minutes.

## 0. The free-plan catch (read first)

On **GitHub Free**, a **private repo in an organization** gets none of these:

| Feature | Free org, private repo | GitHub Team (free for students) |
| --- | --- | --- |
| Branch protection / rulesets (block pushes to `main`, require review + CI) | ❌ | ✅ |
| CODEOWNERS auto-review requests | ❌ (file is ignored) | ✅ |
| Auto-merge | ❌ | ✅ |
| Actions minutes (private repos) | 2,000/month | 3,000/month |
| Dependabot alerts + security updates | ✅ | ✅ |
| Issues, Projects, Discussions, Actions, templates | ✅ | ✅ |
| GitHub secret scanning / CodeQL on private repos | ❌ (paid add-on) | ❌ (paid add-on) |

These fail **silently**: the settings page just says "upgrade". So step 1 matters.

## 1. Get GitHub Team for free through GitHub Education

1. Apply for the **GitHub Student Developer Pack** at <https://education.github.com/pack> with your school email (SUTD or Tampere). Upload proof of enrolment if asked. Approval can take a few days.
2. Once approved, create the org: **+ → New organization → Free**.
3. Open the **GitHub Education dashboard** (<https://education.github.com>). Look for **"Upgrade your academic organizations"** and click **Upgrade to GitHub Team** next to your org.
   - If that option doesn't appear, GitHub's docs route club/team upgrades through a teacher or staff member applying for GitHub Education. Ask your course lead or supervisor, or open a GitHub Education support ticket.
4. Each teammate should also claim the Student Pack. They get Pro and Copilot on their own accounts.

**If the upgrade doesn't come through:** everything else here still works. Treat step 4 as a team agreement instead of a hard rule, and lean on the git hooks and CI (they run on any plan). Alternatively, create the repo under a personal account with Student Pack Pro. Pro unlocks branch protection on personal private repos, but teammates are outside collaborators with no org roles.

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

```bash
git switch -c chore/scaffold-app
# create-next-app refuses non-empty folders, so scaffold next door and copy in
# (the -n flag keeps our README, .gitignore etc. instead of overwriting them)
npx create-next-app@latest ../scaffold-tmp --ts --eslint --app --src-dir --use-npm --no-git
cp -rn ../scaffold-tmp/. .
rm -rf ../scaffold-tmp node_modules && npm install
# Then open .gitignore and merge in any lines from Next's version you want (e.g. next-env.d.ts, .vercel)

npm i -D prettier husky lint-staged
npx husky init
echo "npx lint-staged" > .husky/pre-commit
```

Add to `package.json`:

```json
"scripts": {
  "typecheck": "tsc --noEmit",
  "format": "prettier --write .",
  "format:check": "prettier --check ."
},
"lint-staged": {
  "*.{ts,tsx,js,jsx}": ["eslint --fix", "prettier --write"],
  "*.{json,md,css,yml,yaml}": ["prettier --write"]
}
```

Commit, push, open a PR titled `chore: scaffold Next.js app`, wait for CI to go green, squash-merge it. **Then** import the rulesets (step 4).

## 4. Repo settings

**Repo → Settings → General**

- Pull Requests:
  - ✅ Allow squash merging. Default commit message: **Pull request title and description**.
  - ❌ Allow merge commits, ❌ Allow rebase merging
  - ✅ Always suggest updating pull request branches
  - ✅ Allow auto-merge (Team plan only)
  - ✅ Automatically delete head branches
- Features: ✅ Issues, ✅ Projects, ✅ Discussions (optional). ❌ Wiki (keep docs in the repo).

**Repo → Settings → Rules → Rulesets → New ruleset → Import a ruleset**, once per file:

- `.github/rulesets/main.json` on `main`:
  - a PR with 1 approval, stale approvals dismissed on new pushes, all review threads resolved
  - squash-only, linear history, no force-push, no deletion
  - passing checks: `secret-scan`, `app`, `pr-title`
- `.github/rulesets/tags.json` makes `v*` release tags admin-only to create and impossible to move or delete.

Import `main.json` **after** the first PR (step 3b) has run CI. GitHub only recognises status check names it has already seen.

Repo admins can bypass the ruleset for emergencies. Every bypass shows up in the audit log.

Once there are real `@handles` in `.github/CODEOWNERS`, consider turning on **Require review from Code Owners** in the ruleset.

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
- Turn on the built-in workflows: *Item closed → Done*, *PR merged → Done*, *Item added → Backlog*.
- Labels: `bug`, `enhancement`, `triage`, `blocked`, `good first issue`, plus area labels such as `area:ui`, `area:editor`, `area:llm`, `area:3d`.
- Milestones: one per sprint or project deadline.

## 7. Onboard the team

Send everyone:
1. Enable 2FA on GitHub, accept the org invite, and claim the Student Pack.
2. Clone the repo and follow **README → Getting started**.
3. Read **CONTRIBUTING.md** (5 minutes).
4. Make a first tiny PR, such as adding their name to the team table in the README, to practise the whole flow end to end.
