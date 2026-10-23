# Gap audit

Audit of `main` at `288ffcd` (approval-gated live App Store Connect and Google Play submission). The contract is [SPEC.md](SPEC.md), [TECHNICAL_RECOMMENDATIONS.md](TECHNICAL_RECOMMENDATIONS.md), [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md), and [requirements/snapshot.yaml](requirements/snapshot.yaml). Status below comes from `src/` and `test/`. [V1_STATUS.md](V1_STATUS.md) and the README were read and then checked; they are not evidence.

Later milestones named in the spec (hosted watcher, share page, Mac/TV/Watch/Wear/XR, iPhone Duo, Kids and Play Families, Playwright, OS keychain, a background poller) are listed at the end and are not in the counts.

## Status words

| Status | Meaning |
| --- | --- |
| DONE | The spec behavior is in `src/` and a test asserts it. |
| PARTIAL | Some of the behavior is in `src/`. The rest is absent, or the important case is untested. |
| MISSING | The behavior is not implemented. |
| NEEDS_HUMAN_BY_DESIGN | The store has no verified write, or the step needs an account action, and the code stops with a checklist instead of inventing the call. |

## Counts

| Status | Rows |
| --- | --- |
| DONE | 25 |
| PARTIAL | 1 |
| MISSING | 0 |
| NEEDS_HUMAN_BY_DESIGN | 4 |
| **Total** | **30** |

Post-merge note (2026-10-23): PR #14 added the read-only pre-submission verification layer, packet integrity, status provenance, privacy security answers, and the corpus harness. Its remaining work is evidence, not code, and follows the progressive tiers in `docs/VERIFICATION.md`, tracked as issues #15 (Tier 2 live read), #16 (Tier 1 public-app corpus), and #17 (Tier 3 dogfood and beta cohort). The capability gaps above are unchanged.

## Spec acceptance (SPEC.md "Acceptance")

| # | Check | Result |
| --- | --- | --- |
| 1 | RN and Flutter fixtures become the same `Project` shape | Met. `test/detect.test.ts`. |
| 2 | Preflight fails a missing privacy URL and an empty iOS purpose string, and passes once those are filled | Met, on two fixtures (`fixtures/rn-gaps`, `fixtures/react-native-basic`), not by editing one tree. `test/preflight.test.ts`. |
| 3 | iPhone, Play phone, and feature-graphic files match snapshot sizes and are byte-stable across two runs | Met. Sizes, alpha, two-run bytes, and committed hashes: `test/render.test.ts`, `test/goldens/screenshot-studio.json`. |
| 4 | Resubmitting the same packet id does not create a second store version | Met for a failed Apple screenshot that is resumed (`test/submit-live.test.ts`, `versionPosts` stays 1). A second call after a fully successful submit is not its own assertion. Step recall in `src/stores/apple-submit.ts` and `src/stores/play-submit.ts` is what prevents the duplicate. |
| 5 | A metadata rejection produces a child; a binary rejection does not | Met. `test/pipeline.test.ts` and `test/translate.test.ts`. |
| 6 | Launch Kit fails in `in_review` and succeeds in `approved` | Met. `test/launch-kit.test.ts`. A sealed packet with no status, `in_review`, `submitted`, and `unknown` return `launch_kit.not_approved` and write nothing. `PENDING_DEVELOPER_RELEASE` / `approved` writes the directory. |

## Capability table

