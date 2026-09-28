# Contributing

This is short on purpose. Please read it all.

## The flow

```
main ──●─────────●─────────●──   (always deployable, protected)
        \       /         /
         feat/floorplan-editor   (short-lived, 1–3 days)
```

1. **Pick or create an issue.** Assign yourself and move it to _In progress_ on the board.
2. **Branch off the latest `main`:**
   ```bash
   git switch main && git pull
   git switch -c feat/42-floorplan-editor
   ```
3. **Commit early and often.** Messages inside your branch can be messy; they get squashed.
4. **Open a PR early**, as a draft if it isn't finished. Put `Closes #42` in the description.
5. **CI must be green** and **one teammate must approve**.
6. **Squash and merge.** The branch is deleted automatically.

Never push directly to `main`. If you did it by accident, tell the team; don't force-push to fix it.

## Naming

| Thing    | Convention                                                  | Example                                             |
| -------- | ----------------------------------------------------------- | --------------------------------------------------- |
| Branch   | `type/issue-short-desc`                                     | `feat/42-room-generator`, `fix/57-cors-error`       |
| PR title | [Conventional Commits](https://www.conventionalcommits.org) | `feat(llm): generate room layouts from text prompt` |

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`, `style`, `revert`.
The PR title becomes the commit on `main`, and a CI check enforces the format.

## Keeping your branch up to date

```bash
git fetch origin
git rebase origin/main        # preferred: keeps history clean
# fix conflicts → git add <file> → git rebase --continue
git push --force-with-lease   # safe force-push to YOUR branch only
```

Can't get a rebase to work? `git merge origin/main` is fine too, since everything gets squashed anyway.

## Reviews

**As the author**

- Keep PRs small (under ~400 changed lines). Split big features behind a flag or into stacked PRs.
- Review your own diff first, and leave comments where the reasoning isn't obvious.
- For UI changes, add a screenshot or GIF.

**As a reviewer**

- Respond within **one working day**. Unreviewed PRs are the #1 team slowdown.
- Prefix optional comments with `nit:` so the author knows they aren't blockers.
- Approve once the change is correct and safe. It doesn't have to be how you would have written it.

## Local checks

Git hooks (Husky + lint-staged) are installed automatically by `npm ci`. On every commit they format and lint the files you changed. If a hook fixes something, run `git add` again and commit again.

Optional but recommended: install [gitleaks](https://github.com/gitleaks/gitleaks#installing) and run `gitleaks git --staged` before committing. CI runs the same scan on every PR anyway.

## Secrets and data

- Never commit `.env`, API keys, or client or user data. Use `.env.example` for variable names only.
- If a key does get committed: **revoke it immediately at the provider** first, then tell the team. Deleting the commit isn't enough.
- Large files (3D models, renders, datasets over 1 MB) go in Git LFS or cloud storage, not plain git.
- LLM API keys are only ever used server-side. Never use a `NEXT_PUBLIC_` variable for anything secret: those are shipped to the browser.

## Getting help

Stuck for more than ~30 minutes? Ask in the team chat or open a draft PR and tag someone. Asking early is always fine.
