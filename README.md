# PigeonLab

[![CI](https://github.com/CodeNerd-Utkarsh/pigeonlab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CodeNerd-Utkarsh/pigeonlab/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/CodeNerd-Utkarsh/pigeonlab)](https://github.com/CodeNerd-Utkarsh/pigeonlab/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**A free, open-source API client that runs on your own machine.** Build HTTP requests, send them, and see
everything that comes back: status, headers, cookies, a pretty-printed body and a timing breakdown. Keep your
requests as plain JSON in git. No accounts, no cloud, no telemetry.

> *Like RFC 1149 ("IP over Avian Carriers"), but your packets actually arrive.*

![PigeonLab: sending requests from the sample workspace](docs/media/demo.gif)

**[User guide](docs/user-guide.md)** · **[Install](#install)** · **[Project board](https://github.com/users/CodeNerd-Utkarsh/projects/7)** ·
**[Spec](docs/spec.md)** · **[How this was built](#how-this-was-built)**

## Why PigeonLab

- **Runs locally, works everywhere.** The UI runs in your browser, and a small server on your machine sends the
  real requests. There are no CORS errors, and `localhost`, internal and VPN-only APIs just work.
- **Your data stays yours.** Collections and environments are plain JSON files, one per request, in a folder you
  can commit to git and review in pull requests. Secret values live in a separate, git-ignored folder.
- **One command to install** on Windows, macOS and Linux, needing only git and Node.js.
- **Fast with real data.** 10 MB responses and workspaces with 1,000 requests stay responsive.

## Features

| | |
| --- | --- |
| **Requests** | Any method (or a custom one); params synced with the URL; headers; JSON, XML and text bodies with highlighting, form URL-encoded, multipart with files, binary; Basic, Bearer and API-key auth; per-request timeout, redirects, TLS verification, proxy and extra CA certificates |
| **Responses** | Status, time and size; Pretty, Raw, Hex and sandboxed Preview; JSON path under the cursor; search; headers and parsed cookies; a DNS → connect → TLS → first byte → download timing breakdown; save to file; clear explanations of network errors |
| **Collections** | Workspaces as folders of JSON; collections and folders that pass auth, headers and variables down to their requests; rename, duplicate, move; changes on disk (for example `git pull`) picked up live |
| **Variables** | `{{variables}}` in every field, highlighted, with values on hover; request → folder → collection → environment → globals; secret values kept out of the workspace; `{{$uuid}}`, `{{$timestamp}}`, `{{$isoDate}}`, `{{$randomInt}}` |
| **Interop** | cURL import (bash and Windows quoting; paste into the URL field); export as cURL, `fetch` or Python `requests`; whole collections as a shareable bundle |
| **Workflow** | Tabs that survive a reload; history with search and re-run; command palette (⌘K) with fuzzy search over every request; keyboard shortcuts; a sample workspace on first run that works offline |
| **Quality** | Light and dark themes; WCAG 2.1 AA contrast; keyboard-only use; reduced motion; clean axe accessibility scans |

| Light | Dark |
| --- | --- |
| ![Main view, light](docs/media/main-light.png) | ![Main view, dark](docs/media/main-dark.png) |
| ![Command palette](docs/media/command-palette.png) | ![Code export](docs/media/code-export.png) |
| ![cURL import](docs/media/curl-import.png) | ![History](docs/media/history.png) |

New to it? The **[user guide](docs/user-guide.md)** walks through every screen. It's also linked from **Help** in
the app.

## Install

macOS / Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.ps1 | iex
```

Requires **git** and **Node.js 22 or later** (LTS recommended). The script checks for both and stops with a
download link if either is missing; it never installs them for you. It then clones PigeonLab into `~/pigeonlab`
(`%USERPROFILE%\pigeonlab` on Windows), installs, builds, starts it and opens your browser. It will not overwrite
an existing folder.

| Setting (environment variable) | Default |
| --- | --- |
| `PIGEONLAB_DIR`: where to install | `~/pigeonlab` |
| `PIGEONLAB_REF`: branch or tag to install | `main` |
| `PIGEONLAB_NO_START=1`: install without starting | starts |

For example: `curl -fsSL …/install.sh | PIGEONLAB_DIR=~/tools/pigeonlab bash`.

To update: `node ~/pigeonlab/scripts/setup.mjs update`. To uninstall: `node ~/pigeonlab/scripts/setup.mjs uninstall`
(removes the folder the installer created; add `--purge` to delete your data too).

## Run from source

Requires **Node.js 22 or later** (LTS recommended).

```bash
git clone https://github.com/CodeNerd-Utkarsh/pigeonlab.git
cd pigeonlab
npm install
npm start          # builds if needed, serves http://127.0.0.1:5199 and opens your browser
```

`npm start` runs `node scripts/setup.mjs start`. The setup script also has:

| Command | What it does |
| --- | --- |
| `node scripts/setup.mjs install` | Install dependencies, build, create the data folder, then start |
| `node scripts/setup.mjs update` | `git pull`, reinstall and rebuild |
| `node scripts/setup.mjs uninstall` | Remove dependencies and build output; add `--purge` to delete your data too |

Options: `--no-open` (don't open the browser), `--no-start` (install only), `--yes` (skip the uninstall prompt).
If port 5199 is busy, the next free port is used. Set `PIGEONLAB_PORT` to choose one, and `PIGEONLAB_DATA_DIR`
to move the data folder (default `~/.pigeonlab`, or `%APPDATA%\PigeonLab` on Windows).

Development:

| Command | What it does |
| --- | --- |
| `npm run dev:server` | API server on port 5199, restarting on changes |
| `npm run dev` | UI dev server with hot reload (proxies `/api` to port 5199) |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run test:e2e` | End-to-end tests in Chrome (Playwright) |
| `npm run media` | Regenerate the screenshots and GIF in `docs/media/` |
| `npm run ci:local` | Every CI step, locally, before a PR |
| `npm run typecheck` | TypeScript checks for every package |
| `npm run lint` / `npm run format` | ESLint; Prettier (formats code, not Markdown) |

Layout: `packages/engine` (request engine, no UI or server dependencies), `apps/server` (Fastify local server),
`apps/web` (React + Vite UI).

## How it works

```mermaid
flowchart LR
    subgraph Browser
      UI["React UI<br/>(apps/web)"]
    end
    subgraph Your machine
      S["Local server, Fastify<br/>(apps/server)<br/>127.0.0.1 only"]
      E["Request engine<br/>(packages/engine)"]
      W[("Workspace folder<br/>JSON files in git")]
      D[("Data folder<br/>history, recent")]
    end
    API["The API you're calling<br/>(internet, localhost, VPN)"]
    UI -- "POST /api/send<br/>session token, Origin and Host checked" --> S
    S --> E
    E -- "real HTTP(S) request" --> API
    API -- "response" --> E
    E -- "status, headers, body, timings" --> S --> UI
    S <--> W
    S <--> D
```

1. When you press **Send**, the browser doesn't call the API itself. It posts the request to the PigeonLab server
   on your machine (`/api/send`).
2. The server only listens on `127.0.0.1`. It accepts a call only with the right **Origin** and **Host** headers and
   the **session token** the page got at load time, so other websites can't use it to reach your network.
3. The engine resolves variables and inherited auth, then sends the real request with Node's HTTP stack. It
   measures each phase (DNS, connect, TLS, first byte, download), follows redirects by your settings, and returns
   everything to the UI.
4. Workspaces are read and written as files: one JSON file per request, with secret values split out into
   `.pigeonlab/` (mode `0600`, git-ignored). History stays in your data folder, outside any workspace.

**Logging.** The server logs structured JSON (or readable lines in a terminal) with [pino](https://getpino.io).
Redaction is enforced by the logger itself: auth, cookie and token headers, bodies, query strings and secret fields
are censored, whatever a call site passes. Each API call has a request id (`X-Request-Id`). Set
`PIGEONLAB_LOG_LEVEL` and `PIGEONLAB_LOG_FORMAT` to change the level and format.

### Workspace format

```
My Workspace/
├── pigeonlab.json                    # { "pigeonlab": 1, "type": "workspace", "name": …, "variables": […] }
├── collections/getting-started/
│   ├── collection.json               # auth, headers and variables inherited by everything inside
│   ├── 1-say-hello.request.json      # one file per request: method, url, params, headers, body, auth, settings
│   └── auth-examples/folder.json
├── environments/local.env.json       # secret values blank here…
└── .pigeonlab/env-local.secrets.json # …and stored here, git-ignored
```

Files are versioned (`"pigeonlab": 1`), validated on read with clear errors, written atomically, and serialized
with stable key order, so diffs stay small. The full format is in the [spec](docs/spec.md).

## Tech stack

| Part | Built with |
| --- | --- |
| Language | TypeScript (strict) across every package, npm workspaces |
| Engine (`packages/engine`) | Node.js `http`/`https`/`tls` for exact timings, redirects, proxy and CA control; no UI or server dependencies, so a desktop app could reuse it |
| Server (`apps/server`) | Fastify 5, pino logging with redaction |
| UI (`apps/web`) | React 19, Vite, CodeMirror 6, CSS modules on a token-based design system, lucide icons |
| Tests | Vitest (engine, server and UI units), Playwright (end-to-end in Chrome), axe-core (accessibility) |
| Tooling | ESLint, Prettier, GitHub Actions, actionlint, shellcheck |

Why these choices: [ADR 0001](docs/adr/0001-stack.md).

## Security

- The server binds to **127.0.0.1** only, never to your network.
- Every API call needs the per-launch **session token**, and **Origin** and **Host** must match. This blocks
  cross-site requests and DNS rebinding.
- Workspace paths are confined to the workspace folder (no path traversal).
- HTML responses are previewed in a sandboxed frame with scripts disabled.
- **Secrets:** secret variables never enter workspace files, and code export warns before including them. Logs
  never contain bodies, header values, query strings or secrets.
- These rules have automated tests.

## Testing

- **Unit and integration (Vitest):** the engine, including real HTTP, TLS, proxy and redirect servers; the server's
  security, workspace store, history and logging; and the UI's models and components.
- **End to end (Playwright, `npm run test:e2e`):** first run, cURL import, history, saving to a collection, and the
  command palette, in a real Chrome against the built app.
- **Accessibility:** axe-core scans in light and dark; keyboard-only flows; contrast checked in unit tests.
- **Performance:** checked against 10 MB responses and 1,000 saved requests (see [#81](https://github.com/CodeNerd-Utkarsh/pigeonlab/pull/81)).
- **CI** (GitHub Actions) runs `npm ci`, `npm test` and `npm run build` on every pull request. `npm run ci:local`
  runs the full set locally: lint, format, typecheck, tests, build, a smoke test and a real install.

## How this was built

PigeonLab was planned and built in public, in five days (23–27 December 2026), one issue at a time.

- **[Project board](https://github.com/users/CodeNerd-Utkarsh/projects/7):** every task from first plan to release,
  with its status. Open it to see how the project started and finished.
- **Plan first:** a [spec](docs/spec.md) with numbered requirements (FR-…, NFR-…), a
  [delivery plan](docs/delivery-plan.md) and an [ADR](docs/adr/0001-stack.md) for the stack, all before any code.
- **Milestones:**

  | Milestone | What it delivered |
  | --- | --- |
  | [M0 · Foundations](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/1?closed=1) | Repo, CI, lint, the engine with timings, the secure local server, one-command install |
  | [M1 · Send a request](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/2?closed=1) | Request builder, bodies and auth, response viewer, history, errors, tabs |
  | [M2 · Organize](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/3?closed=1) | Workspace format, collections sidebar, environments and variables, secrets |
  | [M3 · Interop](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/4?closed=1) | cURL import, code export, collection bundles |
  | [M4 · Polish + v1.0](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/5?closed=1) | Command palette, accessibility, sample workspace, performance, logging, E2E tests, docs, release |

- **One flow for every change:** issue → branch (`feat/24-command-palette`) → pull request to `develop`
  → green CI → squash merge → release pull request from `develop` to `main`. Nothing was pushed to `main`
  directly, and every pull request closes its issue and appears on the board.
- **By the numbers:** about 40 issues and 45 pull requests, each with what was tested by hand on localhost.
- **Built with** [Claude Code](https://claude.com/claude-code) as a pair programmer: planning, code, tests and
  reviews, with every change going through the same issue and PR flow.

## Roadmap

Ideas after v1.0, open for discussion: a desktop app reusing the engine, GraphQL and WebSocket requests,
scripting (pre-request and tests), OpenAPI and Postman import, and OAuth 2.0 flows.

## Docs

- [User guide](docs/user-guide.md): how to use every screen
- [Spec](docs/spec.md): goals, architecture, requirements, on-disk format, security
- [Delivery plan](docs/delivery-plan.md): milestones M0–M4 and the task list
- [Contributing](CONTRIBUTING.md): branch and PR flow, local checks, end-to-end tests, media

## License

[MIT](LICENSE): free for anyone to use, change and share.
