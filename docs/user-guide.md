# PigeonLab user guide

How to use PigeonLab, from your first request to sharing a collection with your team. For installing, see the
[README](../README.md#install).

- [The screen](#the-screen)
- [Your first five minutes](#your-first-five-minutes)
- [Building a request](#building-a-request)
- [Reading the response](#reading-the-response)
- [Workspaces and collections](#workspaces-and-collections)
- [Variables and environments](#variables-and-environments)
- [History](#history)
- [Import and export](#import-and-export)
- [Keyboard shortcuts and the command palette](#keyboard-shortcuts-and-the-command-palette)
- [Settings per request](#settings-per-request)
- [Where your data lives](#where-your-data-lives)
- [Troubleshooting](#troubleshooting)

## The screen

![The PigeonLab window](media/main-light.png)

| Area | What it holds |
| --- | --- |
| **Top bar** | Commands (⌘K), the environment switcher, Help, and the theme (System, Light, Dark). |
| **Sidebar** | Three panels: **Collections** (your saved requests), **History** (everything you sent) and **Environments**. Drag its edge to resize it. |
| **Request** (top right) | Open requests as tabs; the method, URL, **Send**, **Save** and **Code** (`</>`); then Params, Headers, Body, Auth, Variables and Settings. |
| **Response** (bottom right) | The status, time and size; then Body, Headers, Cookies and Timings. Drag the bar between request and response to resize them. |
| **Status bar** | Whether the local server is connected, and the engine version. |

The UI runs in your browser. Requests are sent by the PigeonLab server on your own machine, so there are no CORS
errors, and `localhost`, internal and VPN-only APIs work.

## Your first five minutes

![First run](media/first-run.png)

1. On first run, the Collections panel offers **Create the sample workspace**. Keep the suggested folder (or type
   another) and click it.
2. The sample opens with a **Getting started** collection and the **Local** environment selected. Its requests call
   a built-in echo endpoint on your PigeonLab server, so they work offline, and the echo shows you exactly what was sent.
3. Click **1. Say hello**, then **Send** (or press **Ctrl/⌘ + Enter**). The response shows the query, the headers
   and the bearer token the request inherited from its collection.
4. Try **2. Create an item (JSON)**. Its body uses built-in values such as `{{$uuid}}` and `{{$isoDate}}`, which
   are filled in on every send.
5. Hover any `{{variable}}` in the URL to see its value and where it comes from.

![Sending the sample requests](media/demo.gif)

## Building a request

- **Method and URL.** Pick a method (or **Custom…**) and type the URL. Paste a cURL command into the URL field to
  import it instead.
- **Params.** The table and the URL's query stay in sync: edit either one. Untick a row to leave it out.
- **Headers.** Name and value rows, each with a tick box to switch it on or off.
- **Body.**
  - Choose a body type: none, raw (JSON, XML, text, with highlighting), form URL-encoded, multipart form (text
    fields and files) or a binary file.
  - The `Content-Type` header is set for you unless you set your own.
- **Auth.**
  - Choose: inherit from the folder or collection (the default), none, basic, bearer token, or API key (in a header
    or the query).
  - Inherited auth is shown, so you can see what will be sent.
- **Send and cancel.** **Send** or **Ctrl/⌘ + Enter**. While it's waiting you'll see a flying pigeon and the
  elapsed time; press **Esc** or **Cancel** to stop.
- **Tabs.** Every open request is a tab. A dot means unsaved changes. Unsaved tabs survive a page reload.

## Reading the response

- **Status line:** status code and text, total time (hover it for the breakdown) and size.
- **Body:**
  - **Pretty** formats JSON, XML and HTML; **Raw** shows the text as received; **Hex** shows bytes. Images and
    HTML also get a **Preview**; HTML is shown sandboxed, never run.
  - **Ctrl/⌘ + F** searches the body.
  - In JSON, the status line shows the path under your cursor (for example `$.items[3].id`); click it to copy.
  - **Copy** copies the body; **Save…** downloads it, with a file name from `Content-Disposition` or the URL.
- **Headers** and **Cookies** (parsed from `Set-Cookie`, with their attributes) can each be copied.
- **Timings** show DNS, connect, TLS, first byte and download.
- Very large responses stay fast. Above 2 MB, the body is shown as plain text. Above 10 MB, the first 10 MB are
  shown, with a link to save the whole response.
- When a request fails (DNS, refused connection, TLS, timeout), the message says what went wrong and what to try.

## Workspaces and collections

A **workspace** is a folder on your disk, with one JSON file per request. It's made to live in git.

```
My Workspace/
├── pigeonlab.json                 # the workspace, and global variables
├── collections/
│   └── getting-started/
│       ├── collection.json        # collection-wide auth, headers, variables
│       ├── 1-say-hello.request.json
│       └── auth-examples/
│           ├── folder.json
│           └── basic-auth.request.json
├── environments/
│   └── local.env.json             # secret values are blank here …
└── .pigeonlab/                    # … and live here, git-ignored, readable only by you
```

- **Open or create** a workspace from the Collections panel. Recent workspaces are listed for one-click opening.
  **Switch** goes back to the list.
- **Collections and folders:**
  - **+** creates a collection.
  - Each row's **⋯** menu can add a request or folder, rename, duplicate, move, export or delete it, and set **Auth and headers…**.
  - Collections and folders can set **auth, headers and variables** that every request inside inherits. A request
    can override them.
- **Save** (or **Ctrl/⌘ + S**):
  - A tab opened from a collection saves back to its file.
  - A new tab asks for a name and a place.
- **Changes on disk** (a `git pull`, an edit in your editor) are picked up automatically.

## Variables and environments

Write `{{name}}` anywhere: URL, params, headers, body, auth. Variables are highlighted. A **red** one isn't
defined; hover it to see its value and source.

![Variables and the command palette](media/command-palette.png)

**Where values come from**, highest priority first:

| Scope | Where to set it |
| --- | --- |
| Request | The request's **Variables** tab |
| Folder, then collection | **⋯ → Auth and headers… → Variables** on the folder or collection |
| Environment | **Environments** panel; pick the active one in the top bar |
| Globals | **Environments → Globals** |

- **Environments** (for example Local, Staging, Production) hold the values that change between targets. Switch
  with the top-bar menu, **Alt + E**, or the command palette.
- **Secrets:**
  - Mark a variable **Secret** to keep its value out of the workspace files. It's stored in `.pigeonlab/`, which
    is git-ignored and readable only by you.
  - Secret values are masked in the editor and in hover cards.
- **Built-in values:** `{{$uuid}}`, `{{$timestamp}}`, `{{$isoDate}}` and `{{$randomInt}}` are fresh on every send.

## History

Every request you send is recorded in **History**, with its method, URL, status, time and when you sent it.

- **Search** by URL, method, status or error.
- **Click** an entry to open it in a new tab, ready to re-send.
- **⋯** sets how many entries to keep (default 1,000), or clears the history.
- Each entry has **×** to delete it.

History is kept in your PigeonLab data folder, not in your workspace, so it never ends up in git.

## Import and export

![Importing a cURL command](media/curl-import.png)

- **Import a cURL command:**
  - Use **Import → cURL command**, or paste one into the URL field.
  - Bash and Windows `cmd` quoting both work.
  - Options that PigeonLab can't represent are listed after the import, so nothing is dropped silently.
- **Show a request as code:**
  - **`</>`** shows the request as cURL (bash or cmd), JavaScript `fetch` or Python `requests`.
  - Choose **Resolve variables** to fill in values; a warning appears if any secret would be included.

![Code export](media/code-export.png)

- **Share a collection:**
  - **⋯ → Export…** on a collection downloads one `.pigeonlab.json` bundle.
  - **Import → Collection** loads a bundle into the open workspace.

## Keyboard shortcuts and the command palette

Press **Ctrl/⌘ + K** for the command palette. It searches every saved request (fuzzy, by name and URL) and every
command: switch environment, go to a panel, change theme, import, show code.

| Shortcut | Action |
| --- | --- |
| Ctrl/⌘ + Enter | Send |
| Esc | Cancel a request that's in flight; close a dialog |
| Ctrl/⌘ + S | Save |
| Ctrl/⌘ + K | Command palette |
| Alt + N | New request tab |
| Alt + W | Close tab |
| Alt + L | Go to the URL field |
| Alt + E | Next environment |
| Alt + 1 … 9 | Go to tab 1 … 9 |

Everything works from the keyboard, and the UI follows your system's reduced-motion setting.

## Settings per request

The request's **Settings** tab:

| Setting | Default |
| --- | --- |
| Timeout | None (cancel by hand) |
| Follow redirects, and how many | On, 10 |
| Verify TLS certificates | On. Turning it off shows a warning. |
| Proxy | From `HTTP(S)_PROXY` / `NO_PROXY`; or none, or a URL of your choice |
| Extra CA certificates (PEM) | None. Add your company's CA here if it intercepts TLS. |

## Where your data lives

| What | Where |
| --- | --- |
| Workspaces | Wherever you put them: plain JSON in a folder you choose |
| Secret values | `<workspace>/.pigeonlab/` (git-ignored, mode `0600`) |
| History, recent workspaces | The data folder: `~/.pigeonlab` (Windows `%APPDATA%\PigeonLab`), or `PIGEONLAB_DATA_DIR` |
| Open tabs, theme, layout | Your browser's local storage |

Nothing is sent anywhere except the requests you send. PigeonLab has no accounts, no cloud and no telemetry.

## Troubleshooting

- **"The local server is not reachable."**
  - The PigeonLab server isn't running: start it with `npm start` (or reopen PigeonLab).
  - The page tries to reconnect on its own.
- **Port 5199 is busy.** PigeonLab picks the next free port and prints it. Set `PIGEONLAB_PORT` to choose one.
- **TLS errors at work.**
  - Your network may inspect TLS. Add your company's CA certificate under **Settings → Extra CA certificates**.
  - Prefer that to turning verification off.
- **A variable shows red.** It isn't defined in any active scope. Check the active environment in the top bar.
- **Server logs.**
  - The terminal running PigeonLab shows one line per API call, with a request id.
  - Set `PIGEONLAB_LOG_LEVEL=debug` for more, or `PIGEONLAB_LOG_FORMAT=json` for JSON lines.
  - Logs never contain bodies, header values, query strings or secrets.
