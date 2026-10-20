# Decisions

These decisions are closed for v1. Reopen one by editing this file and the spec section it points at, in the same change. They exist so implementation does not drift back into a hosted app, a browser bot, or a code generator.

Each item states the choice and why the rejected alternative loses.

v1 of the server now lives in this repository, next to the spec. Where the code and a closed decision disagree, the difference is written in [docs/V1_STATUS.md](docs/V1_STATUS.md). Decisions 1, 2, and 14 below are updated to match that.

## 1. Spec and server live in this repo

The repository holds the product contract and the v1 server that implements it. The spec files stay the contract. The server is `src/`, not a mocked store that pretends a review was accepted.

Product contract: [docs/SPEC.md](docs/SPEC.md). Build contract: [docs/TECHNICAL_RECOMMENDATIONS.md](docs/TECHNICAL_RECOMMENDATIONS.md). What shipped: [docs/V1_STATUS.md](docs/V1_STATUS.md).

## 2. MCP-first, one `npx` install, no signup

The user already has Cursor or Claude Code. v1 is a stdio MCP server those clients launch. A website with an account would add a second product and a credential the store APIs do not require.

Distribution target: `npx -y agentship-mcp`, from the `agentship-mcp` bin in `package.json`. Until the package is published, run the local build described in [README.md](README.md). There is no account and no hosted queue.

## 3. Local-first

Packets, renders, status history, and secrets stay on the machine that runs the tool. SQLite plus a local file store is the v1 system of record.

A hosted queue (Postgres, Drizzle, BullMQ, Redis, a status watcher) is specified as a later opt-in for people who want monitoring while the laptop is closed. It is not required to submit, and v1 does not include the client for it. Shipping both now would split the status state machine across two writers.

## 4. Store APIs are the submission path

App Store Connect is called with a JWT signed by the user's API key. Google Play is called with the user's service account. The browser is not the happy path.

Playwright is reserved for a later fallback, and only for an operation that the current public API cannot perform. v1 does not depend on Playwright. Where the API cannot write a field, v1 emits a copy-ready checklist. That is reproducible. A browser session is not.

Console-only steps that v1 refuses to automate, pending verification, are listed in [snapshot.yaml](docs/requirements/snapshot.yaml) under `unverified`.

## 5. The linter gates submission

`submit` rejects a packet that has any blocker for the target store. There is no `force` flag. Warnings can be acknowledged by id. Blockers cannot.

A force flag becomes the default the first time an agent is impatient. The gates exist because the common failures (missing privacy policy URL, empty permission reasons, wrong screenshot spec) are cheaper to catch locally than as a rejection.

