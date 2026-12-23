# ADR 0001: Technology stack

| | |
| --- | --- |
| **Status** | Accepted · 2026-12-23 |
| **Issue** | #1 |
| **Discussion** | [#30](https://github.com/CodeNerd-Utkarsh/pigeonlab/discussions/30) |

## Context

The spec ([`spec.md`](../spec.md)) fixes Node.js as the runtime and leaves the UI and server frameworks
open (§10). The choice is shaped by these constraints:

- **Only git + Node.js LTS are required** (FR-INS-1). The installer must not need anything else.
- **Windows, macOS and Linux** are equal targets for users (NFR-OS). CI itself runs on Linux; see NFR-OS for how the
  other OSes are checked.
- **`packages/engine` has no UI or server dependencies**, so a future desktop app can reuse it (§4).
- **Exact timing phases:** DNS, TCP connect, TLS handshake, time to first byte, download (FR-RES-2), plus full
  control of redirects, TLS verification, proxy and custom CA (FR-REQ-6).
- **Local server security:** Origin/Host checks and a session token on every request (FR-SRV-2).
- **Large responses:** the UI stays responsive with 10 MB bodies (NFR-PERF).

## Decision

| Layer | Choice |
| --- | --- |
| Language | **TypeScript** (strict) in every package |
| Monorepo | **npm workspaces**: `packages/engine`, `apps/server`, `apps/web` |
| Request engine | **`node:http` / `node:https`** directly |
| Local server | **Fastify** |
| UI | **React + Vite** |
| Code editors / body viewer | **CodeMirror 6** |
| Styling | **CSS custom properties** for design tokens + **CSS Modules** |
| Unit and integration tests | **Vitest** |
| E2E tests | **Playwright** |

Also decided in the same discussion (spec §10, questions 2 and 3):

- **Default port `5199`**, falling back to the next free port (FR-INS-5).
- **First-run sample workspace** is created, and its sample requests target a **built-in echo endpoint on the local
  server**, so the sample works offline and the app makes no outbound calls the user did not send (FR-SRV-5).

## Rationale

- **npm workspaces** over pnpm/yarn/Turborepo: npm ships with Node, so the installer gains no prerequisite.
- **`node:http`/`node:https`** over `fetch`/undici: socket events (`lookup`, `connect`, `secureConnect`, first
  `data`) give each timing phase directly. Redirects are followed manually so the chain can be recorded (FR-RES-6).
  Proxy and CA handling go through agents we control. It is built into Node, so the engine stays dependency-light
  and reusable.
- **Fastify** over Hono or plain `node:http`: mature on Node, an `onRequest` hook is a natural home for the
  Origin/Host/token checks, schema validation for the JSON API, and `@fastify/static` serves the built UI.
- **React + Vite**: the largest ecosystem for data tables, resizable panels and accessible primitives
  (NFR-A11Y); Vite gives fast builds, which matters because `setup.mjs` builds on the user's machine.
- **CodeMirror 6** over Monaco: much smaller bundle, modular language support, and viewport-based rendering that
  copes with large bodies.
- **CSS custom properties + CSS Modules**: tokens drive light and dark themes (FR-UI-2) with no runtime cost and
  no extra build tooling beyond what Vite already supports.
- **Vitest + Playwright**: one test runner across all packages; Playwright runs headless in CI.

## Consequences

- The engine package implements redirects, timeouts, cancellation (`AbortSignal`), proxy and CA handling itself.
  That is more code than calling `fetch`, but it is the only way to meet FR-RES-2 and FR-RES-6 exactly.
- The UI depends only on the server's JSON API, so swapping the UI framework later would not affect the engine or
  the server.
- The desktop app (v2+) can import `packages/engine` directly and skip the server.
- Dependencies are kept small: every new runtime dependency needs a line in the PR explaining why.
