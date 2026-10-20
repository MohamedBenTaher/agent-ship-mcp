# v1 status

What the server in this repository actually does. The contract remains [SPEC.md](SPEC.md), [TECHNICAL_RECOMMENDATIONS.md](TECHNICAL_RECOMMENDATIONS.md), [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md), and [requirements/snapshot.yaml](requirements/snapshot.yaml). This file records the differences.

Snapshot `2026-10-18.1` is still the only source of sizes, limits, and enums. Pixel sizes are not copied into code.

## Shipped path

`detect_project` → `extract_design` → `preflight` → `render_screenshots` → `render_feature_graphic` → `build_metadata` → `map_store_differences` → `seal_packet` → `open_review` → `record_review_decision` → `submit` (dry-run, or confirmed only after approval of the current packet hash) → `monitor` / `get_packet` / `explain_store_error` / `rescue` → `export_launch_kit`.

Both React Native and Flutter adapters write the same `Project`. Fixtures live in `fixtures/`. Rendering is satori, then `@resvg/resvg-js`, then sharp. That is the stack in the technical recommendations. It was not swapped.

## Tools

Sixteen tools are registered. Fourteen match the technical recommendations. `open_review` and `record_review_decision` are the local pre-submission review gate.

| Tool | v1 |
| --- | --- |
| `detect_project` | Implemented. |
| `extract_design` | Implemented. Static files only. |
| `preflight` | Implemented. |
| `render_screenshots` | Implemented at the snapshot sizes. |
| `render_feature_graphic` | Implemented. |
| `build_metadata` | Implemented from project text or `sourceText`. |
| `map_store_differences` | Implemented as a checklist. Optional `projectRoot` saves the practices for `seal_packet`. |
| `seal_packet` | Implemented. Blockers save a draft (`submittable: false`, `stage: "draft"`). Practices covered by the snapshot crosswalk, with copy and privacy confirmed and no other blockers, seal (`submittable: true`, `stage: "sealed"`). |
| `open_review` | Implemented. Writes `~/.agentship/packets/<id>/review.html` for a sealed packet or a draft and returns `{ path, url }` with a `file://` URL. Drafts are rendered and say NOT SUBMITTABLE. No server, no browser launch, no store call. |
| `record_review_decision` | Implemented. Stores `approved` or `rejected` for one `packetHash`, with a timestamp, in SQLite and `review-decision.json`. |
| `submit` | Dry-run and a request plan. A confirmed submit of a sealed packet without an `approved` decision for the current packet hash returns `needs_human` and `executed: []`. Never reports a store acceptance. |
| `monitor` | State machine plus a mock script (`AGENTSHIP_MOCK_STATES`). No credentials means `needs_human`. |
| `get_packet` | Read-only. It does not poll. |
| `explain_store_error` | Implemented. Unknown text stays unknown. |
| `rescue` | Child packet for metadata rejections. No child for `INVALID_BINARY`. |
| `export_launch_kit` | Implemented. A sealed packet writes `~/.agentship/packets/<id>/launch-kit/` with `status.md`, `before-after/`, `preview.gif` when at least two screenshot frames exist, `post.md`, and `manifest.json`. A draft returns `launch_kit.not_approved` and writes nothing. No store call and no invented approval. |

## Dry-run and credentials

`submit` defaults to `dryRun: true`. A packet that still has blockers returns `needs_human`. A submittable packet without `confirmSubmit` returns `sealed` and does not call a store. A confirmed submit (`dryRun: false` and `confirmSubmit: true`) of a sealed packet also returns `needs_human` with `executed: []` when no `approved` review decision matches the current packet hash.

Live behavior, only when the environment has the credential paths:

- Apple: `GET /v1/apps` runs only when `AGENTSHIP_ALLOW_LIVE_WRITE=1`. The response is reported. No version is created and no review is submitted.
- Google: opening an edit is a POST. `readPlayEdit` exists and is not called from `submit`. A Play credential cannot create an edit by surprise.

There is no Playwright path.

## Divergences

