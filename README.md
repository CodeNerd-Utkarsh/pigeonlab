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
