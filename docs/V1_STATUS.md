# v1 status

What the server in this repository actually does. The contract remains [SPEC.md](SPEC.md), [TECHNICAL_RECOMMENDATIONS.md](TECHNICAL_RECOMMENDATIONS.md), [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md), and [requirements/snapshot.yaml](requirements/snapshot.yaml). This file records the differences.

Snapshot `2026-10-18.1` is still the only source of sizes, limits, and enums. Pixel sizes are not copied into code. Play image type path segments are no longer an unverified snapshot row; the adapter uses the values named in [DECISIONS.md](../DECISIONS.md).

## Shipped path

`detect_project` → `extract_design` → `preflight` → `render_screenshots` → `render_feature_graphic` → `build_metadata` → `map_store_differences` → `seal_packet` → `open_review` → `record_review_decision` → `submit` (dry-run by default; a live write only after the approval gate and credentials) → `monitor` / `get_packet` / `explain_store_error` / `rescue` → `export_launch_kit`.

Both React Native and Flutter adapters write the same `Project`. Fixtures live in `fixtures/`. Rendering is satori, then `@resvg/resvg-js`, then sharp. That is the stack in the technical recommendations. It was not swapped.

## Tools

Sixteen tools are registered from `src/server.ts`. Each tool's input schema and handler live in `src/tools/<tool>.ts`. Fourteen match the technical recommendations. `open_review` and `record_review_decision` are the local pre-submission review gate.

| Tool | v1 |
| --- | --- |
| `detect_project` | Implemented. A monorepo under `apps/` or `packages/` (depth 3) returns every match and `project.framework.ambiguous`. Symlinks are not walked. `eas.json` `ascAppId` is stored on the iOS identity; passwords are not. Static `expo.locales` in `app.json` or `app.config.json` are read. `app.config.ts` is not executed. Flutter `defaultConfig` wins over product-flavor ids. Launcher-icon paths, mipmaps, and `AppIcon.appiconset` resolve to `design.logo` when the file exists. iOS purpose-string needs are scanned from app source, not from dependency names. |
| `extract_design` | Implemented. Static files only: `agentship.tokens.json`, Tailwind and `ThemeData` literals, `colors.xml`, asset catalogs, Expo icon and splash color, and `flutter_launcher_icons`. A bundled font does not downgrade extracted colors to `inferred`; `font.substitution` names the face that was used. |
| `preflight` | Implemented. Title claims, Play-title emoji, a missing demo account, unknown iPad support, and capture upscale are checked. Acknowledging a blocker does nothing. Caption headlines and subheads use the same denylist as metadata. |
| `render_screenshots` | Implemented at the snapshot sizes, including iPad `2064×2752` when `supportsIpad` is true. An imported background is composited under the caption and capture, then flattened. Caption headlines use the metadata denylist. Two renders of the same inputs match the hashes in `test/goldens/screenshot-studio.json`. A caption from another locale is not burned in unless `captionSharedFrom` is set. PNG output uses zlib level 9. A palette is written only when the frame already has at most 256 colours and the decoded pixels match that frame. The Play icon is copied, not re-encoded. |
| `render_feature_graphic` | Implemented. Caption and logo sit in the center 80% (`HEURISTIC` in `src/render/layout.ts`). |
| `build_metadata` | Implemented from project text or `sourceText`. Apple promotional text and review notes are drafted from that same grounded text and clipped to the snapshot limits. A requested locale that is not the primary locale uses that locale's own project text. It does not receive the primary paragraph. Apple what's new is omitted unless `changelog` is set. |
| `map_store_differences` | Implemented as a checklist. Optional `projectRoot` saves the practices for `seal_packet`. A purpose that exists on only one store warns as `privacy.purpose.unmapped`. `onDeviceOnly` omits the practice from both collected sets and keeps it on the packet. Asset slots, metadata fields, and review steps are rows in `store_projection`, returned with the privacy projection. A verified type with no sample question id is not `# importable: yes`. |
| `seal_packet` | Implemented. Blockers save a draft (`submittable: false`, `stage: "draft"`). A missing draft list is `metadata.copy.ungrounded` and stays a draft even when copy is confirmed. A locale the project does not already contain stays a draft until `confirmedLocales` names it. A tag absent from a verified `store_locales` list blocks that store. Practices covered by the snapshot crosswalk, with copy and privacy confirmed and no other blockers, seal (`submittable: true`, `stage: "sealed"`). |
| `open_review` | Implemented. Writes `~/.agentship/packets/<id>/review.html` for a sealed packet or a draft and returns `{ path, url }` with a `file://` URL. Drafts are rendered and say NOT SUBMITTABLE. No server, no browser launch, no store call. |
| `record_review_decision` | Implemented. Stores `approved` or `rejected` for one `packetHash`, with a timestamp, in SQLite and `review-decision.json`. |
| `submit` | Dry-run and a request plan by default. A live write runs only when `dryRun` is false, `confirmSubmit` is true, the packet is sealed with no blockers, an `approved` decision matches the current packet hash, and that store's credentials are present. Every other case returns `needs_human` or `sealed` with `executed: []`. Each live HTTP step that finishes is stored in `submit_steps` and returned on `executed`. |
| `monitor` | State machine. `waitMs` defaults to 0 (one poll). A positive `waitMs` sleeps with ±10% jitter, 60 seconds while a build is processing and 15 minutes while `submitted` or `in_review`, honors `Retry-After` on 429, backs off 30 seconds once on 5xx, and stops at 30 minutes. A packet already `released`, `rejected`, or `metadata_rejected` gets one confirming read. `AGENTSHIP_MOCK_STATES` still wins and skips the network. With credentials and recorded submit steps, a poll reads the Apple version or the Play track. No credentials means `needs_human` and the wait does not spin. Unknown Play text stays `unknown`. |
| `get_packet` | Read-only. It does not poll. |
| `explain_store_error` | Implemented. Rules are `docs/requirements/translator-rules.json`, with one fixture per rule. Unknown text stays unknown. `403` is auth when it is the HTTP status or code, or when the body matches a permission phrase. A letter that only contains those digits stays unknown. A ranking claim in a title is `policy`. |
| `rescue` | Applies a metadata, asset, or privacy action on a child packet. A build or human action, including `INVALID_BINARY` and an unknown letter, creates no child. Descendants are counted from the store version (the lineage root); the fourth attempt returns `rescue.limit`. The child is a new hash, keeps no review decision, and is not submitted. When the parent has submit steps, the result includes `priorSubmission`. |
| `export_launch_kit` | Writes `~/.agentship/packets/<id>/launch-kit/` only when every targeted store's latest status is `approved` or `released`. `status.md`, `before-after/` (source capture beside each render), `preview.gif` when at least two screenshot frames exist, `post.md` with ranking-denylist sentences removed, and `manifest.json`. A draft, a sealed packet with no status, `in_review`, `submitted`, and `unknown` return `launch_kit.not_approved` and write nothing. No store call and no invented approval. |