1. **Secrets.** Decision 14 specified an AES-256-GCM vault in SQLite. v1 keeps key material on paths in the environment and never logs it. Demo passwords are stored as `[redacted]`.
2. **SQLite.** `node:sqlite` `DatabaseSync` on Node `>=22.13`. Node 22.14 still emits `ExperimentalWarning`. The bin and the npm scripts pass `--disable-warning=ExperimentalWarning`. `better-sqlite3` was skipped so the package does not need a native compile.
3. **Play auth.** The technical recommendations originally named `google-auth-library`. v1 signs the service-account JWT with `jose` (RS256) and exchanges it at `https://oauth2.googleapis.com/token`. One JWT library covers both stores. The recommendation table now matches the code.
4. **Privacy crosswalk.** `data_type_map` in the snapshot covers the Apple privacy labels and Play Data safety types from the pages fetched on 2026-10-18, in both directions. Verified rows project to both stores. Unverified rows (definition mismatches such as precise location, and types that exist on only one store) warn as `privacy.map.unverified` and do not block sealing. A practice id with no row still blocks as `privacy.unmapped`. An official label with no row still blocks as `privacy.map.incomplete`. Both messages name what is missing. Play CSV question ids are emitted only for ids in the Data safety help sample (`PSL_NAME` and the usage template). Apple privacy answers stay a checklist because the write endpoint is unverified. A fixture practice such as `email` can seal.
5. **`storeHints`.** Privacy, support, copyright, Play icon, and locales enter through `agentship.project.json` or `expo.extra`. The original `Project` sketch did not have that field.
6. **`seal_packet` output.** The handler returns the manifest. The spec sketch returned `manifestHash` only. The id is still the hash of the canonical manifest with `id` and `createdAt` removed. Undefined fields are omitted from that canonical form, so the hash is unchanged after the manifest is stored as JSON. Asset paths inside that hash are relative.
7. **iOS permission scan.** Package names (`expo-camera`, `image_picker`, and a short list of the same kind), not a full AST of the app.
8. **Feature-graphic safe area.** The center 80% is a heuristic in `src/render/layout.ts` (`FEATURE_GRAPHIC_CENTER_RATIO`). It is not a store measurement.
9. **`map_store_differences`.** Optional `projectRoot` is extra input so the practices can be saved. The spec input did not include it.
10. **Monitor wait.** `waitMs` is capped at 30 minutes and the loop runs only when `AGENTSHIP_MOCK_STATES` is set. A wait without credentials cannot spin.
11. **Launch Kit gate.** SPEC.md exports only when internal status is `approved` or `released`, and returns `launch_kit.not_approved` for every earlier state, including `in_review`. v1 `submit` never records a store acceptance, and this tool does not write one. A packet with `stage: "sealed"` exports. A draft returns `launch_kit.not_approved` and writes nothing. `status.md` says "Approved, not released." when every recorded status is `approved`, "Released." when every recorded status is `released`, and does not use those labels when no approval is recorded. Source captures are not stored on the packet, so `before-after/` copies the rendered assets in packet order and names the capture id. The tool result adds `manifest` next to the spec's `dir` and `files`. Listing copy and the local checklist live in `status.md`. The spec did not define separate files for them. `preview.gif` holds each frame for 1 second, keeps the long side at or under 1200 px, and stays under 15 MB. That cap is stated in `status.md`.
12. **Pre-submission review.** `open_review` writes one HTML file with inline CSS and JS. It does not start a server and does not open a browser. Images use paths relative to `review.html` (`assets/...`), not base64, so the page stays small and still works from `file://`. A `file://` page cannot write the approval. `record_review_decision` persists `{ packetId, decision, packetHash, recordedAt }` in the `review_decisions` table and mirrors the packet's decisions to `review-decision.json`. `packetHash` is the SHA-256 of the canonical manifest with `id` and `createdAt` removed. On an unmodified packet that hash equals the packet id. `submit` with `dryRun: false` and `confirmSubmit: true` on a sealed packet returns `needs_human` and `executed: []` unless an `approved` row exists for the current hash. A mismatched or rejected decision does not count. Dry-run behavior is unchanged. A draft is not refused: the page is written and says NOT SUBMITTABLE. These two tools are not in the technical recommendations' list of fourteen.

## Still out of scope

Real credential-based submission stays deferred. `submit` does not create an Apple version, does not submit a review, and does not open a Play edit. Missing store credentials return `needs_human` with `executed: []`. A dry-run of an already submittable packet returns `sealed` and does not call a store.

Hosted watcher, Postgres, Redis, browser submission, promising a review outcome, and any store write that is not the disarmed Apple GET above are also out of scope. The Launch Kit export does not submit, post, or mark a packet approved.
