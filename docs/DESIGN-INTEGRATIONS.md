# Design tool integrations

AgentShip renders deterministically and offline. Design editors connect at
the **token and asset-package level**, never as a live render-time dependency:

| Bridge | Direction | Tool | Status |
| --- | --- | --- | --- |
| W3C Design Tokens (DTCG) | Export + import (`agentship/design-tokens.json` ↔ `agentship.tokens.json`) | `export_design_tokens`, `import_design_tokens` | Implemented |
| Figma Tokens JSON | Export + import (file-based) | same tools, `format: "figma"` | Implemented |
| Figma REST variables | Live import by file key (`FIGMA_ACCESS_TOKEN`, `file_content:read`) | `import_design_tokens { figmaFileKey }` | Implemented |
| Figma variables write | Push tokens into the file's AgentShip collection (create/update by name) | `push_design_tokens` | Implemented (Enterprise/write scope may be required by Figma) |
| Doop variant board | Assets + `board.json` frame specs for one frame per variant | `export_variant_board` | Implemented (board creation is agent-side via the Doop MCP) |
| Pencil / Penpot | Via standard DTCG tokens + board package | file-based | Compatible by format, no native plugin |

## W3C Design Tokens (DTCG)

`export_design_tokens {}` writes `agentship/design-tokens.json`:

- `color.*` — `$type: "color"` tokens for background, surface, text, primary,
  secondary, accent
- `font.family` — `$type: "fontFamily"`; `font.file.<weight-name>` —
  `$type: "asset"` tokens with **relative file paths** (fonts are referenced,
  never embedded)
- `spacing`, `radius` — `$type: "dimension"` (`"8px"` form)
- `asset.logo` — when a logo resolved

`import_design_tokens { sourcePath }` accepts DTCG (and nested/plain shapes),
maps recognized leaves into `agentship.tokens.json`, reports the rest as
warnings, then re-extracts so preflight sees the new tokens immediately.
Figma Tokens JSON (`{value, type}` leaves) imports through the same path.

## Figma

- **Export:** `export_design_tokens { format: "figma" }` writes
  `agentship/design-tokens.figma.json` in Figma Tokens (Variables) shape —
  drop it into Figma via the Tokens plugin / variables import.
- **Live import:** set `FIGMA_ACCESS_TOKEN` (personal access token with
  `file_content:read`) and call
  `import_design_tokens { figmaFileKey: "<file-key>" }`. Variables named
  `color/background`, `spacing/base`, … map onto AgentShip tokens; alias
  values are reported as warnings (resolve them in Figma first).
- The server never reads your Figma account for anything else, and tokens are
  stored only as files in the app repo.

- **Live write:** `push_design_tokens { figmaFileKey }` pushes the extracted
  tokens into the file's **AgentShip** variable collection — creating the
  collection and missing variables, updating existing ones by name
  (`color/background`, `font/family`, `font/file/bold`, `spacing/base`,
  `radius/base`, …). Requires `FIGMA_ACCESS_TOKEN` with file-variables write
  access; Figma's variables-write REST API may require an Enterprise plan.
  Failures report the API status — file-based export above always works.

## Doop variant boards

`export_variant_board` copies every creative variant image into
`agentship/variant-board/` and writes `board.json`: one entry per frame with
slot, locale, variant, label, dimensions, current pick, and a ready
`record_creative_pick` call. In Doop (or Figma/Penpot), create one frame per
entry with the listed image, let a human choose visually, then run the pick
call and re-seal. Requires the Doop MCP connection in your client
(`/mcps` → sign in); AgentShip itself makes no network calls.

With `packetId`, the board exports from that sealed packet instead of the
latest render. The export also writes `board.html` — a self-contained HTML
board (relative images, variant labels, pick instructions) that drops into
HTML-native editors such as Paper.

**Live example:** canvas `AgentShip Variant Board — billy` (created via the
Doop MCP: billy tokens → four frames, one per creative variant, with uploaded
variant images and pick instructions). Reproduce it with
`export_variant_board { packetId }`, then create one frame per `board.json`
entry in Doop (tokens first, then frames).

## Paper (paper.design)

Paper is HTML-native with a bidirectional MCP server (24 tools: read frames,
write artboards/layouts, screenshots, JSX). It connects from the desktop app,
not a URL:

1. Install/open **Paper Desktop** (the MCP server starts with the app).
2. Open the **MCP panel** (top-right callout, or right panel with nothing
   selected) and click **Add to {your agent}** — Paper offers one-click local
   config for Claude, Codex, Cursor, OpenCode, Antigravity, Copilot and VS Code.
   Manual fallback for any other client: copy the Paper CLI path from the panel
   and use it as the server command with argument `mcp`.
3. Restart your agent; Paper tools then appear alongside AgentShip.

AgentShip side: `export_variant_board` also writes `board.html` (self-contained
HTML with relative images per variant) — Paper files are HTML/CSS, so import
or paste the board frames directly, then pick with `record_creative_pick`.
Tokens move via the DTCG exports above. The AgentShip server makes no network
calls to Paper; the connection is purely agent-side.

## OpenPencil

OpenPencil is an open-source, Figma-compatible editor working on native
`.fig` files, with a CLI (`openpencil export design.fig -f png|jpg|tailwind-jsx`)
and an MCP server (`@open-pencil/mcp`, stdio).

- **Connect from any MCP client:** install `@open-pencil/mcp` globally and
  register its stdio entry (`node .../dist/stdio.mjs`, absolute path) in your
  harness's MCP config — the same way AgentShip is registered. Its tools
  read/edit documents open in the editor and inspect `.fig` structure/tokens.
  (Wired in OpenCode here, but nothing about it is OpenCode-specific.)
- **Workflow:** export the variant board (`export_variant_board`), assemble
  frames from the board images + `design-tokens.json` in OpenPencil, export
  screens at 2x for review, pick back through `record_creative_pick`.
- No server-side OpenPencil API calls: `.fig` writing stays in the editor/MCP
  layer by design.

## Pencil / Penpot

No native plugin by design: both consume standard token JSON (DTCG) and
image assets, which the exports above already provide. If a native
Penpot/Pencil integration becomes worthwhile, it plugs into the same
`dtcg.ts` mapping — no renderer changes needed.