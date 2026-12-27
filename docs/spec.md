# PigeonLab: a self-hosted API client that runs on your machine

> Started 2026-12-23. Spec version 0.2 (draft). Stack decided in [ADR 0001](adr/0001-stack.md): TypeScript, npm workspaces, Fastify, React + Vite.

## 1. Problem

Developers test HTTP APIs all day: they build a request, send it, read the response, save it, and send it again
against another environment. The popular API clients are excellent, but many now push accounts, cloud sync and
team plans. Browser-only clients are lighter, but the browser's CORS rules stop them from calling most APIs
or `localhost` directly.

**PigeonLab** is a free, open-source API client that anyone can **clone and run on their own machine with one
script**. The UI runs in the browser. A small local server sends the real HTTP requests, so there is no CORS problem,
`localhost` and VPN-only APIs just work, and nothing leaves the machine except the requests the user sends.

## 2. Users

Any developer, tester or student on **Windows, macOS or Linux** who wants a fast, private, no-account API client.

## 3. Goals and non-goals

### Goals (v1)

1. **One-command install** on all three operating systems: clone, install, build, run.
2. Build and send HTTP requests: any method, URL, query params, headers, body, auth.
3. See the full response: status, timing breakdown, size, headers, cookies, a pretty-printed or raw body.
4. **History** of every request sent.
5. **Collections** (folders of saved requests) and **environments** with `{{variables}}`.
6. **Files on disk:** collections and environments are plain JSON in a workspace folder that teams can commit to git. Secrets stay in a separate file that git ignores.
7. **cURL import and export**, and code snippets (cURL, JavaScript `fetch`, Python `requests`).
8. A professional, keyboard-friendly UI with light and dark themes.
9. **Private by default:** no accounts, no telemetry, no outbound calls except the user's own requests.

### Later (v2+), designed for but not built in v1

- Pre-request and test scripts in a sandbox (v2).
- OpenAPI import; collection runner (v2).
- GraphQL, WebSockets, server-sent events (v3).
- A desktop app (Tauri or Electron) reusing the same request engine, with no local server needed.

### Non-goals

- A hosted, multi-user web service; accounts; cloud sync; team billing.
- Mock servers, monitors, API design or documentation hosting.
- Copying any existing product's name, branding or look. PigeonLab has its own identity.

## 4. Architecture

```
Browser (UI)  ──HTTP + session token──▶  PigeonLab local server (127.0.0.1)  ──real HTTP(S)──▶  Target API
                                              │
                                              ├── request engine (package, no UI/server deps)
                                              └── workspace files (JSON on disk)
```

- **`packages/engine`**: builds the request, resolves variables, sends it and measures the timing phases. It has no browser or server dependencies, so a desktop app can reuse it later.
- **`apps/server`**: a small Node server. It serves the built UI and exposes a JSON API (send, history, workspace CRUD). It is the only part that touches the network and disk.
- **`apps/web`**: the browser UI.
- **`scripts/`**: `install.sh`, `install.ps1` and `setup.mjs` (see §5, FR-INS).

## 5. Functional requirements

IDs are referenced from `delivery-plan.md` and from GitHub issues.

### FR-INS: Install and run (all operating systems)

