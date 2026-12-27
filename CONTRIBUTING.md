# Contributing to PigeonLab

Thanks for helping! PigeonLab is MIT-licensed; by contributing you agree your work is released under the same license.

## Branches

```
feature branch ──PR──▶ develop ──PR (release)──▶ main
```

- **`develop`** is the integration branch and the repo's default. **Every PR targets `develop`.**
- **`main`** holds released code. Release PRs into `main` come **from `develop`** (a convention, not enforced by CI).
- Neither branch accepts direct pushes. Both require the **`test`** check to pass. These rules apply to maintainers
  too.
- PRs into `develop` must be up to date with it and are **squash-merged**. Release PRs into `main` use a
  **merge commit**, so `develop` and `main` keep a shared history.

## Workflow

1. Pick an issue from the [project board](https://github.com/users/CodeNerd-Utkarsh/projects/7).
2. Branch from `develop`, named as in [Naming](#naming), for example `feat/7-send-request`.
3. Run **`npm run ci:local`** and fix anything it reports. It runs the same steps as CI, in the same order.
   Only then open a PR into `develop`. Name the issue (`Closes #7`) and the spec requirement IDs it covers.
4. Wait for **CI** to go green. It is deliberately small: `npm ci`, `npm test` and `npm run build` on Linux.
   Everything else (lint, formatting, typecheck, smoke test, install) is covered by `npm run ci:local` in step 3.
5. Squash-merge. The branch is deleted automatically.

## Naming

We follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) and name everything from it.

**Types:** `feat` (new behaviour), `fix` (bug fix), `docs`, `test`, `refactor` (no behaviour change), `perf`,
`build` (dependencies, packaging), `ci`, `chore` (anything else).
**Scopes:** the area: `engine`, `server`, `web`, `install`, `ci`, `docs`.

| What | Format | Example |
| --- | --- | --- |
| Issue title | Imperative, sentence case, no type prefix; type and area go in labels | `Send HTTP requests with any method, headers and query params` |
| Branch | `<type>/<issue>-<short-description>`: lowercase, kebab-case, at most ~40 characters | `feat/7-send-request` |
| Commit | `<type>(<scope>): <summary>`: imperative, lowercase, no full stop, at most 72 characters | `feat(engine): send requests with custom methods` |
| PR title | Same as a commit; it becomes the squash commit | `feat(engine): send HTTP requests (#7)` |
| PR body | `Closes #<issue>`, what changed, how it was checked, spec IDs | `Closes #7` … `Spec refs: FR-REQ-1..3` |
| Release PR | `develop` → `main`, titled `release: <version or summary>` | `release: v0.1.0` |
| Tag | SemVer with a `v` prefix, on `main` | `v0.1.0` |

Every issue has one **`type:*`** label (same names as the types above) and one or more **`area:*`** labels.

Breaking changes add `!` after the type (`feat(engine)!: …`) and a `BREAKING CHANGE:` footer.

## Local checks

Run everything CI runs, in one command:

```bash
npm run ci:local                 # add --skip-install if dependencies are already installed
```

It runs `npm ci`, actionlint (workflow files), ESLint, Prettier, shellcheck (`install.sh`), typecheck, tests, build,
a smoke test of the built app, and a real install from your last commit (`cat install.sh | bash`, a refused
second install, then uninstall). Windows-only steps (`install.ps1`) run in CI only.

It needs two tools that CI has: **actionlint** and **shellcheck**
(`brew install actionlint shellcheck` on macOS).

Individual steps: `npm run lint`, `npm run format:check` (`npm run format` to fix), `npm run typecheck`,
`npm test`, `npm run build`.

### End-to-end tests

`npm run test:e2e` builds the app and drives it in a real browser with [Playwright](https://playwright.dev)
(`e2e/`). The tests:

- Use your installed **Google Chrome**, so there's no browser download (`E2E_CHANNEL=msedge` or `chromium` to change it).
- Start the built server on port 5299 (`E2E_PORT` to change it), with a throwaway data folder.
- Call only the server's built-in echo endpoint, so they need no network.

They cover first run with the sample workspace, cURL import and history, saving into a collection, and the command
palette. Run them before a PR that touches the UI. They are not part of CI, which stays small on purpose.

### README media

`npm run media` regenerates the screenshots and the demo GIF in `docs/media/` with the same Playwright setup
(`e2e/media.spec.ts`; the GIF is encoded in JavaScript, so no ffmpeg is needed). Run it after visible UI changes and
commit the results.

Dependencies come from the public npm registry (pinned in `.npmrc`). Before committing, check that
`package-lock.json` contains no other registry URLs.
