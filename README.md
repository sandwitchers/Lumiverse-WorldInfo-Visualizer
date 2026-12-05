# World Info Visualizer

See which lorebook entries were used in Lumiverse's latest response, at a glance — click any entry to read its content inline, and translate lorebook keywords to Bahasa Indonesia without leaving Lumiverse.

## Features

- Chat top-bar globe with an active-entry badge. The list has search, collapsible lorebook groups with counts, a type legend, and inline entry content that scrolls with the list (no nested scrollbars).
- Active World Info entries grouped by lorebook, with activation type icons (constant / keyword / vector / sticky).
- Click any entry to expand its content inline. Content is fetched on demand from the host's read-only lorebook API, cached for the session, and rendered as plain text.
- **Lumi's Keyword Atelier** — a keyword translator that lives in the extension's settings menu:
  - Scans a lorebook for English keyword candidates (primary keys, plus secondary keys on AND ANY / NOT ANY logic).
  - Translates them EN → ID through `spindle.generate.raw`, in configurable batches with strict YAML validation. A failing response is automatically split in half and retried.
  - **Connection manager** — pick which of your Lumiverse LLM connections performs the translation (defaults to the host's default connection; a checkpoint remembers its own). Calls always carry an explicit `connection_id`, so the run never dies with "Unknown provider:".
  - Review screen: accept/edit/skip per keyword, bulk accept/reject, search, filter, pagination.
  - **Preserve mode** (default) keeps the English keywords and appends the Indonesian alias; turn it off to replace them. Only `key`/`keysecondary` arrays are ever written.
  - Durable checkpoint — close the panel or reload mid-run and resume from the last finished batch.
  - Persistent undo (8 records) with conflict detection, plus a JSON backup export.
  - Regex entries, disabled entries, and NOT_ALL secondary logic are always skipped so matching rules never silently change.

## Installation (local)

1. Open Lumiverse's **Extensions** panel and import this folder (or install from Git URL: `https://github.com/sandwitchers/Lumiverse-WorldInfo-Visualizer`).
2. Enable the extension and grant the requested permissions — see below.
3. Open a chat and generate a response — the top-bar globe shows the active entry count.
4. Open **Settings → Extensions → Lumi's Keyword Atelier** and press *Buka Atelier* to translate keywords.

The `dist/` bundle ships prebuilt and minified, so no build step is required to install.

## Permissions

- `ui_panels` — hosts the list popup, the chat top-bar icon, and the settings section.
- `generation` — receives generation lifecycle events, lets the backend worker call `spindle.generate.raw` for translations, and is required to list your connection profiles (names only — API keys are never exposed to the extension).
- `world_books` *(privileged)* — lets the backend worker read lorebook entries and update only their keyword arrays during commit. This is a privileged permission: grant it explicitly in the Spindle panel (the Atelier also offers a one-click request dialog if it is missing).

## Development

To rebuild after editing `src/`:

```bash
bun install
bun run build      # minified dist/backend.js + dist/frontend.js
bun run typecheck  # tsc --noEmit
```

Type declarations are pinned to `lumiverse-spindle-types@0.6.31`, matching the upstream project's verified baseline.

## Known limitations

- Entry content is cached for the session; lorebook edits made mid-session are reflected after the extension is disabled and re-enabled.
- Entries without a lorebook reference (`bookId` missing from the host event) cannot be expanded.
- Activation-type hydration and content fetching share one request per lorebook; hosts without `ctx.worldBooks.entries()` simply show the pre-1.2 list without expansion.
- The Atelier sends a fixed low temperature (0.3) through the connection you pick in the setup screen for stable YAML output; a failed batch stops the run and keeps its checkpoint for a clean resume.
- 1.4.7: `lumiverse-spindle-types` bumped 0.6.31 → 0.6.84 (matches the staging host); no API changes needed, `dist/` rebuilt.
- 1.4.6: an open entry's actions (Open full content, Copy, collapse) are now at the TOP and stay pinned while you scroll its text; the full-content reader has ← List, Previous/Next (walks the list's own order, across lorebooks, with a counter) and keeps Raw/Rendered between entries; closing the reader by any route (← List or the host's X) returns to the list at the entry you ended on, with the panel reopened.
- 1.4.5: the narrow-screen sheet now docks under the top bar (height capped above the keyboard) instead of the bottom; "Open Lorebook" replaced by "Open full content" — a full-size reader with rendered markdown and a Raw view with macro highlighting. `bun check-macros.ts` runs the macro splitter check.
- 1.4.4: per-entry Copy action; bottom sheet on narrow screens (superseded in 1.4.5).
- 1.4.3: floating globe mode removed (top bar only); search, collapsible groups with counts, legend; entry content no longer scrolls inside the list.
- 1.4.2: generate.raw now sends the connection provider + model explicitly (connection_id alone sent an empty model: Gemini 404, Ollama 400 "unknown provider for model").
- 1.4.1: the reply parser now tolerates chatty models (preamble, trailing notes, code fences, unpadded ids, JSON); LLM errors name the connection and the host reason; a hard per-batch deadline replaces silent hangs; one automatic retry on transient host errors. `bun check-parser.ts` runs the parser check.
- Secondary-key aliases are only applied when the entry uses AND ANY (0) or NOT ANY (2) logic, mirroring the reference translator's safety rule.

## Credits

Inspired by [WorldInfoInfo for SillyTavern](https://github.com/LenAnderson/SillyTavern-WorldInfoInfo), originally created by **LenAnderson**, and the [fork by aikohanasaki](https://github.com/aikohanasaki/SillyTavern-WorldInfoInfo) used as a reference. Thanks for the idea of making active lorebook entries easy to see.

The keyword translator is a port of the *Lorebook Keyword Translator — YAML + Persistent Undo* reference script (v4.3), rebuilt on Lumiverse Spindle APIs.
