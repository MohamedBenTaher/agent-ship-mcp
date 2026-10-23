# Verification-led v1: ticket history

These tickets were the plan for a parallel verification-led branch. The unique work was salvaged onto the live-submission `main` in **PR #14** (squash-merged 2026-10-23, commit `18e9c20`). The rest of that branch was intentionally not merged: its remote branch has been retired, so the outcomes below are the record.

The tracker below maps each ticket to what happened. Do not reopen a delivered ticket to redo the work; open a new issue against current `main` instead.

| Ticket | Subject | Outcome |
| --- | --- | --- |
| 01 | Shared MCP stdio acceptance seam | Superseded. `main` already has its own stdio e2e (`scripts/e2e.ts`) and module tests. |
| 02 | Rehearsal status cannot become approval | Delivered in PR #14: status provenance + store-confirmed Launch Kit gate. |
| 03 | Immutable, hash-verified packets, owner-only files | Delivered in PR #14. |
| 04 | Persist privacy security answers to the Play CSV | Delivered in PR #14. |
| 05 | Rescue applies metadata, asset, and privacy edits | Already on `main` before PR #14 (PR #9). |
| 06 | Asset verification: Play icon, safe area, snapshot limits | Play icon format delivered in PR #14; safe area and truncation were already on `main`. |
| 07 | Read-only store readers with payload provenance | Delivered in PR #14. |
| 08 | `verify` tool: acceptance-readiness report | Delivered in PR #14. |
| 09 | `submit` as fastlane plan generator | Obsolete. `main` ships approval-gated live submission (ADR 0001 reframed the verification layer around it). |
| 10 | Corpus harness and fixture corpus | Delivered in PR #14. |
| 11 | CI and installable package | Already on `main` before PR #14. |
| 12 | Live verification confirmation (Gate 2) | Tracked as GitHub issue #15 (`ready-for-human`). |
| 13 | Publish acceptance evidence + real-app corpus (Gate 1) | Tracked as GitHub issue #16 (`ready-for-human`). |
| 14 | External trial and 1.0 decision (Gate 3) | Tracked as GitHub issue #17 (`ready-for-human`). |

Repository docs for the delivered layer: `GLOSSARY.md`, `docs/adr/0001-pre-submit-verification-layer.md`, `docs/VERIFICATION.md`.

Working agreement after the merge: this is a solo project, so work is committed and pushed directly to `main`; PRs are optional.