| Capability | Spec | Status | Evidence | What's missing |
| --- | --- | --- | --- | --- |
| Detect a React Native app (Expo static config and native ids) and a Flutter app into one `Project` | SPEC "Project model", "React Native adapter", "Flutter adapter" | DONE | `src/project/read.ts:92-112`, `171-327`; `test/detect.test.ts:21-46` | The fixture path is covered. Edges are the next row. |
| Ambiguous framework, and a dynamic Expo config that is not executed | SPEC "Shared detect rules", "React Native adapter" | DONE | `src/pipeline.ts:73-85`; `src/project/read.ts:210-228`; `test/detect.test.ts:49-62` | `app.config.ts` in the fixture is not evaluated. A repo that matches both frameworks returns `project.framework.ambiguous`. |
| Monorepo discovery, symlink policy, `eas.json` app id, Expo locales, launcher icons | SPEC "Shared detect rules", both adapters | DONE | Monorepo `apps/` plus `packages/` depth 3, symlink skip, `ascAppId`, static `expo.locales`, bare RN, Flutter flavors, launcher icon, and AppIcon: `test/detect.test.ts`. Walk uses `lstat` and does not enter symlinks. Passwords in `eas.json` are not copied. iOS purpose keys come from a source scan (`src/project/ios-usage.ts`), not package names: `test/ios-usage.test.ts`. | — |
| Design-token inheritance from static files | SPEC "Design-system inheritance" | DONE | `agentship.tokens.json` wins field by field. Expo splash, `colors.xml`, asset-catalog literals, literal Tailwind, and Flutter `ColorScheme` colors are read. Function-only theme files are ignored. A bundled font keeps `source: "extracted"` and records `font.substitution`. Dominant-icon inference and `flutter_launcher_icons` paths: `test/tokens.test.ts`. No test imports or evaluates a fixture. | — |
| User-imported background | SPEC "Design-system inheritance" | DONE | Hash recorded: `test/tokens.test.ts`. Pixels survive flatten and change the output hash: `test/render.test.ts`. The override is resized with sharp and composited under the caption, capture, and logo, then flattened. | — |
| Screenshot studio: iPhone, Play phone, feature graphic, Play icon | SPEC "Screenshot and cover generation" | DONE | Sizes, alpha, two-run bytes, and golden hashes: `test/render.test.ts`, `test/goldens/screenshot-studio.json`. iPad `2064×2752` from `fixtures/rn-ipad`. Phone-only fixture emits no `apple.ipad`. Caption denylist and the center-80% feature-graphic inset are asserted there. Play phone sets under the snapshot target of 4 warn as `asset.play_phone.below_target`. Icon is still copied, not recomposed. No device frames. | — |
| Metadata drafts from project text | SPEC "Metadata pack", "Draft grounding" | DONE | Name, title, keywords, promotional text, and review notes: `test/metadata-drafts.test.ts`. A second locale keeps its own project text and does not receive the primary paragraph. What's new is omitted unless `changelog` is set. An empty draft list stays a draft with `metadata.copy.ungrounded`. Apple review contact is a seal blocker: `test/review-contact.test.ts`. | — |
| Locale rules: project locales, machine drafts, store enums, shared captions | SPEC "Locales" | DONE | `locale.draft_translation` blocks seal until `confirmedLocales`. `metadata.locale.unsupported` reads `store_locales` in `snapshot.yaml`. `captionSharedFrom` is recorded on the asset. `test/locales.test.ts`. | A tag on an unverified snapshot row warns and does not block. |
| Store-difference engine (privacy projection) | SPEC "Store-difference engine"; STORE_DIFFERENCES "Privacy" | DONE | Crosswalk both ways, unverified warning, unmapped and incomplete blockers, email can seal: `test/privacy.test.ts`. `privacy.purpose.unmapped`, on-device-only omission, the non-importable email CSV, and snapshot rows for assets, metadata, and review steps: `test/privacy-projection.test.ts`. `store_projection` in `snapshot.yaml`. | — |
| Rejection-risk linter | SPEC "Preflight" | DONE | Missing privacy URL, support URL, empty purpose, missing splash, bad Play icon, and a clean prepared fixture: `test/preflight.test.ts`. Title claim, Play-title emoji, demo account, upscale, iPad unknown, acknowledging a blocker, and caption text in preflight: `test/preflight-rules.test.ts`. `locale.draft_translation` blocks seal until `confirmedLocales`: `test/locales.test.ts`. Unverified rows cannot be blockers. | — |
| Versioned packets | SPEC "Versioned packets" | DONE | Same inputs, same id: `test/pipeline.test.ts`. Font-file hashes are in the hashed project, `tokensHash` covers the design tokens, and detect writes `projects`. Drafts, assets, captions, practices, and captures live on that row (`work_json`). Opening a database from main folds `work_items` into the row and drops the table: `test/db-migration.test.ts`. `test/packet-version.test.ts`. The demo password stays `[redacted]` outside the manifest, and there is no `secrets` table. Decision 14 keeps API keys on environment paths and does not build the vault. | — |
| Confirm-copy and confirm-privacy gate | SPEC "Metadata pack"; TECHNICAL "seal_packet" | DONE | False flags stay `stage: "draft"`: `test/launch-kit.test.ts:174-185`. Flag check: `src/packet/seal.ts:47-56`. | An empty draft list is `metadata.copy.ungrounded` and stays a draft even when copy is confirmed. |
| Pre-submission review page and hash-bound approval | Extra tools beyond the fourteen in TECHNICAL "MCP tools". SPEC seal confirm flags are the previous row. | DONE | Page: `src/review/page.ts`. Per store and locale: listing text, every screenshot, risks grouped by severity, the manual console checklist, privacy, and the hash being approved. Structure test: `test/review-page.test.ts`. Decision: `src/review/decision.ts`. Tests: `test/review.test.ts` (page contents, NOT SUBMITTABLE draft, missing, rejected, and mismatched hashes block live submit). | The page cannot record the decision (`file://`). That is how it is built. `record_review_decision` is the write. |
| Dry-run submit | SPEC "Submit"; TECHNICAL milestone 12 | DONE | Default dry-run returns `sealed`, `executed: []`, no invented `READY_FOR_SALE`: `test/pipeline.test.ts:148-159`. Attempt key uses `:dry` (`src/pipeline.ts:273`). JSON bodies and binary hashes in that plan equal the live adapter payloads (`test/submit-live.test.ts`, dry-run payload equality). Store-assigned ids stay as `{appId}`, `{versionId}`, `{editId}`, and the same placeholders. | — |
| Live Apple submit | SPEC "Submit"; TECHNICAL milestones 10 and 13; DECISIONS 18 | PARTIAL | Mocked flow creates one version, resumes a failed screenshot without a second version, submits review, posts the review detail, and returns the privacy checklist. `POST /v1/apps` is not called. Missing build stops at `submit.build_missing`. The class conflict stays a warning: `test/apple-display.test.ts`. | Unverifiable from official docs, so this row stays PARTIAL. Apple's screenshot specifications page (re-read 2026-10-20) lists `1206×2622` under Dynamic Island (medium) and `2064×2752` under the 13-inch iPad, and it still contains two required-class statements. That page does not name `ScreenshotDisplayType`. The API enum page does not publish a pixel-to-enum table. Confirming `APP_IPHONE_61` and `APP_IPAD_PRO_3GEN_129` would take a real draft. CI does not call Apple. `scripts/live-smoke.ts` stays manual. No endpoint was added. |
| Live Google Play submit | SPEC "Submit"; DECISIONS 18 | DONE | One edit, image resume, track update, one commit, drift (including deletion of the reopened edit), `{ safetyLabels }` once for an importable CSV, `needs_human` with `privacy.data_safety` until `playDataSafetyFiled`, and upload of a user-built `.aab`: `test/submit-live.test.ts`. The tool posts those file bytes. It does not compile a bundle. | — |
| Idempotent live retry | SPEC "Submit"; TECHNICAL "Idempotency" | DONE | `submit_steps` recall and a second Apple submit after a successful review submission do not POST another version or review submission: `test/submit-live.test.ts`. An attempt left `submitting` with empty remote ids is reconciled by hashing the remote version or edit body against `request_hash`. A match is adopted. A mismatch is `submit.drift` and does not create a version or edit. Play has no documented edits list, so an edit is read only when its id is already stored. | — |
| Monitor | SPEC "Monitor"; TECHNICAL "Polling" | DONE | `waitMs` 0 is one poll. A longer wait uses ±10% jitter, 60s while a build is processing and 15min while `submitted` or `in_review`, honors `Retry-After` on 429, backs off 30s once on 5xx, and caps at 30 minutes. A packet already `released`, `rejected`, or `metadata_rejected` gets one confirming read. Unknown Play text stays `unknown`. `test/monitor-wait.test.ts`. | Play `inProgress` stays `approved` because it is the staged-rollout status (approved, not fully released). There is still no Play in-review value; an unmapped string is `unknown`. With credentials and no submit steps, monitor returns `unknown` and does not call the store. A wait without credentials does not spin. |
| Error translator | SPEC "Error translator" | DONE | Rules live in `docs/requirements/translator-rules.json`, one fixture each, including `policy` for a ranking claim in a title. `403` is auth for the HTTP status or code, and for permission phrases. A letter that only mentions the digits 403 stays `unknown`. The first sighting of an unseen message stays `unknown`. `test/translate.test.ts`. Output never says the next submission will be approved. | — |
| Rejection rescue | SPEC "Rejection-rescue loop" | DONE | A metadata rejection names the field and the child packet's field differs: `test/rescue.test.ts`. `INVALID_BINARY` and an `unknown` translation create no child. Three children of the store version, counted from the lineage root, then `rescue.limit`, including a later rescue of the original packet. Asset and privacy actions are applied in `src/rescue/apply.ts`. The child is a new hash with no review decision and is not submitted. | — |
| Launch Kit | SPEC "Launch Kit" | DONE | Export requires every targeted store to be `approved` or `released`: `test/launch-kit.test.ts`. Seal stores source captures by hash. `before-after/` places each capture beside its render. `post.md` drops sentences that hit the ranking denylist. | — |
| Local MCP server, 16 tools, SQLite, `~/.agentship` | SPEC "v1 scope"; TECHNICAL "MCP tools" (14) plus the two review tools | DONE | Registration: `src/server.ts` calls one register function per tool. Schemas and handlers: `src/tools/<tool>.ts` (`detect_project` through `export_launch_kit`). Stdio entry: `src/index.ts`. e2e drives detect → preflight → render → metadata → seal → dry-run submit → explain → monitor → Launch Kit → `open_review` for both fixtures: `scripts/e2e.ts`. Home mode `0700`: `src/home.ts:5-14`. SQLite: `src/db.ts`. | `get_packet` and `rescue` are not in the e2e script. `get_packet` is used by the Launch Kit tests. The technical recommendations still list fourteen tools; `open_review` and `record_review_decision` are the two additions. |
| Apple review contact and demo account on the wire | SPEC "Fields the APIs can carry", "Submit" | DONE | Contact is stored in `review-contact.json` and on the manifest without the password. Live submit posts `appStoreReviewDetails` with name, email, phone, notes, and demo username. `test/review-contact.test.ts` and `test/submit-live.test.ts`. | The password stays `[redacted]`. A human pastes it in App Store Connect. The review page names that step. |
| Apple privacy attestation after the human enters the label | SPEC "Store-difference engine" write behavior | DONE | A later `seal_packet` with `privacyAnswersEntered` sets `privacy.appleAttestation`. Submit still returns `privacy.answers.checklist` and does not write the label. After the flag the manifest and the checklist say it is an attestation the tool did not read back. `test/privacy-attestation.test.ts`. | The write endpoint stays unverified. Approval is still the existing review-decision row for the new packet hash. |
| Age rating, content rating, agreements, export compliance | SPEC "Fields that become a copy-ready packet", "Submit" Apple and Google preconditions | DONE | `seal_packet` stores `policyAnswers` and a `consoleChecklist`. The review page and submit manual steps name age rating, Play content rating, agreements, export compliance, and category. Nothing is posted. `test/policy-checklist.test.ts`. | Category stays unsent until the user confirms it, and a confirmed category is still not posted. An API error that names these forms still falls through the translator unless the text matches another rule. |
| `npx` distribution | TECHNICAL "Stack"; DECISIONS 2; README "Run it locally" | DONE | `prepack` runs `npm run build`. `bin` is `agentship-mcp` → `./dist/index.js`. `files` includes `dist` and `docs/requirements/snapshot.yaml`. Engines `node >=22.13`. CI deletes `dist/`, runs `npm pack`, installs the tarball, and completes MCP `initialize` plus `tools/list`. `scripts/pack-smoke.ts`. | The registry package is still unpublished. The owner runs `npm publish`. CI does not. `npm view agentship-mcp` stays 404 until that command. |
| Create the App Store Connect app record | SPEC "Submit" Apple preconditions; snapshot `apple_create_app_record_api` | NEEDS_HUMAN_BY_DESIGN | `src/stores/apple-submit.ts:127-131` returns `apple.app_record.missing` and does not call `POST /v1/apps`. | The missing-app HTTP fixture is not asserted. A static "App record" step is also always added (`src/pipeline.ts:536-541`). |
| Processed binary is a precondition | SPEC "Submit"; DECISIONS 7 | NEEDS_HUMAN_BY_DESIGN | No EAS, Xcode, Gradle, or `flutter build` invocation in `src/`. Apple stops with `submit.build_missing` when no `buildId` and no `VALID` build matches the marketing version (`apple-submit.ts:91-97`, `724-757`). | `submit.build_missing` is tested against a mock with no VALID build. The user still uploads the build. |
| Apple privacy nutrition-label write | SPEC "Store-difference engine"; snapshot `apple_privacy_write_api` | NEEDS_HUMAN_BY_DESIGN | Checklist step is asserted on a successful mock submit. `privacyAnswersEntered` records an attestation and still does not POST the label. | The write endpoint stays unverified. Filing is a console action. |
| Play Data safety when the packet CSV is not a Play Console export | SPEC "Store-difference engine"; DECISIONS 18 | NEEDS_HUMAN_BY_DESIGN | Non-importable packets get `privacy.data_safety` and stay `needs_human` after the listing commit. A later `playDataSafetyFiled` records the console filing without a POST. An importable name fixture posts `{ safetyLabels }` once. | A failed POST after commit is `privacy.data_safety.failed` and `needs_human`. Official question ids that are not in the fetched sample are not invented. |

