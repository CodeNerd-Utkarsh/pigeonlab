# PigeonLab: Delivery Plan

| | |
| --- | --- |
| **Version** | 0.1 · 2026-12-23 (draft) |
| **Spec** | [`spec.md`](spec.md) (requirement IDs referenced below) |
| **Tracking** | [Issues](https://github.com/CodeNerd-Utkarsh/pigeonlab/issues) (task N = issue #N) · [Milestones](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestones) · [Project board](https://github.com/users/CodeNerd-Utkarsh/projects/7) · [Planning discussion](https://github.com/CodeNerd-Utkarsh/pigeonlab/discussions/30) |

This is a living document: update it in the same PR as any change to scope or order.
The stack is decided in [ADR 0001](adr/0001-stack.md): TypeScript, npm workspaces, Fastify, React + Vite, Vitest, Playwright.

## 1. Milestones (v1)

Progress is tracked on GitHub, not in this file: each milestone links to its issues, and the
[project board](https://github.com/users/CodeNerd-Utkarsh/projects/7) shows what is in progress.

| Milestone | Goal (exit criteria) |
| --- | --- |
| [**M0 · Foundations**](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/1) | Stack chosen; skeleton runs; CI green; one-command install works on Windows, macOS and Linux |
| [**M1 · Send a request**](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/2) | Build any HTTP request, send through the local server, see the full response with timings; history; server hardened |
| [**M2 · Organize**](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/3) | Workspaces on disk; collections and folders; environments, variables and secrets |
| [**M3 · Interop**](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/4) | cURL import and export; code snippets; collection bundles |
| [**M4 · Polish + v1.0**](https://github.com/CodeNerd-Utkarsh/pigeonlab/milestone/5) | Command palette, shortcuts, themes, accessibility, sample workspace, docs; v1.0 release |

v2 milestones (scripts and tests, OpenAPI import, collection runner) are planned after v1.0.

## 2. Task list (become GitHub issues)

### M0 · Foundations
1. Decide and record the stack (ADR `docs/adr/0001-stack.md`). *Spec §10*
2. Repo skeleton: `packages/engine`, `apps/server`, `apps/web`; `npm start`. *Spec §4, FR-INS-6*
3. Design tokens, logo and app shell layout. *FR-UI-1, FR-UI-2, FR-UI-5, NFR-UI*
4. CI: install, test and build on every PR (Linux); lint, typecheck and smoke test in `npm run ci:local`. *NFR-OS, NFR-TEST*
5. `setup.mjs`: install, build, start, update, uninstall; port fallback; open browser. *FR-INS-3..5*
6. Bootstrap scripts `install.sh` + `install.ps1`, with prerequisite checks; real install tested by `npm run ci:local` and by hand on Windows. *FR-INS-1, FR-INS-2, NFR-OS*

### M1 · Send a request
7. Engine: build and send requests (all methods, headers, query params). *FR-REQ-1..3*
8. Engine: body encodings (raw, urlencoded, multipart, binary). *FR-REQ-4*
9. Engine: auth (Basic, Bearer, API key). *FR-REQ-5*
10. Engine: timing phases, redirect chain, cancel, timeout, TLS, proxy, custom CA. *FR-REQ-6, FR-REQ-7, FR-RES-2, FR-RES-6*
11. Local server: send API, bound to 127.0.0.1; Origin/Host checks + session token; no secret logging; security tests. *FR-SRV-1, FR-SRV-2, FR-SRV-4, FR-SRV-5, NFR-SEC*
12. Request builder UI: method, URL, params table in sync, headers, body editors, auth, tabs. *FR-REQ-1..8*
13. Response viewer: status, size, timings, pretty/raw/preview/hex, search, headers, cookies, save. *FR-RES-1..8*
14. History: record, search, re-run, retention. *FR-HIS-1..4*
15. Friendly network error messages. *FR-UI-4*

### M2 · Organize
16. Workspace format v1 + read/write with atomic saves and change detection; path safety. *FR-COL-1, FR-COL-4, FR-COL-5, FR-SRV-3*
17. Collections sidebar: create, rename, duplicate, move, delete; folder-level auth and headers. *FR-COL-2, FR-COL-3*
18. Environments: create and switch; variable scopes and resolution. *FR-ENV-1..3*
19. Variable highlighting and hover info; dynamic variables. *FR-ENV-3, FR-ENV-4, FR-ENV-6*
20. Secret variables: masked, git-ignored secrets file, restricted permissions. *FR-ENV-5*

### M3 · Interop
21. cURL import (paste a command → request). *FR-IMP-1*
22. Export: cURL (bash and cmd), `fetch`, Python `requests`. *FR-IMP-2*
23. Collection bundle export and import. *FR-IMP-3*

### M4 · Polish + v1.0
24. Command palette + keyboard shortcuts. *FR-UI-3*
25. Empty, loading and error states; accessibility pass. *FR-UI-4, NFR-A11Y*
26. First-run sample workspace. *Spec §10*
27. Performance check: 10 MB response, 1,000 requests. *NFR-PERF*
28. E2E tests for the main flows. *NFR-TEST*
29. README: install per OS, GIF, on-disk format; v1.0 release. *NFR-DOCS*
30. UI polish with shadcn/ui (Tailwind v4 on the PigeonLab tokens): consistent controls, states and motion. *FR-UI-1, FR-UI-2, NFR-UI, NFR-A11Y*
31. Back-fill unit, component and browser tests (JSONPlaceholder plus a local fallback); scripted README screenshots and GIFs. *NFR-TEST, NFR-DOCS*

## 3. Order

```mermaid
flowchart LR
  M0["M0 Foundations"] --> M1["M1 Send a request"] --> M2["M2 Organize"] --> M3["M3 Interop"] --> M4["M4 Polish + v1.0"]
```

In M4, task 29 (README and v1.0 release) runs last, after 30 and 31, so the README shows the final UI.

The install scripts (#5, #6) are in M0 on purpose: "anyone can clone and run it" is the core promise, so
it is tested on every OS from the first week. The server's security (#11) lands with the first request
feature, not later.

## 4. Working agreement

- One issue per branch, branched from `develop` and squash-merged with the GitHub noreply email. Issues, branches,
  commits and PR titles follow the [naming conventions](../CONTRIBUTING.md#naming) (Conventional Commits).
- **Every PR targets `develop`** and merges only after `npm run ci:local` passes locally and CI (install, tests,
  build) passes. Releases go from `develop` to `main`. Details in
  [`CONTRIBUTING.md`](../CONTRIBUTING.md).
- Each PR names the FR IDs it covers and is added to the board. An issue moves to **In Progress** when its branch
  is created; it moves to **Done** automatically when its PR merges.
- Work without an issue gets one first, so the board shows everything.
- Slow pace: finish one issue, review it together, then start the next.
