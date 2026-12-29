# DeepBrace JSON

**English** | [简体中文](README.zh-CN.md)

A JSON / JSON5 workbench that dives into every layer of your data — edit and transform on the left, explore a live collapsible tree on the right.

**Live at:** [json.blueblog.me](https://json.blueblog.me/)

## Why DeepBrace JSON

Most JSON viewers stop at the surface. When a value itself contains a nested JSON object or array — common in logs, API responses and stringified payloads — DeepBrace JSON lets you parse it into its own tab and keep digging.

## Features

- **Live JSON / JSON5 parsing** after a 300ms debounce, with syntax highlighting, plain-text fallback and line/column errors
- **Sample picker**: keep the ordinary JSON5 example or load large documents of about 1 MB (2,000 records) and 10 MB (20,000 records). The desktop button and overflow menu offer the same choices. Large samples are generated and parsed on demand in a cancellable Worker, replace only the current tab, and persist like normal input; generation failures keep the existing content
- **Transform**: format, minify, escape and unescape (repeatable — stack or peel escape layers one at a time)
- **Collapsible tree preview** with outline-style stable line numbers, an adaptive line-number column, full-row hover, per-line copy, and a syntax-colored minimap of the actual tree text on the right when the tree scrolls. Click, drag, or use the keyboard on the minimap to navigate; its viewport indicator follows scrolling and folding
- **Clickable web URLs**: complete HTTP/HTTPS keys and string values in the tree open in a new browser tab; preview truncation does not change the link target or copied data
- **Structured search and path navigation** across the complete parsed result by key, value or path, with contains matching and optional case sensitivity. Exact matched text is highlighted, and Enter / Shift+Enter moves between results; locating a folded or unmounted virtual row temporarily opens its ancestors and scrolls to it, while closing search restores the original fold state. The floating search panel is draggable, keyboard-movable and remembers its position across reloads. Each node menu can copy the full value, JSONPath or RFC 6901 JSON Pointer. Large documents build their search index in a dedicated Worker so typing stays responsive
- **Search in truncated keys** highlights the row when a match is hidden, and highlights the matching text in the full-key tooltip
- **Large-paste protection**: inputs of at least 262,144 characters parse in a cancellable Worker. Large previews (that input size, over 5,000 nodes, or depth over 40) use dynamic-height tree virtualization: scroll directly through the document while only nearby rows are mounted. Node anchors restore position across tabs and reloads; wrapping, fonts and folding retain stable outline numbers. Small documents keep their existing fold animations. Large documents preview up to 500 characters per key. String values are shown in full. Preview depth is capped at 40; deeper data remains in the editor. Native selection and browser Find only cover mounted tree rows; use the editor or copy buttons for the complete content
- **Nested JSON extraction**: string values that parse as objects/arrays get a one-click `Parse` button to open in a new tab
- **Multi-tab workspace** starts new users with a sample and a blank tab, with right-click rename, close and bulk-close actions; tab titles, input, active tab, editor scroll and tree scroll are persisted in structured IndexedDB
- **Focus mode** starts with the top toolbar collapsed, leaving more room for the tabs, editor, tree preview and status bar. Use the icon at the right end of the tab bar to expand or collapse the toolbar. The workspace remembers your choice after a reload.
- **Undo clear** restores the original tab’s contents, folds and scroll positions. After clicking Clear or pressing `Ctrl+Backspace`, select Undo in the notification. Editing the cleared tab dismisses the notification.
- **Local save protection** removes scroll records when you close a tab or clear its contents. If another page saves a newer workspace or the database fails, this page pauses workspace saves and keeps your edits in memory. Copy any unsaved work before refreshing.
- **Shared tree wrapping** is off by default. The Wrap button in the preview is highlighted when wrapping is on. The setting applies to every tab and persists across reloads. Long values wrap when enabled and scroll horizontally when disabled. Keys stay on one line, with an ellipsis and tooltip for long keys
- **Unified code theme settings**: one Theme dialog configures 11 synchronized syntax color schemes and 11 code fonts for the editor and tree preview, with independent bold and italic switches (off by default). Preferences persist across reloads
- **Responsive workspace** with a draggable desktop split, stacked mobile panes and progressive toolbar overflow
- **Feature highlights** beside the logo use matching icon tags with hover and keyboard-focus descriptions. The large-document tag appears from 1,280px, with the remaining capabilities from 1,536px; narrower screens prioritize the product name and tools
- **Live status bar** with line, character and UTF-8 size metrics plus parse type, node count, depth and errors
- **Progressive startup**: show a lightweight workspace skeleton before application JavaScript is ready, with responsive panes, matching light/dark styling and reduced-motion support. Desktop skeleton panes synchronously restore the saved split ratio from localStorage, using equal widths when no valid layout is available. Existing IndexedDB layouts migrate on the first workspace load. Light/dark mode is stored only in localStorage and applied before the first paint, defaulting to light when unset; split ratios also use localStorage; code themes, fonts, tabs and scroll positions remain in IndexedDB. Load the theme and shortcut dialogs with the workspace so opening them requires no additional script download. Shared layout dimensions and an inline brand-font subset align the skeleton with the default workspace without an external font request. Main styles download without blocking the skeleton; the workspace mounts once styles are ready, with a retry entry on failure. Other fonts do not block rendering; wordmark animation loads after the workspace mounts without resizing the logo, with a static fallback for reduced motion or download failures
- **100% client-side** — your data never leaves the browser

## Documentation

- [Development guide](docs/DEVELOPMENT.md) — architecture, naming, React, persistence, UI, validation and delivery conventions
- [Development roadmap](docs/ROADMAP.md) — work in progress, planned validation and quality gates

## Keyboard Shortcuts

Press the keyboard button in the header (or its overflow menu) to view the compact shortcut panel and configure a shared combination of Ctrl, Alt/Option, Cmd/Meta and Shift. All modifiers can be turned off to use single-key shortcuts. Changes apply immediately to all shortcuts and hints and persist in IndexedDB. These are simultaneous modifier combinations, not sequential leader keys.

Defaults use Ctrl and are listed below. The former built-in Alt+Shift default migrates to Ctrl, while saved custom combinations, including single keys, remain unchanged. Tab commands act on the active tab; bulk closes retain undo. Shortcuts with Ctrl, Alt/Option or Cmd/Meta also work in the editor. Shortcuts without those command modifiers pause in editors and other input fields; all global shortcuts pause in dialogs and menus. Ctrl+Home / Ctrl+End scroll the tree preview to its top / bottom. System/browser-reserved combinations may take priority; use the buttons if a custom combination conflicts.

| Action                                 | Shortcut                    |
| -------------------------------------- | --------------------------- |
| Format / Minify                        | `Ctrl+F` / `Ctrl+M`         |
| Escape / Unescape                      | `Ctrl+E` / `Ctrl+U`         |
| New / Close tab                        | `Ctrl+N` / `Ctrl+W`         |
| Previous / Next tab                    | `Ctrl+[` / `Ctrl+]`         |
| Toggle wrap / Fold or expand one level | `Ctrl+L` / `Ctrl+X`         |
| Search tree nodes                      | `Ctrl+K`                    |
| Copy / Clear current content           | `Ctrl+C` / `Ctrl+Backspace` |
| Tree preview top / bottom              | `Ctrl+Home` / `Ctrl+End`    |
| Editor focus (keep selection)          | `Ctrl+I`                    |
| Leave editor focus (keep selection)    | `Esc`                       |
| Rename active tab                      | `Ctrl+R`                    |
| Add tab to left / right                | `Ctrl+A` / `Ctrl+D`         |
| Close all to left / right              | `Ctrl+J` / `Ctrl+P`         |
| Close other tabs                       | `Ctrl+O`                    |
| Code theme & fonts / Light-dark mode   | `Ctrl+T` / `Ctrl+B`         |
| Shortcut panel                         | `Ctrl+H`                    |

The preview button and `Ctrl+X` collapse one level at a time, starting with the deepest visible non-empty objects and arrays. Once all levels are folded, each press expands one level from the outside in. The root stays open. Each tab remembers its folds and direction across reloads.

In single-key or Shift-only mode, `I` focuses the editor from outside input fields, and `Esc` leaves it; typing `i` remains available inside the editor. With Ctrl, Alt/Option or Cmd/Meta configured, the same `I` combination toggles editor focus while preserving content, selection and scroll position.

On Mac, Backspace is shown as `⌫`. In single-key mode, press `Esc` to leave the editor before using it to clear the current content.

## Getting Started

```bash
pnpm install
pnpm dev
```

Build, lint and format:

```bash
pnpm build
pnpm lint
pnpm format
```

Browser behavior is checked manually when relevant to a change. `pnpm lint` checks file and identifier naming, runs oxlint, and validates Prettier formatting; current oxlint warnings do not fail the command. `pnpm format` formats supported, non-ignored files in one shot.

## Tech Stack

React 19 · Vite 8 · HeroUI v3 · Tailwind CSS v4 · zustand · CodeMirror 6 · TanStack Virtual · IndexedDB

## Code Style

- Files and directories under `src` use kebab-case, e.g. `tree-view.tsx`, `use-store.ts`.
- Exported React components and types use PascalCase; hooks, functions and variables use camelCase.
- React components are declared as `const Component = () =>`, with the default export on its own line below.
- Props, options and other types use PascalCase without an `I` prefix.
- Boolean identifiers use semantic prefixes: `is`, `has`, `can`, `should`, `does`.
- Event handlers inside components use `handleXxx`; callback props use `onXxx`.
- Avoid unclear abbreviations such as `s`, `v`, `cls`, `len` — use full semantic names.
- Type declaration suffixes are dot-separated, e.g. `vite-env.d.ts`.
- Formatting is handled by Prettier (semicolons, single quotes, 100 columns, import sorting) — run `pnpm format`.
- `pnpm lint` checks file and identifier naming, runs oxlint, and validates Prettier formatting; see `docs/DEVELOPMENT.md` for its exact enforcement boundaries.
- User-visible top-level capability changes must update both README language versions; unfinished work belongs in `docs/ROADMAP.md`.
- The complete repository development conventions are documented in `docs/DEVELOPMENT.md`; mandatory agent, documentation and Modal rules are defined in the root `AGENTS.md`.