## `npx` distribution

Checked on this tree after `npm ci` and `npm run build` (Node v22.23.3).

| Check | Result |
| --- | --- |
| `package.json` `bin` | `agentship-mcp` → `./dist/index.js` |
| `files` | `dist` and `docs/requirements/snapshot.yaml` |
| Shebang in `dist/index.js` | `#!/usr/bin/env -S node --disable-warning=ExperimentalWarning` |
| Snapshot from the compiled file | `dist/snapshot.js` resolves `../docs/requirements/snapshot.yaml`. From the repo that is the snapshot, version `2026-10-18.1`. |
| `npm pack` contents | 35 files: `dist/**`, `docs/requirements/snapshot.yaml`, `package.json`, `README.md`, `LICENSE`. Fonts, `sharp`, and `@resvg/resvg-js` are dependencies, not packed files. |
| Install the tarball and run the bin | The bin is a symlink to `dist/index.js`. An MCP `initialize` request returned `serverInfo.name` `agentship`, version `0.1.0`. The installed copy loaded snapshot `2026-10-18.1` from inside the package. |
| Registry | `npm view agentship-mcp` is HTTP 404. `npx -y agentship-mcp` cannot install the package. |
| Lifecycle | `prepack` runs `npm run build`. `dist/` stays gitignored. `npm pack` from a clean `dist/` still contains the bin. |