The finding ids and severities are part of the contract in [the spec](docs/SPEC.md#preflight).

## 6. Launch Kit is post-approval

The shareable status page, the before/after set, the GIF, and the X-ready post are produced only after the store has approved the version. They are an export. They are not a step in submit, and a missing GIF cannot block a submission.

v1 writes that export to a local directory. A small Next.js page that hosts it is a later opt-in, specified so it does not grow a dashboard into v1.

## 7. The binary is a precondition

The tool attaches a build the developer has already uploaded, or it stops and names the missing build. It does not compile, code-sign, or call EAS, Xcode, or Gradle.

Compiling is a different product: macOS runners, signing material, and a failure mode that looks like a store failure. Mixing them makes every store bug look like a build bug.

## 8. The tool does not edit the app

Rejection rescue may edit the sealed packet: metadata, assets, privacy answers. When the rejection requires an application change, rescue emits a change list and refuses to resubmit until a new build id is supplied. It does not patch source.

This keeps "does not write your app" true under the stressful case, which is the case where an agent will try to be helpful.

## 9. Design tokens are parsed, never executed

Token extraction reads static files: `agentship.tokens.json`, JSON manifests, XML resources, YAML, and object literals. It does not `import()` the app, does not `eval` a config function, and does not run `dart` or Node against the project.

Executing the project would run whatever the repository contains, with the user's store credentials on the same machine. Static parsing is weaker and acceptable. Where the tokens are dynamic, the tool asks for `agentship.tokens.json`.

## 10. Generated copy and privacy answers need a human confirm

The tool drafts description, keywords, screenshot captions, and the privacy projection. `seal_packet` refuses to seal unless `confirmCopy` and `confirmPrivacy` are true. Tool descriptions tell the agent to show the draft and set those flags only after the user agrees.

Store privacy forms are legal statements. An agent that files them unattended will file a confident wrong one. The same rule applies to feature claims the code does not support: the draft must be grounded in text the project or the user already supplied.

## 11. No device frames in v1

Screenshots are the UI capture on a background from the design tokens, with a caption set in the app font. They do not sit inside a drawn phone.

Device chrome goes stale. Apple's own screenshot page already lists an iPhone Duo class that becomes required in April 2027. Google's preview-asset guidance also warns that device imagery dates quickly. A frame template is a liability, not a feature.

## 12. Store facts live in one snapshot

Sizes, character limits, enums, and known API gaps live in [docs/requirements/snapshot.yaml](docs/requirements/snapshot.yaml), with a `fetched_on` date and a status of `verified`, `conflict`, `unverified`, or `choice`.

Code loads the snapshot. Prose quotes it. A checker that encodes a pixel size from memory is a bug. `UNVERIFIED` items may warn. They may not block a submission.

The privacy data-type crosswalk lives in the snapshot `data_type_map`. Rows are taken from the Apple privacy details page and the Play Data safety page. A pairing whose definitions do not match, or a type that exists on only one store, stays `status: unverified` and must not block sealing. Play question ids that were not in the fetched sample CSV are not invented. See [docs/V1_STATUS.md](docs/V1_STATUS.md).

## 13. MIT is the placeholder license

[LICENSE](LICENSE) is MIT so the spec and the eventual server can be read, copied, and shipped as an `npx` MCP package without a custom license review. MIT is the usual license for that ecosystem.

This is a placeholder. Replace it before a commercial or source-available release. The copyright line is "AgentShipMCP contributors", 2026, because this spec does not pick a legal entity.

## 14. Secrets are user-supplied API credentials, encrypted locally

v1 accepts an App Store Connect API key (issuer id, key id, `.p8`) and a Google Play service-account JSON. The shipped server does not copy those files into SQLite or into a packet. It reads `AGENTSHIP_APPLE_KEY_ID`, `AGENTSHIP_APPLE_ISSUER_ID`, `AGENTSHIP_APPLE_KEY_PATH`, and `AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH` from the environment. `~/.agentship` is still mode `0700` and holds the database and packet files. The AES-256-GCM vault described in the first draft of this decision is not built. See [docs/V1_STATUS.md](docs/V1_STATUS.md).

v1 does not store an Apple ID password or a Google account password. v1 does not integrate OS keychains, because the native modules that do that fight `npx` installs. The threat model is accidental commit and casual disk read. A process that can read the environment can read the key files.

Review-demo passwords are store metadata, not platform credentials. The packet writes `[redacted]` in `review-contact.json` and omits the password from the hashed manifest.

## 15. Packets are immutable and content-addressed

A sealed packet is never edited. A change, including a rescue, writes a child packet with `parentId` set. The packet id is the hash of its canonical manifest. A live submit's idempotency key is `{packetId}:{store}`. A dry-run uses `{packetId}:{store}:dry` so the rehearsal does not consume the live key.

Re-running submit on the same packet reconciles with the store before it creates a second version or a second edit. That is the reproducibility guarantee: same inputs, same snapshot version, same renderer versions, same bytes.

## 16. One neutral project model

React Native and Flutter adapters both emit `Project`. Store adapters both consume `Packet`. A feature that special-cases a framework past the adapter boundary, or a store past the store adapter, is out of contract.

The model is defined in [the spec](docs/SPEC.md#project-model).

## 17. v1 stores are App Store iOS and Google Play phone

Mac, Apple TV, Vision, Watch, Wear OS, Android TV, Automotive, and XR are later. Their asset rules are real and different, and they are omitted so v1 can submit a normal phone app. iPad screenshots are in v1 only when the project actually supports iPad.

Kids category and Play Families are later. They are policy products of their own.

## 18. A live submit is credentialed, hash-bound, and resumable

A store write happens only when `dryRun` is false, `confirmSubmit` is true, the packet is sealed with no blockers, an `approved` review decision matches the current packet content hash, and that store's credential files are present. Every other call keeps the dry-run result: `needs_human` or `sealed`, and `executed: []`.

The rejected alternative is a live flag that arms the client whenever credentials exist. That flag (`AGENTSHIP_ALLOW_LIVE_WRITE`) was removed. Credentials on disk are not approval of a particular packet. The review decision is, and it is void when the hash changes.

Tokens are signed in process with `node:crypto`. Apple is ES256, header `alg`, `kid`, `typ: JWT`, payload `iss`, `iat`, `exp`, `aud: appstoreconnect-v1`, with `exp` under 20 minutes. Play is an RS256 service-account assertion (`iss`, `scope`, `aud`, `iat`, `exp`, no `sub`) exchanged at the OAuth token endpoint. A JWT library and `google-auth-library` were rejected so the signing code stays in this repo and secret material has one path. Sources: [Generating tokens for API requests](https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests) and [Using OAuth 2.0 for server to server applications](https://developers.google.com/identity/protocols/oauth2/service-account#jwt-auth). Scope: `https://www.googleapis.com/auth/androidpublisher`.

Apple flow, App Store Connect API: resolve the app with `GET /v1/apps?filter[bundleId]=` and do not `POST /v1/apps`; find or create the `appStoreVersion` for the marketing version; write localizations and app info from the sealed packet; upload screenshots with the reserve, upload, and commit flow; attach a build that already exists; create a review submission and submit it. Screenshot upload follows [Uploading assets to App Store Connect](https://developer.apple.com/documentation/appstoreconnectapi/uploading-assets-to-app-store-connect): `fileName`, `fileSize`, PUT each `uploadOperations` entry with its `requestHeaders`, then commit `uploaded: true` and `sourceFileChecksum` (MD5). The App Asset Library is not implemented beside this flow. Display types `APP_IPHONE_61` and `APP_IPAD_PRO_3GEN_129` are the screenshot-set filter values whose accepted sizes match the snapshot pairs. Apple does not publish a pixel-to-enum table ([screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), [list screenshot sets](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-appstoreversionlocalizations-_id_-appscreenshotsets)). A size rejection stays an asset error. Review submission uses `POST /v1/reviewSubmissions`, `POST /v1/reviewSubmissionItems`, and `PATCH /v1/reviewSubmissions/{id}` with `submitted: true`.

Play flow, Android Publisher v3: `edits.insert`, `listings.update` per locale, image upload, optional track update, `edits.validate`, `edits.commit` with `changesInReviewBehavior=ERROR_IF_IN_REVIEW`. Image types are `phoneScreenshots`, `featureGraphic`, and `icon` ([AppImageType](https://developers.google.com/android-publisher/api-ref/rest/v3/AppImageType), [images.upload](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.images/upload)). Commit behavior is documented on [edits.commit](https://developers.google.com/android-publisher/api-ref/rest/v3/edits/commit). Track release statuses used by `monitor` are the `Track` release `status` enum. An expired edit is opened once more; a changed listing hash is `submit.drift` and the new edit is deleted.

Steps are stored in SQLite (`submit_steps`) and returned on `executed`. A retry reads them before it creates another version, screenshot, edit, or image group. That is decision 15 applied to partial failure.

What stays manual, and why:

- Apple privacy nutrition labels. The public pages still do not document a write. Snapshot `apple_privacy_write_api` stays unverified. The step is `privacy.answers.checklist`.
- Play Data safety. The write is real: [`POST .../applications/{packageName}/dataSafety`](https://developers.google.com/android-publisher/api-ref/rest/v3/applications/dataSafety) with `{ safetyLabels }`. The body has to be a Play Console CSV export ([Data safety help](https://support.google.com/googleplay/android-developer/answer/10787469)). The packet CSV is a projection. It is posted only when it is marked `# importable: yes` and has data rows. Otherwise the step is `privacy.data_safety`. A failed POST after a successful commit stays `needs_human` and does not roll the commit back.
- Creating the app record, the first Play bundle, agreements, and export compliance. Those are preconditions the APIs report or the help pages leave in the console.
