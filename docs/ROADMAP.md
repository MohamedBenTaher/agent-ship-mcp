# Roadmap

Tracked in git. Strategy rationale: `docs/DESIGN-DIRECTION.md`; tactical launch
plan is local and ignored. Principles referenced by number come from the
product-thinking corpus (reason-to-exist, what-to-build, how-to-test, how-to-win).

## Positioning

Free, local MCP for indie React Native / Flutter developers that makes store
submission boring: localized screenshots and Apple/Google creatives in the app's
own design system, correct metadata, approval-gated submission. No account, no
cloud, no cost. Claim: **"ship once, boringly."**

Not: an agency design tool, a hosted screenshot SaaS, or a fine-tuned design
model. Those are competing for a different buyer.

## Now (0.2.x) — make link 1 of the chain true

Shipping state: 0.2.6. Current work is distribution and first external proof,
not new surface area.

- [ ] npm publish + MCP Registry listing (owner auth)
- [ ] Demo GIF + README hero (done) and release notes
- [ ] First 3 external apps rendered; log friction in issues
- [ ] Answer every issue < 24h

## Next (0.3) — deepen what exists, remove steps

Ordered by principle 6 (count the steps to value) and 9 (do less, remove the switch).

1. **One-command first run.** `npx -y agentship-mcp init` style bootstrap that
   detects the project, writes a starter `agentship.project.json`, and prints
   the exact next tool call. Target: value in under 60 seconds.
2. **Variant picks from the terminal.** `agentship variants list|pick` so a dev
   without a chat harness can still A/B creatives. No new web surface.
3. **Category reference refresh ritual.** Quarterly check with a script that
   diffs chart snapshots; keep the curated file authoritative.
4. **Capture ergonomics.** Better per-locale capture scaffolding (Maestro
   templates for language switching) — the most common failure mode observed.

## Later (0.4+) — only after external packets are flowing

Gated on 3 external sealed packets and zero asset-related rejections.

- **Store feedback loop.** Ingest App Store/Play rejection reasons into
  `explain_store_error` fixtures continuously (principle 20: support messages
  are the monetization/feature roadmap).
- **Product page optimization hooks.** Record variant picks and outcomes; when
  there is a real dataset, train a layout scorer (principle 13 order:
  chain first, model later).
- **Generated backgrounds (opt-in, cached).** Only if users ask for
  non-template art; never for the UI itself (policy + trust).
- **Design-editor depth.** Figma plugin (not just REST), Paper/OpenPencil
  two-way sync, only where users already work — flat token and board files
  remain the stable contract.

## Integrations roadmap

| Integration | State (0.2.6) | Next step | Gate |
| --- | --- | --- | --- |
| MCP clients (Cursor/Claude/OpenCode/Codex/VS Code) | Agnostic stdio, registration matrix | Keep protocol surface minimal | never add harness SDKs |
| W3C DTCG tokens | Export + import | Round-trip fixtures for Penpot exports | user request |
| Figma variables | Read + write (REST) | Plugin for non-Enterprise plans | ≥3 users blocked by plan |
| Doop | Live variant board (verified) | Template canvas per category | user request |
| Paper | Board HTML export + one-click MCP | Document two-way flow | user request |
| OpenPencil | MCP connected, board package | `.fig` token import test | user request |
| Pencil / Penpot | By format | Native only with a real user | ≥1 named user |
| App Store / Play APIs | Submit + verify + monitor | Close remaining unverified rows | snapshot verification |

## Explicit non-goals (this year)

- Hosted rendering or accounts.
- Paid tiers or usage-based pricing.
- Fabricated UI or generated screenshots of apps that don't exist.
- Fine-tuned image models.
- Becoming a general design tool.

## Metrics that decide direction

1. External apps with at least one rendered creative set (not installs).
2. External sealed packets and their rejection reasons.
3. Median time from clone to first `render_screenshots` result.
4. Repeat use on a second release (the habit signal).

## How this roadmap changes

Only on evidence: a named user's words, a sealed packet, a rejection reason.
Feature requests go to issues; the roadmap changes when an issue crosses one of
the gates above. This file is the source of truth for sequencing; the ignored
shipping plan is the calendar.