CI packs the tarball and launches it. It does not publish. The owner publishes with `npm publish`. `npm view agentship-mcp` stays 404 until that command succeeds.

## Pre-submission verification layer (merged in #14)

The read-only verification layer compares packed intent against store state and the current snapshot before the review and submit path. It does not replace the approval gate.

| Piece | Where |
| --- | --- |
| `verify` tool | `src/verify/verify.ts`, `src/tools/verify.ts`; documented in `docs/V1_STATUS.md` and `docs/VERIFICATION.md`. |
| Store reader (live Apple read; recorded payloads; Play unreadable without an edit) | `src/stores/reader.ts`. |
| Status provenance and store-confirmed Launch Kit gate | `src/db.ts`, `src/pipeline.ts`, `GLOSSARY.md`. |
| Packet integrity (immutable ids, record/disk/asset hash agreement, owner-only files) | `src/packet/integrity.ts`, `src/packet/seal.ts`, `src/launch/kit.ts`. |
| Privacy security answers persisted to the packet and Play CSV | `src/packet/seal.ts`, `src/privacy/project.ts`. |
| Corpus evidence harness and fixture corpus | `fixtures/corpus/corpus.json`, `scripts/corpus.ts`, `src/corpus/manifest.ts`, CI step. |
| Decision record | `docs/adr/0001-pre-submit-verification-layer.md`. |

