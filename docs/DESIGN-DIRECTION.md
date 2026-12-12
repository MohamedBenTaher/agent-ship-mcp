# Design direction: philosophy, integrations, and model options

Where the screenshot/creative renderer is today, where its ceiling is, and the
viable paths to better taste — with an honest recommendation.

## Where we are

The renderer is a deterministic template system:

- App design tokens (colors, real font files, logo) are extracted from the project.
- Category presets (finance, travel, productivity, health, food, education,
  games, utility) choose the field gradient and motif.
- Satori/resvg/sharp compose the real UI capture, one highlighted benefit line,
  brand lockup and device frame inside store safe areas.
- Agent-facing guidance (taste, story, capture state, captions, Apple Asset
  Best Practices) shapes what the client agent chooses before rendering.

Strengths: offline, byte-reproducible, CI-golden-tested, never fakes UI,
store-spec safe. Limits: templates converge (every app gets the same grammar),
novelty is bounded by what a developer hand-coded, and there is no feedback
loop from real conversion data.

## Design philosophy options

### A. Deterministic template system (current, strengthened)

Deepen what exists: more layout variants per slot/category, richer token
inputs (background image, motif art, type scale from the app's own design
system), and variant selection in the review page.

- Pros: reproducible, free, testable, store-safe by construction.
- Cons: taste ceiling is whatever we hand-build; risk of monotony across apps.

### B. Agent-in-the-loop art direction

External design skills/MCPs (e.g. Hallmark-style critique, Doop canvas,
frontend-design skills) are used **agent-side**, before rendering: critique the
captures, propose a direction, generate variants; the renderer then executes
the chosen direction deterministically.

- Pros: leverages frontier model taste without giving up reproducibility;
  no runtime dependency, no API cost inside the server.
- Cons: quality depends on the client agent/harness; direction must be encoded
  back into tokens/presets to be reproducible.

### C. Generative imagery for backgrounds only

Image generation (hosted model or an MCP image tool) produces background art,
illustration or texture per brand/category. The real UI capture is never
generated or altered — Apple requires assets to depict the actual app
(Guideline 2.3 Accurate Metadata), and fake UI is both a policy and trust risk.

- Pros: unique, non-template visuals; strong shelf standout.
- Cons: cost per asset, non-determinism (breaks golden tests unless seeded and
  cached as project assets), style drift, review risk if generated art implies
  features the app does not have.

### D. Fine-tuned models

Three very different things hide under "fine-tune a model":

1. **Caption/copy model** — fine-tune a small LLM on (features, category,
   locale) → benefit headline/subhead pairs. Feasible once we have a few
   hundred human-rated examples. Today the client agent (a frontier LLM) does
   this at least as well, for free.
2. **Layout scorer** — train a model to pick template/variant parameters from
   tokens + screenshot + category, learned from variant-selection and product
   page optimization outcomes. This is the most promising ML use, but it needs
   a preference dataset first (see Phase 1 below).
3. **Image model LoRA** — fine-tune an image model on a brand/category style.
   Heavy: GPU hosting, dataset curation, drift management. Premature without
   evidence that generated backgrounds outperform gradients/motifs.

Verdict: fine-tuning is a Phase 3 option, not a starting point. Without a
feedback dataset it would overfit our own templates and cost more than it earns.

## Integration landscape

| Integration | Role | Runtime dependency? |
| --- | --- | --- |
| Design skills (Hallmark, frontend-design, impeccable) | Agent-side critique and direction before rendering | No — agent harness only |
| Design canvas MCPs (Doop, tldraw) | Variant boards via `export_variant_board`; frame creation agent-side | Board package: yes (`board.json` + images) |
| Image generation MCP/model | Background art/illustration variants (opt-in) | Optional, per-project flag |
| Figma | Tokens via DTCG/Figma Tokens JSON + live variables import | Yes — `export_design_tokens` / `import_design_tokens` (see `docs/DESIGN-INTEGRATIONS.md`) |
| Pencil / Penpot | Standard DTCG tokens + board package | By format, no native plugin |
| App Store product page optimization / Play experiments | Real conversion feedback on variants | Data source for Phase 3 |
| Contrast/accessibility checkers | Validate text-over-field combinations | Built-in (already contrast-gated) |

The server must stay offline and deterministic by default (SPEC rule:
re-running a packet offline produces the same bytes). Any generative or
third-party step has to be an explicit, recorded, cached project asset —
never a live fetch during rendering.

## Recommended path

**Phase 1 — Variants + feedback (implemented).**
Each Apple creative slot renders two variants (preset layout = A, alternate
layout = B). The review page badges them and offers copyable
`record_creative_pick` calls; the pick is sealed into `creativePicks` and the
Launch Kit exports only the picked variant. This lifts taste immediately and
creates the preference dataset Phase 3 needs.

**Phase 2 — Agent-side design critique (next).**
Document and support the workflow: client agent uses its design skills/MCPs
to critique captures and propose direction; AgentShip encodes the result as
tokens, category and captions. Add an optional `critique` guidance block to
the generation tools so every harness gets the same bar.

**Phase 3 — Learn from picks (later).**
Once variant picks and store experiment outcomes exist at scale, train the
layout scorer (and possibly a caption model) on that data. Generated
backgrounds remain opt-in per project.

## Decisions (2026-12)

1. Target user: **indie developers** — taste and good design are the
   differentiator; guidance and presets must do the art-direction work.
2. Cost model: **free and offline-first** — no paid APIs in the default path;
   the MCP stays free to use and focused on easy, low-risk submissions.
3. Creative direction: **reference-led per category** — for each category,
   study the previews, product page headers and Search results of that
   category's highest-downloaded, most successful apps and reuse their
   patterns (layout grammar, headline formula, palette behavior, device
   treatment), never their artwork or trade dress. The curated set lives in
   `docs/CATEGORY-REFERENCES.md` and drives `src/render/category.ts`.
4. Hosting: local stdio only for now; variants/feedback come before any
   hosted or fine-tuned model work (Phase 1 → 2 → 3 above).