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
latest render.

## Pencil / Penpot

No native plugin by design: both consume standard token JSON (DTCG) and
image assets, which the exports above already provide. If a native
Penpot/Pencil integration becomes worthwhile, it plugs into the same
`dtcg.ts` mapping — no renderer changes needed.