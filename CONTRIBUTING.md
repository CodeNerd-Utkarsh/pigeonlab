# Contributing to PigeonLab

Thanks for helping! PigeonLab is MIT-licensed; by contributing you agree your work is released under the same license.

## Branches

```
feature branch ──PR──▶ develop ──PR (release)──▶ main
```

- **`develop`** is the integration branch and the repo's default. **Every PR targets `develop`.**
- **`main`** holds released code. It only accepts PRs **from `develop`**; CI fails any other source branch.
- Neither branch accepts direct pushes. Both require the **`ci`** check to pass and the PR branch to be up to
  date before merging. These rules apply to maintainers too.

## Workflow

1. Pick an issue from the [project board](https://github.com/users/CodeNerd-Utkarsh/projects/7).
2. Branch from `develop`: `<area>/<issue>-<slug>`, for example `engine/7-send-request`.
3. Open a PR into `develop`. Name the issue (`Closes #7`) and the spec requirement IDs it covers.
4. Wait for **CI** to go green: lint and formatting, then typecheck, tests, build and a smoke test on Windows,
   macOS and Linux.
5. Squash-merge. The branch is deleted automatically.

## Local checks

```bash
npm install
npm run lint
npm run format:check   # npm run format to fix
npm run typecheck
npm test
npm run build
```

Dependencies come from the public npm registry (pinned in `.npmrc`). Before committing, check that
`package-lock.json` contains no other registry URLs.