Evidence tiers that still need a human: [#15](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/15) live read, [#16](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/16) public-app corpus, [#17](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/17) dogfood and beta cohort. The `0.x` publish checklist is in `docs/PUBLISHING.md`.

## Build to complete

Ordered by what a developer needs in order to ship one React Native or Flutter app to the App Store and Google Play. Each item is one PR. Acceptance tests are offline unless the row says otherwise.

### 1. Send Apple review contact, and name the demo password as a human paste

Status: DONE

Scope: When Apple is targeted, `seal_packet` requires name, email, and phone. Live submit reads `review-contact.json` and writes the App Store review-detail resource (name, email, phone, notes, demo username). The password stays `[redacted]` and a manual step tells the user to paste it in App Store Connect. Do not log the password.

Acceptance: A mock Apple submit contains the contact and username and does not contain the password string. Missing contact is `metadata.required.missing` and the packet stays a draft.

Depends on: none.

### 2. Refuse to seal an empty listing

Status: DONE

Scope: `seal_packet` treats a missing draft list like ungrounded copy. Required Apple and Play fields from the spec must be present for each targeted store and locale. What's new is omitted on the first Apple version and included only when the user supplies a changelog.

Acceptance: Seal with `confirmCopy: true` and no `build_metadata` call is a draft with `metadata.copy.ungrounded` or `metadata.required.missing`. A prepared fixture still seals.

Depends on: none. Lands cleanly before or after 1.

### 3. Gate locales

Status: DONE

Scope: A locale the project does not already contain is `locale.draft_translation` and cannot be sealed until that locale is confirmed. A tag absent from a verified store locale list in the snapshot is `metadata.locale.unsupported` for that store. Unverified locale rows warn. Screenshot captions for locale B are not the locale A render unless `captionSharedFrom` is set on the asset.

Acceptance: Requesting `ja` on an `en-US` fixture warns and blocks seal. Confirming `ja` clears the warning. An unknown tag against a verified enum blocks that store only.

Depends on: a locale list added to `snapshot.yaml` with status. Do not hardcode the enum in a handler.

### 4. Lock the ship stops that are already coded

Status: DONE

Scope: Tests only, plus a fix if a test fails. Cover `submit.build_missing` when Apple returns no `VALID` build. Cover `submit.drift` when a reopened Play edit has a different listing hash, including deletion of that edit. Cover a second `submit` after a successful Apple review submit and assert no second `POST /v1/appStoreVersions` and no second review submission.

Acceptance: Those three cases pass against the existing mock HTTP client. No new store behavior.

Depends on: none.

### 5. Make Play Data safety a visible unfinished step

Status: DONE

Scope: Keep the listing commit. If the CSV is not `# importable: yes`, the Play result stays `needs_human` with `privacy.data_safety` until a later call records that the user filed it or an importable CSV was posted. Add one fixture whose CSV is importable and assert `POST .../dataSafety` with `{ safetyLabels }` and no invented question ids.

Acceptance: The Harbor fixture no longer reports Play `submitted` while Data safety was skipped. The importable fixture posts once and a retry does not post again.

Depends on: none. Question ids stay limited to the fetched sample.

### 6. Record the Apple privacy attestation

Status: DONE

Scope: A later `seal_packet` (or a small field on `record_review_decision`) can set `privacy.appleAttestation = { entered: true, at }` after the user says the nutrition label was entered. The packet text calls it an attestation. Submit still does not write the label.

Acceptance: Before the flag, submit still returns `privacy.answers.checklist`. After the flag, the manifest says attestation and the checklist text says the tool did not read the label back.

Depends on: the review-decision store. No Apple write.

### 7. Checklist the console-only policy forms

Status: DONE

Scope: Age rating, Play content rating, agreements, and export compliance become checklist steps on the packet and on `open_review`. If the user supplies answers, store them on the packet. Do not POST them. Category stays user-confirmed and unsent until they confirm.

Acceptance: A sealed packet's review page and submit manual steps name each item. No request URL in the Apple or Play adapters matches those unverified writes.

Depends on: none.

### 8. Finish the screenshot studio

Scope: Commit golden hashes for one iPhone PNG, one Play phone PNG, and one feature graphic, and assert two renders match. Add an iPad fixture with `supportsIpad: true` and assert `2064×2752`. Assert an imported background changes the output hash and survives flatten. Run caption headlines through the same denylist as metadata. Apply `featureGraphicBox` padding so caption and logo sit in the center 80%, still marked heuristic.

Acceptance: The new tests pass in CI. A background fixture hash differs from the solid-color fixture. An iPad project emits `apple.ipad` and a phone-only project does not.

Status: DONE. `test/render.test.ts`, `test/goldens/screenshot-studio.json`, `fixtures/rn-ipad`.

Depends on: none.

### 9. Finish static design extraction

Scope: Read Expo icon and splash color, `flutter_launcher_icons` paths, and literal colors in asset catalogs and `colors.xml` without executing the app. Keep `source` as `extracted` when colors came from those files and only the font fell back; record the font substitution separately. Test dominant-icon inference when no color source exists.

Acceptance: `agentship.tokens.json` still wins field by field. A function-only theme file is ignored. No test imports or evaluates the fixture.

Status: DONE. `test/tokens.test.ts`. Default fixture pixels did not change, so the item 8 goldens still match.

Depends on: none. Screenshot goldens in 8 should be updated in the same PR if the default fixture pixels change.

### 10. Cover real detect edges

Scope: Fixture a monorepo with two apps under `apps/` and assert `project.framework.ambiguous` plus both roots. Do not follow symlinks (`lstat`). Record `eas.json` `ascAppId` on the project as an identifier, still dropping passwords. Read `expo.locales` when it is static JSON. Resolve Flutter launcher-icon paths into `design.logo` when the file exists.

Acceptance: The new fixtures pass. The existing RN, Flutter, ambiguous, and dynamic-config tests stay green. A symlink to `node_modules` is not walked.

Status: DONE. `test/detect.test.ts` and `test/ios-usage.test.ts`. Purpose-string needs are read from app source. A dependency name in `package.json` or `pubspec.yaml` is not a use of the API. Symlinks are not followed.

Depends on: 9 if both touch logo resolution. Otherwise none.

### 11. Make rescue apply the change and stop at three children

Scope: For every action with `target` `metadata`, `asset`, or `privacy` and `resubmit: true`, apply that change to the child. `target` `build` or `human` still stops with no child. Count descendants of the store version, not the revision of the packet the caller happened to pass. The fourth attempt returns `rescue.limit`.

Acceptance: A metadata fixture yields a child whose named field changed. `INVALID_BINARY` yields no child. Three successful rescues then `rescue.limit`. An `unknown` translation yields no child.

Status: DONE. `test/rescue.test.ts`, `src/rescue/apply.ts`. The child is sealed, not submitted, and has no review decision of its own.

Depends on: 2, so the child can still seal after the edit.

### 12. Export Launch Kit only after store approval

Scope: `export_launch_kit` succeeds only when every targeted store's latest status is `approved` or `released`. `in_review`, `submitted`, `sealed` with no status, and `unknown` return `launch_kit.not_approved` and write nothing. `status.md` keeps the approved-but-not-released wording.

Acceptance: The current sealed-but-unmonitored packet is refused. After a mocked status of `PENDING_DEVELOPER_RELEASE` / `approved`, the directory is written. `in_review` writes nothing.

Status: DONE. `test/launch-kit.test.ts`. Source captures are stored on the packet and copied beside the renders. `post.md` is passed through the ranking denylist.

Depends on: monitor already records status events. No store change.

### 13. Finish the monitor loop

Scope: Default `waitMs` 0 stays one poll. When `waitMs` is set, sleep with ±10% jitter, use the 60 s and 15 min constants, honor `Retry-After` on 429, and one 30 s backoff on 5xx inside the call. Cap at 30 minutes. A packet already `released`, `rejected`, or `metadata_rejected` gets one confirming read. Do not treat an unmapped Play string as `approved`.

Acceptance: A fake clock or a short budget shows the cap, the skip of a second terminal poll, and a 429 that waits on `Retry-After`. Unknown Play text stays `unknown`.

Status: DONE. `test/monitor-wait.test.ts`, `src/monitor/wait.ts`.

Depends on: none.

### 14. Make `npx -y agentship-mcp` installable

Scope: Add a `prepack` script that runs `npm run build` so `npm pack` and `npm publish` include `dist/`. Keep `files` and the `bin` path. Document that publish is a registry action by the package owner. Do not publish from CI in this PR.

Acceptance: `npm pack --ignore-scripts` is not the path under test. `npm pack` from a clean `dist/` produces a tarball whose `agentship-mcp` bin answers MCP `initialize`, and the packed server loads `docs/requirements/snapshot.yaml`. `npm view` stays 404 until a person publishes.

Status: DONE. `package.json` `prepack`, `.github/workflows/ci.yml`, `scripts/pack-smoke.ts`. The human publish command is `npm publish` in the README. CI does not publish.

Depends on: none. Publishing itself needs the owner's npm credentials (human).

## Refine and optimize later

Not required to complete the v1 ship path:

- AES-256-GCM vault and `master.key`. DECISIONS 14 closed this for API keys in favor of environment paths. Reopen that decision before building it. Demo-password handling is item 1 above, not a vault.
- Trademark and competitor warnings. The spec leaves those to the user.

Do not build in the completion plan: hosted watcher, Postgres, Drizzle, BullMQ, Redis, the Next.js share page, Mac, Apple TV, Vision, Watch, Wear, TV, Automotive, XR, iPhone Duo, Kids category, Play Families, Playwright console fallback, OS keychain, and a poller that runs without an MCP session.
