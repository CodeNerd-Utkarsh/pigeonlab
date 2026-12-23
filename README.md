# PigeonLab

[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**A free, open-source API client that runs on your own machine.** Build HTTP requests, send them, and see
everything that comes back: status, headers, cookies, a pretty-printed body and a timing breakdown. No accounts,
no cloud, no telemetry.

> *Like RFC 1149 ("IP over Avian Carriers"), but your packets actually arrive.*

> **Status: planning.** The spec, delivery plan and [stack decision](docs/adr/0001-stack.md) are written. No code yet.

## Why PigeonLab

- **Runs locally, works everywhere.** The UI runs in your browser, and a small local server sends the real requests.
  There are no CORS errors, and `localhost`, internal and VPN-only APIs just work.
- **Your data stays yours.** Collections and environments are plain JSON files in a folder you can commit to git.
  Secrets live in a separate file that git ignores.
- **One command to install** on Windows, macOS and Linux.

## Install (planned)

macOS / Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.ps1 | iex
```

Requires **git** and **Node.js LTS**. The script checks for both, then clones, installs, builds and starts PigeonLab.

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
| `npm run typecheck` | TypeScript checks for every package |
| `npm run lint` / `npm run format` | ESLint; Prettier (formats code, not Markdown) |

Layout: `packages/engine` (request engine, no UI or server dependencies), `apps/server` (Fastify local server),
`apps/web` (React + Vite UI).

## v1 features (planned)

- Request builder: any method, params, headers, JSON/form/multipart/binary bodies, Basic/Bearer/API-key auth
- Response viewer: pretty/raw/preview/hex, headers, cookies, redirects, DNS → TLS → first-byte timings
- History, collections and folders, environments with `{{variables}}` and secret values
- cURL import and export; code snippets for `fetch` and Python `requests`

## Docs

- [Spec (`docs/spec.md`)](docs/spec.md): goals, architecture, functional requirements, on-disk format, security
- [Delivery plan (`docs/delivery-plan.md`)](docs/delivery-plan.md): milestones M0–M4 and the task list

## License

[MIT](LICENSE): free for anyone to use, change and share.