## Dry-run and the live gate

`submit` defaults to `dryRun: true`. A packet that still has blockers returns `needs_human`. A submittable packet without `confirmSubmit` returns `sealed` and does not call a store. The request plan is built by the same functions the live adapters send. A JSON body in the plan is the live body, with `{appId}`, `{versionId}`, `{editId}`, and the other store-assigned ids left as placeholders. A binary upload is `bodySha256` of those bytes. The bytes themselves are not copied into the plan.

A store request is sent only when all of these are true:

1. `dryRun` is false.
2. `confirmSubmit` is true.
3. The packet is sealed and has no blockers.
4. `record_review_decision` stored `approved` for the current packet content hash.
5. The environment has that store's credential paths, and the key file exists.

Missing any one of those leaves `executed` empty. There is no `AGENTSHIP_ALLOW_LIVE_WRITE` flag. The four conditions above, plus a sealed packet, are the gate.

Credentials stay on paths in the environment:

- Apple: `AGENTSHIP_APPLE_KEY_ID`, `AGENTSHIP_APPLE_ISSUER_ID`, `AGENTSHIP_APPLE_KEY_PATH` (a `.p8` file). The process signs an ES256 JWT with `node:crypto`.
- Google: `AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH`. The process signs an RS256 assertion with `node:crypto` and exchanges it at `https://oauth2.googleapis.com/token`.

Key material is not written into SQLite, a packet, or a log line. Error text is redacted before it is returned.

`npm run smoke:live` (`scripts/live-smoke.ts`) is a manual read check. It is not part of `npm test` or CI. Apple calls `GET /v1/apps?limit=1`. Play opens an edit and deletes it. Play also needs `AGENTSHIP_PLAY_PACKAGE_NAME`.

There is no Playwright path.

