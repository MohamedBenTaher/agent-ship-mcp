# v1 status

What the server in this repository actually does. The contract remains [SPEC.md](SPEC.md), [TECHNICAL_RECOMMENDATIONS.md](TECHNICAL_RECOMMENDATIONS.md), [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md), and [requirements/snapshot.yaml](requirements/snapshot.yaml). This file records the differences.

Snapshot `2026-10-18.1` is still the only source of sizes, limits, and enums. Pixel sizes are not copied into code.

## Shipped path

`detect_project` → `extract_design` → `preflight` → `render_screenshots` → `render_feature_graphic` → `build_metadata` → `map_store_differences` → `seal_packet` → `submit` (dry-run) → `monitor` / `get_packet` / `explain_store_error` / `rescue`.

Both React Native and Flutter adapters write the same `Project`. Fixtures live in `fixtures/`. Rendering is satori, then `@resvg/resvg-js`, then sharp. That is the stack in the technical recommendations. It was not swapped.

## Tools

| Tool | v1 |
| --- | --- |
| `detect_project` | Implemented. |
| `extract_design` | Implemented. Static files only. |
| `preflight` | Implemented. |
| `render_screenshots` | Implemented at the snapshot sizes. |
| `render_feature_graphic` | Implemented. |
| `build_metadata` | Implemented from project text or `sourceText`. |
| `map_store_differences` | Implemented as a checklist. Optional `projectRoot` saves the practices for `seal_packet`. |
| `seal_packet` | Implemented. Writes the packet even when blockers remain, with `submittable: false` and `stage: "draft"`. |
| `submit` | Dry-run and a request plan. Never reports a store acceptance. |
| `monitor` | State machine plus a mock script (`AGENTSHIP_MOCK_STATES`). No credentials means `needs_human`. |
| `get_packet` | Read-only. It does not poll. |
| `explain_store_error` | Implemented. Unknown text stays unknown. |
| `rescue` | Child packet for metadata rejections. No child for `INVALID_BINARY`. |
| `export_launch_kit` | Deferred. Launch Kit stays post-approval and is not in this slice. |

## Dry-run and credentials

`submit` defaults to `dryRun: true`. A packet that still has blockers returns `needs_human`. A submittable packet without `confirmSubmit` returns `sealed` and does not call a store.

Live behavior, only when the environment has the credential paths:

- Apple: `GET /v1/apps` runs only when `AGENTSHIP_ALLOW_LIVE_WRITE=1`. The response is reported. No version is created and no review is submitted.
- Google: opening an edit is a POST. `readPlayEdit` exists and is not called from `submit`. A Play credential cannot create an edit by surprise.

There is no Playwright path.

## Divergences

1. **Secrets.** Decision 14 specified an AES-256-GCM vault in SQLite. v1 keeps key material on paths in the environment and never logs it. Demo passwords are stored as `[redacted]`.
2. **SQLite.** `node:sqlite` `DatabaseSync` on Node `>=22.13`. Node 22.14 still emits `ExperimentalWarning`. The bin and the npm scripts pass `--disable-warning=ExperimentalWarning`. `better-sqlite3` was skipped so the package does not need a native compile.
3. **Play auth.** The technical recommendations originally named `google-auth-library`. v1 signs the service-account JWT with `jose` (RS256) and exchanges it at `https://oauth2.googleapis.com/token`. One JWT library covers both stores. The recommendation table now matches the code.
4. **Privacy crosswalk.** `privacy.map.incomplete` is always a blocker, because the snapshot has no `data_type_map`. Sealed packets from the fixtures are drafts. The Play CSV is a comment that says it is not submittable. This matches the spec. It means `submittable: true` is not reachable until that map exists.
5. **`storeHints`.** Privacy, support, copyright, Play icon, and locales enter through `agentship.project.json` or `expo.extra`. The original `Project` sketch did not have that field.
6. **`seal_packet` output.** The handler returns the manifest. The spec sketch returned `manifestHash` only. The id is still the hash of the canonical manifest with `id` and `createdAt` removed. Asset paths inside that hash are relative.
7. **iOS permission scan.** Package names (`expo-camera`, `image_picker`, and a short list of the same kind), not a full AST of the app.
8. **Feature-graphic safe area.** The center 80% is a heuristic in `src/render/layout.ts` (`FEATURE_GRAPHIC_CENTER_RATIO`). It is not a store measurement.
9. **`map_store_differences`.** Optional `projectRoot` is extra input so the practices can be saved. The spec input did not include it.
10. **Monitor wait.** `waitMs` is capped at 30 minutes and the loop runs only when `AGENTSHIP_MOCK_STATES` is set. A wait without credentials cannot spin.

## Still out of scope

Hosted watcher, Postgres, Redis, Launch Kit, browser submission, promising a review outcome, and any store write that is not the disarmed Apple GET above.