- **FR-INS-1** Bootstrap for macOS and Linux: `curl -fsSL <raw-url>/scripts/install.sh | bash`. Bootstrap for Windows: `irm <raw-url>/scripts/install.ps1 | iex`. Each checks for **git** and **Node.js LTS**, clones the repo to a default or chosen folder, and runs `node scripts/setup.mjs`.
- **FR-INS-2** If a prerequisite is missing, the script stops with a clear message and an OS-specific install link. It never installs Node silently.
- **FR-INS-3** `setup.mjs` is cross-platform and does everything after the bootstrap: install dependencies, build, create the data folder, then start.
- **FR-INS-4** Commands: `start` (run and open the browser), `update` (pull, reinstall, rebuild), `uninstall` (remove the app, and keep the user's data unless asked).
- **FR-INS-5** Port: a fixed default (`5199`), falling back to the next free port. The URL is printed, and the default browser opens on every OS.
- **FR-INS-6** A manual path is documented too: `git clone` → `npm install` → `npm start`.

### FR-REQ: Request builder

- **FR-REQ-1** Method: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, plus a custom method.
- **FR-REQ-2** URL with `{{variable}}` highlighting. Query params are edited as a key-value table kept in two-way sync with the URL.
- **FR-REQ-3** Headers as a key-value table, with enable/disable per row and name autocomplete.
- **FR-REQ-4** Body types: none, raw (JSON, text, XML) with syntax highlighting, `x-www-form-urlencoded`, `multipart/form-data` (text fields and files), binary file.
- **FR-REQ-5** Auth: none, Basic, Bearer token, API key (header or query), and inherit from the parent folder or collection.
- **FR-REQ-6** Settings per request: timeout, follow redirects (on or off, max count), verify TLS (on or off, with a warning), HTTP proxy (respects `HTTP(S)_PROXY`), custom CA certificate.
- **FR-REQ-7** Send with Ctrl/Cmd+Enter, and cancel a request in flight.
- **FR-REQ-8** Multiple requests open as tabs, with unsaved changes marked.

### FR-RES: Response viewer

- **FR-RES-1** Status code and text, total time, and size (headers and body).
- **FR-RES-2** Timing breakdown: DNS, TCP connect, TLS handshake, time to first byte, download.
- **FR-RES-3** Body views: pretty (JSON, XML, HTML formatted and highlighted), raw, a preview (rendered HTML in a sandboxed iframe, images), and hex for binary.
- **FR-RES-4** Search in the body; collapse and expand JSON; copy a value's path.
- **FR-RES-5** The response's headers and cookies, in tables.
- **FR-RES-6** The redirect chain, if any redirects were followed.
- **FR-RES-7** Save the response body to a file; copy it.
- **FR-RES-8** Large responses (over 10 MB) are truncated in the view, with an option to save them in full.

### FR-HIS: History

- **FR-HIS-1** Every request sent is recorded with its resolved URL, method, status, time and date.
- **FR-HIS-2** History is grouped by day and searchable. Open an entry to re-run it or save it to a collection.
- **FR-HIS-3** Retention is configurable (default: the last 1,000 entries); clear all.
- **FR-HIS-4** History is stored in the user data folder, not in the workspace, so it is never committed by mistake.

### FR-COL: Collections and workspace

- **FR-COL-1** A workspace is a folder. One app can open several workspaces, with a recent list.
- **FR-COL-2** Collections contain nested folders and requests: create, rename, duplicate, move (drag and drop) and delete.
- **FR-COL-3** Auth and headers can be set on a collection or folder and inherited by the requests inside it.
- **FR-COL-4** On-disk format: one JSON file per request, folders as directories, and a `collection.json` holding the collection's metadata. This keeps diffs small and merges easy in git. The format is versioned (`"pigeonlab": 1`).
- **FR-COL-5** Files are written atomically. Changes made outside the app (for example by `git pull`) are detected, and the app offers to reload.

### FR-ENV: Environments and variables

- **FR-ENV-1** Environments (for example Local, Staging, Prod) are files in `environments/`. One is active at a time.
- **FR-ENV-2** Variable scopes, in order of precedence: request > folder > collection > environment > global.
- **FR-ENV-3** `{{name}}` is resolved in the URL, params, headers, body and auth. Unresolved variables are highlighted before sending.
- **FR-ENV-4** Hover a variable to see its current value and where it comes from.
- **FR-ENV-5** **Secret variables:** marked as secret, masked in the UI, and stored only in `<workspace>/.pigeonlab/*.secrets.json`, which git ignores. File permissions are restricted to the user (`600`) on macOS and Linux.
- **FR-ENV-6** Built-in dynamic variables: `{{$uuid}}`, `{{$timestamp}}`, `{{$isoDate}}`, `{{$randomInt}}`.

### FR-IMP: Import and export

- **FR-IMP-1** Paste a cURL command to create a request (method, URL, headers, body, basic auth, `-k`, `-L`).
- **FR-IMP-2** Export any request as cURL (bash and Windows `cmd` quoting), JavaScript `fetch`, or Python `requests`.
- **FR-IMP-3** Export and import a whole collection as a single PigeonLab JSON bundle.
- **FR-IMP-4** *(v2)* Import OpenAPI 3.x, and import collections from other common API-client formats.

### FR-SRV: Local server and security

- **FR-SRV-1** Listens on `127.0.0.1` only. It is never reachable from the network unless the user opts in explicitly with a warning.
- **FR-SRV-2** **Protection against malicious websites:** a page open in the user's browser could try to use the local server. The server therefore checks that the `Origin` and `Host` headers are its own (which also blocks DNS rebinding), and requires a random session token created at startup.
- **FR-SRV-3** The server reads and writes only inside the open workspaces and the user data folder, so file paths cannot escape them (path traversal).
- **FR-SRV-4** Never logs request or response bodies, header values or secrets. Logs are structured (pino): JSON lines in production, readable lines on a terminal (`PIGEONLAB_LOG_FORMAT`, `PIGEONLAB_LOG_LEVEL`). Redaction is enforced by the logger (`redact` paths and serializers), not left to call sites, and a test logs fake secrets to prove none get through. Each API call has a request id (`X-Request-Id`) shared by every line it causes.
- **FR-SRV-5** No telemetry. The only outbound traffic is requests the user sends. Update checks happen only when `update` is run.

### FR-UI: Application shell

- **FR-UI-1** Layout: a sidebar (collections, history, environments), the request editor in tabs, and the response panel below or beside it (switchable). All panels are resizable.
- **FR-UI-2** Light and dark themes (following the OS setting by default).
- **FR-UI-3** Command palette (Ctrl/Cmd+K) and keyboard shortcuts for send, save, new tab and switching environment.
- **FR-UI-4** Every panel has empty, loading and error states. Network errors (DNS failure, refused, TLS, timeout) get a plain-language explanation.
- **FR-UI-5** Branding: the PigeonLab name and a pigeon logo. The default `User-Agent` is `PigeonLab/<version>` (and can be changed).

## 6. On-disk layout (proposed)

```
my-workspace/
├── pigeonlab.json                  # workspace name, format version, global variables
├── collections/
│   └── payments-api/
│       ├── collection.json         # name, auth, headers, variables
│       ├── auth/
│       │   ├── folder.json         # optional: folder name, auth, headers
│       │   └── login.request.json
│       └── list-payments.request.json
├── environments/
│   ├── local.env.json              # name, variables; the active one is chosen per user
│   └── staging.env.json
└── .pigeonlab/
    └── staging.secrets.json        # git-ignored, user-only permissions

<user data folder>/                 # e.g. ~/.pigeonlab or %APPDATA%\PigeonLab
├── settings.json
├── history/                        # never committed
└── recent-workspaces.json
```

## 7. Non-functional requirements

- **NFR-OS** Works on the latest Windows 11, macOS and Ubuntu LTS. CI runs `npm ci`, the tests and the build on `ubuntu-latest` for every PR. Lint, typecheck, a smoke test and a real install run locally before every PR (`npm run ci:local`). Windows and macOS are checked by hand before a release.
- **NFR-PERF** The UI stays responsive with 10 MB responses and 1,000 saved requests. Opening the app takes under 2 s after the first build.
- **NFR-UI** A consistent design system (type scale, spacing, colour tokens); WCAG 2.1 AA contrast; usable from 1024 px wide upward.
- **NFR-A11Y** Full keyboard navigation; screen-reader labels; respects `prefers-reduced-motion`.
- **NFR-SEC** FR-SRV requirements have automated tests (wrong Origin, wrong Host, missing token, path traversal).
- **NFR-TEST** Engine unit tests (variable resolution, body encodings, cURL parse and export, timings). Integration tests against a local test server. E2E tests for the main flows.
- **NFR-DOCS** README with install commands for each OS, a GIF of the main flow, and the on-disk format documented.

## 8. Fun touches

- The README nods to RFC 1149, "IP over Avian Carriers": *"Like RFC 1149, but your packets actually arrive."*
- A loading animation: a pigeon in flight while a request is pending.

## 9. Risks

- **Install friction on Windows** (execution policy, antivirus, long paths). Mitigation: a manual path, documented fixes, and the CI install job.
- **Security of a local server** (FR-SRV-2). Mitigation: Origin and Host checks, a token, and tests.
- **Scope creep** towards a full commercial suite. Mitigation: the v1 list in §3 is fixed; everything else goes in v2+.

## 10. Decisions (formerly open questions)

1. **UI and server frameworks:** decided in [ADR 0001](adr/0001-stack.md) (issue #1).
2. **Default port:** `5199`, falling back to the next free port.
3. **Default workspace:** on first run, create "My Workspace" with a sample collection. Its requests target a
   built-in echo endpoint on the local server, so the sample works offline and nothing leaves the machine.