## What a live submit does

Apple, in order, resuming from `submit_steps` so a retry does not create a second version or a second screenshot:

1. `GET /v1/apps?filter[bundleId]=`. `POST /v1/apps` is not called. A missing or ambiguous app is `apple.app_record.missing` or `apple.app_record.ambiguous`.
2. Find or create the `appStoreVersions` row for the packet marketing version. A version already in `READY_FOR_REVIEW`, `WAITING_FOR_REVIEW`, `IN_REVIEW`, `PENDING_DEVELOPER_RELEASE`, `PENDING_APPLE_RELEASE`, `PROCESSING_FOR_APP_STORE`, or `READY_FOR_SALE` is adopted. Nothing is mutated and no second version is created.
3. Patch release type and copyright. Write version localizations (description, keywords, promotional text, what's new, support URL, marketing URL) and app-info localizations (name, subtitle, privacy policy URL).
4. Write the App Store review detail from `review-contact.json`: contact name (split into first and last), email, phone, notes, and the demo username when one was saved. The request does not include `demoAccountPassword`. The password in that file is `[redacted]`. Submit adds `review.demo_password.paste` so a person pastes it in App Store Connect. The review page shows the same step before approval. A missing name, email, or phone is `metadata.required.missing` and the packet stays a draft.
5. Upload screenshots through `appScreenshotSets` and `appScreenshots`: reserve, PUT the upload operations, commit with the MD5 checksum. Display type is `APP_IPHONE_61` or `APP_IPAD_PRO_3GEN_129`. An unfinished screenshot is deleted and reserved again.
6. Attach `buildId`, or the newest `VALID` build whose pre-release version matches the marketing version. No build is `submit.build_missing` and stops before a review submission. The version and screenshots already recorded stay.
7. Create a review submission, add the version as an item, and submit it.

Google Play, Android Publisher v3, also resumed from `submit_steps`:

1. `edits.insert`. If that edit is gone on retry, one new edit is opened. If the listing hash differs from the hash stored on the first edit, the new edit is deleted and the result is `submit.drift`.
2. `listings.update` per locale.
3. Images: `phoneScreenshots`, `featureGraphic`, `icon`. A group is recorded only after every image of that type uploads. Resume deletes that type and uploads it again.
4. Optional bundle upload when `playBundlePath` is set. The request body is the bytes of that file. The tool does not compile an `.aab`. An optional track update follows when a version code is present. `release: manual` writes `draft`. `release: automatic` writes `completed`. Existing releases on the track are kept.
5. `edits.validate`, then `edits.commit` with `changesInReviewBehavior=ERROR_IF_IN_REVIEW`. An in-review edit is not cancelled.
6. Data safety, only after a successful commit, and only when privacy is confirmed and `play-data-safety.csv` is marked `# importable: yes` with data rows. The body is `{ safetyLabels }`. Otherwise the step is `privacy.data_safety` and the Play result stays `needs_human` even though the listing commit is kept. A later submit with `playDataSafetyFiled: true` records that a person filed the form and does not POST. A failed POST is `privacy.data_safety.failed`, status `needs_human`, and the commit is kept. The review page names the unfinished step before approval.

`executed` entries are `{ store, operation, resourceId, at }`.

A live attempt is inserted as `submitting` with an empty remote-id map before the HTTP call. The stored `request_hash` is the canonical listing body for that packet, not the short dry-run plan. If a later call finds that row still `submitting` and still empty, it reads the remote version or edit and adopts it only when that body hashes to the same value. A different body is `submit.drift` and does not create another version or edit. Android Publisher has no documented method to list open edits, so a Play edit is read only when `submit_steps` already has its id. A finished attempt with remote ids still resumes from those steps: a successful Apple review submission is not posted twice.

## Still a person

These stay `needs_human` because the public write was not verified, or the packet does not carry the store's own form:

- Apple privacy nutrition labels (`privacy.answers.checklist`). The snapshot row `apple_privacy_write_api` is still unverified. The packet sheet is the checklist. A later seal with `privacyAnswersEntered` records `privacy.appleAttestation` after the human enters the label. That record is an attestation: submit still does not write the label, and the checklist says the tool did not read it back. The review page names the step before approval.
- Play Data safety when the packet CSV is the local projection. The write API exists (`POST .../dataSafety` with `{ safetyLabels }`) and accepts a Play Console export, which this packet does not produce unless marked importable.
- Creating the App Store app record, and the first Play app plus its first bundle.
- Age rating, Play content rating, agreements, and export compliance. They are checklist steps on the packet and on the review page (`policy.age_rating`, `policy.content_rating`, `policy.agreements`, `policy.export_compliance`). Answers passed to `seal_packet` are stored and are not posted. Category (`policy.category`) stays unsent until the user confirms it, and a confirmed category is still not posted.
- The review demo password. The username is posted on the review detail. The password in the packet is `[redacted]` and is not posted. The review page and the submit result say to paste it in App Store Connect.
- A missing processed Apple build, a locked Apple version, Play drift, and Play changes already in review.

## Divergences

1. **Secrets.** Decision 14 specified an AES-256-GCM vault in SQLite. v1 keeps key material on paths in the environment and never logs it. Demo passwords are stored as `[redacted]`. There is no `secrets` table. Detect writes the `projects` row. Drafts, assets, captions, practices, and captures are `work_json` on that row. A database that still has `work_items` is migrated on open: the project payload fills a missing `projects` row, the other kinds move into `work_json`, and `work_items` is dropped. Existing packet rows are left in place.
2. **SQLite.** `node:sqlite` `DatabaseSync` on Node `>=22.13`. Node 22.14 still emits `ExperimentalWarning`. The bin and the npm scripts pass `--disable-warning=ExperimentalWarning`. `better-sqlite3` was skipped so the package does not need a native compile. Live submit progress is the `submit_steps` table in that database.
3. **Store auth.** The technical recommendations originally named `google-auth-library`, then `jose`. v1 signs both JWTs with `node:crypto` and exchanges the Play assertion at `https://oauth2.googleapis.com/token`. `jose` is not a direct dependency. The recommendation table now matches the code.
4. **Privacy crosswalk.** `data_type_map` in the snapshot covers the Apple privacy labels and Play Data safety types from the pages fetched on 2026-10-18, in both directions. Verified rows project to both stores. Unverified rows (definition mismatches such as precise location, and types that exist on only one store) warn as `privacy.map.unverified` and do not block sealing. A practice id with no row still blocks as `privacy.unmapped`. An official label with no row still blocks as `privacy.map.incomplete`. Both messages name what is missing. A purpose that exists on one store only warns as `privacy.purpose.unmapped` and is not folded into another purpose. `onDeviceOnly: true` is omitted from both collected sets and kept on the packet. Play CSV question ids are emitted only for ids in the Data safety help sample (`PSL_NAME` and the usage template). A verified type with no sample question id, including email, produces a CSV that is not `# importable: yes`. Apple privacy answers stay a checklist because the write endpoint is unverified. `privacyAnswersEntered` on a later seal records an attestation and does not call Apple. A fixture practice such as `email` can seal. That fixture CSV is not marked importable, so a live Play submit leaves Data safety as a checklist. Asset slots, metadata fields, and review steps are `store_projection` rows in the snapshot. The engine returns them with the privacy projection.
5. **`storeHints`.** Privacy, support, copyright, Play icon, and locales enter through `agentship.project.json` or `expo.extra`. The original `Project` sketch did not have that field.
6. **`seal_packet` output.** The handler returns the manifest. The spec sketch returned `manifestHash` only. The id is still the hash of the canonical manifest with `id` and `createdAt` removed. Undefined fields are omitted from that canonical form, so the hash is unchanged after the manifest is stored as JSON. Asset paths inside that hash are relative. `tokensHash` covers colors, the font family, font-file hashes, spacing, radius, and the logo and background hashes. The hashed project records those font-file hashes and does not record the font path.
7. **iOS permission scan.** Source files under the app root are scanned for protected-API calls (camera, photo library, location, contacts, and the same kind). `package.json` and `pubspec.yaml` names are not a use of the API. The scan is text, not an AST, and it does not execute the app. Design extraction does not execute Tailwind, `ThemeData`, or Expo config. When colors come from those static files and only the font is missing, `design.source` stays `extracted` and `font.substitution` records the bundled Inter face.
8. **Feature-graphic safe area.** The center 80% is a heuristic in `src/render/layout.ts` (`FEATURE_GRAPHIC_CENTER_RATIO`, marked `HEURISTIC`). The renderer applies that inset as padding. It is not a store measurement. An imported background replaces the solid `color.background` layer and is flattened only after the caption, capture, and logo are drawn on top. A JPEG override is read by sharp, not labeled as PNG. Fewer than `play_phone_screenshot_count_target` Play phone screenshots warns as `asset.play_phone.below_target` and does not block.
9. **`map_store_differences`.** Optional `projectRoot` is extra input so the practices can be saved. The spec input did not include it.
10. **Monitor wait.** `waitMs` defaults to 0, one poll. A positive value sleeps between polls with ±10% jitter, using 60 seconds while a build is processing and 15 minutes while the state is `submitted` or `in_review`. `429` waits for `Retry-After`. `5xx` backs off 30 seconds once inside the call, then `failed_retryable`. The budget is capped at 30 minutes. A packet already `released`, `rejected`, or `metadata_rejected` gets one confirming read and is not polled again in that call. A wait without credentials does not spin. Play `inProgress` maps to `approved` (staged rollout, not fully released). Any other unmapped Play string stays `unknown`.
11. **Launch Kit files.** Export runs only when every targeted store is `approved` or `released`, and returns `launch_kit.not_approved` otherwise, including `in_review`, `submitted`, `unknown`, and a sealed packet with no status. `status.md` says "Approved, not released." when every recorded status is `approved`, and "Released." when every recorded status is `released`. Seal copies source captures into the packet under `captures/` and records their hashes. `before-after/` places each of those files beside the rendered store image, in packet order. A slot with no capture id has only the render. The tool result adds `manifest` next to the spec's `dir` and `files`. Listing copy and the local checklist live in `status.md`. The spec did not define separate files for them. `preview.gif` holds each rendered screenshot frame for 1 second, keeps the long side at or under 1200 px, and stays under 15 MB. The first encode uses a 256-colour palette, dither 0, and effort 1. Smaller palettes are used only when that file would pass 15 MB. That cap is stated in `status.md`. `post.md` drops any sentence that hits the metadata ranking denylist.
12. **Pre-submission review.** `open_review` writes one HTML file with inline CSS and JS. It does not start a server and does not open a browser. Images use paths relative to `review.html` (`assets/...`), not base64, so the page stays small and still works from `file://`. A `file://` page cannot write the approval. `record_review_decision` persists `{ packetId, decision, packetHash, recordedAt }` in the `review_decisions` table and mirrors the packet's decisions to `review-decision.json`. `packetHash` is the SHA-256 of the canonical manifest with `id` and `createdAt` removed. On an unmodified packet that hash equals the packet id. `submit` with `dryRun: false` and `confirmSubmit: true` on a sealed packet returns `needs_human` and `executed: []` unless an `approved` row exists for the current hash. A mismatched or rejected decision does not count. Dry-run behavior is unchanged. A draft is not refused: the page is written and says NOT SUBMITTABLE. These two tools are not in the technical recommendations' list of fourteen.
13. **Apple screenshot class.** Apple's screenshot specifications page, re-read on 2026-10-20, lists `1206×2622` under Dynamic Island (medium) and `2064×2752` under the 13-inch iPad. It still contains two required-class statements, and it does not name `ScreenshotDisplayType`. The API enum page does not publish a pixel-to-enum table. The adapter sends `APP_IPHONE_61` for the snapshot Dynamic Island medium sizes and `APP_IPAD_PRO_3GEN_129` for the 13-inch sizes. That choice is not a confirmed mapping. The class conflict stays a warning. A dimension rejection stays an asset error. CI does not call Apple. See [DECISIONS.md](../DECISIONS.md).
14. **Play image types.** `phoneScreenshots`, `featureGraphic`, and `icon` come from the Android Publisher `AppImageType` reference. The snapshot no longer lists `play_image_type_enum` as unverified.

## Package

`prepack` runs `npm run build`, so `npm pack` and `npm publish` include `dist/` while `dist/` stays gitignored. `bin` is `agentship-mcp` → `dist/index.js`. `files` includes `dist` and `docs/requirements/snapshot.yaml`. `engines` is Node `>=22.13`. CI removes `dist/`, packs, installs the tarball, and checks MCP `initialize` plus `tools/list`. The owner publishes with `npm publish`. CI does not publish. `npm view agentship-mcp` stays 404 until that command.

## Still out of scope

Hosted watcher, Postgres, Redis, browser submission, promising a review outcome, compiling or signing a binary, creating an Apple or Google account, and writing Apple privacy nutrition labels. The Launch Kit export does not submit, post, or mark a packet approved.
