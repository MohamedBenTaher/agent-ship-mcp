# AgentShipMCP

[![CI](https://github.com/MohamedBenTaher/agent-ship-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/MohamedBenTaher/agent-ship-mcp/actions/workflows/ci.yml)

AgentShipMCP gets one React Native or Flutter app submitted to the App Store and Google Play. The app already exists and already builds. This package prepares the store packet, dry-runs the submission, and, after a human approves that exact packet, submits it with the developer's API credentials.

v1 is a local stdio MCP server. There is no account and no hosted queue. It does not compile, sign, or edit the app.

The product contract is [docs/SPEC.md](docs/SPEC.md). What this tree actually implements, including the live-submit gate, is [docs/V1_STATUS.md](docs/V1_STATUS.md).

## Run it locally

Node 22.13 or newer. On a fresh clone, `pnpm install && pnpm e2e` installs dependencies, builds `dist/index.js`, and runs the end-to-end check:

```bash
pnpm install && pnpm e2e
```

To start the stdio server:

```bash
npm install
npm run build
npm start
```

`npm start` launches the stdio server from `dist/index.js`. `npm run dev` runs the TypeScript entry with `tsx`. Cursor or Claude Code should point at the built file until the package is published:

```json
{
  "mcpServers": {
    "agentship": {
      "command": "node",
      "args": ["--disable-warning=ExperimentalWarning", "/absolute/path/to/agentship-mcp/dist/index.js"]
    }
  }
}
```

After publish, the same bin is:

```json
{
  "mcpServers": {
    "agentship": {
      "command": "npx",
      "args": ["-y", "agentship-mcp"]
    }
  }
}
```

`npx -y agentship-mcp` installs that published package. It is not on the registry yet.

## Try it on your app first

If you have an app that already builds, get a first-pass report before wiring the MCP client:

```bash
npm install
npm run build
npm run dogfood -- --app /absolute/path/to/your/app
# optional: add real screenshots for the render checks
npm run dogfood -- --app /absolute/path/to/your/app --captures /absolute/path/to/screenshots
```

It detects the framework, reads identity and design from static files, runs preflight and the metadata draft, renders any supplied screenshots, and writes `dogfood-report.md` with every blocker, warning, and next step. It does not seal, submit, or contact a store. The report lists the exact MCP tool order to use in Cursor or Claude Code once the blockers are fixed.

### Run it from your app repo (no absolute path on every call)

Every root-based tool (`detect_project`, `extract_design`, `preflight`, `render_screenshots`, `render_feature_graphic`, `build_metadata`, `map_store_differences`, `seal_packet`) accepts `projectRoot` as optional. When it is omitted, the tool uses `AGENTSHIP_PROJECT_ROOT` if set, otherwise the server's working directory. So a client that starts the server in your app repo can call `detect_project` with no arguments.

```json
{
  "mcpServers": {
    "agentship": {
      "command": "node",
      "args": ["/absolute/path/to/agent-ship-mcp/dist/index.js"],
      "env": {
        "AGENTSHIP_PROJECT_ROOT": "/absolute/path/to/your/app"
      }
    }
  }
}
```

For the terminal, run the first-pass checker from inside your app repo. `dist/` is gitignored, so run `npm run build` in the MCP checkout once after pulling (the wrapper below does that automatically):

```bash
cd /absolute/path/to/your/app
sh /absolute/path/to/agent-ship-mcp/scripts/dogfood.sh
sh /absolute/path/to/agent-ship-mcp/scripts/dogfood.sh --captures ./screenshots
```

The wrapper keeps your app directory as the project root, builds the MCP checkout if `dist/` is missing, and writes `dogfood-report.md` into the app repo. `npm run dogfood` inside the MCP checkout uses the current directory, or pass `--app`. After the package is published, the same command is `npx agentship-dogfood`.

## Bring your own captures, assets, and copy

- **Screen map first.** `map_app_screens` writes `agentship/app-screen-map.json` (and `.md`) listing the main screens, their features, routes, and screenshot file. Then `generate_capture_flow` reads that map and emits one `takeScreenshot` per screen for Maestro, Flutter `integration_test`, or Detox. Also callable from a terminal: `npm run map:screens -- --prompt "home, saved, settings" --app <dir>` then `npm run capture:flow -- --provider maestro --app <dir>`.
- **Captures and rendered output.** Everything lives in the app repo under `agentship/`: source screenshots in `agentship/appscreenshots/`, rendered store assets in `agentship/appscreenshots/rendered/`. Configure a provider in `agentship.project.json` under `captures` (a directory, or a command that writes into `$AGENTSHIP_CAPTURE_OUT`); `capture_screenshots` stores the set and `render_screenshots` uses it with no arguments. Recipes are in [docs/CAPTURES.md](docs/CAPTURES.md). The tool runs your command; it never launches the simulator by itself.
- **Polished assets.** `customAssets` in `agentship.project.json` replaces any rendered slot and locale with your own file at seal time, still validated against the snapshot.
- **Copy.** `metadataOverrides` overrides drafted metadata per store and locale before preflight and sealing.
- **Privacy policy.** `generate_privacy_policy` drafts a policy from the recorded practices and security answers and writes it into the app repo; missing facts are marked TODO. It is not legal advice and it does not file anything.

- **Report.** `generate_report` renders `agentship-report.html` — a dashboard of the project, pipeline step status, findings, rendered assets, metadata, privacy practices, and packet status. `npm run dogfood` also writes `dogfood-report.html` next to the markdown.

Details: [docs/CUSTOM-RESOURCES.md](docs/CUSTOM-RESOURCES.md).

## Publish

`0.x` is a beta: it makes no measured real-app quality claim yet. The checklist, the caveats to put in the release note, and the post-publish steps are in [docs/PUBLISHING.md](docs/PUBLISHING.md); the evidence plan is [docs/VERIFICATION.md](docs/VERIFICATION.md).

Publishing is a registry action by the package owner. From a clean checkout of the version you want to release:

```bash
npm publish
```

`prepack` runs `npm run build`, so the tarball contains `dist/` even though `dist/` is gitignored. The `bin` is `agentship-mcp` → `dist/index.js`. `engines` is Node `>=22.13`. CI runs `npm pack` (which builds) and launches the packed bin over stdio. CI does not publish. `npm view agentship-mcp` stays 404 until this command succeeds.

State and packets go to `AGENTSHIP_HOME`, or `~/.agentship` when that variable is unset. The directory is created mode `0700` when the process is allowed to.

Store credentials are optional, but the agent always asks for them: `seal_packet` and `open_review` return `storeAccess.ask` with a step-by-step guide per store while a key is missing, and the review page has a Store API access section with the same steps. Hand them over with `configure_store_credentials`, which validates them offline and stores only the key file paths and public ids in `AGENTSHIP_HOME/credentials.json` (mode `0600`). Environment variables, below, take precedence. Neither the keys nor their paths are written into the repo, into SQLite, or into a packet. The process signs tokens locally and redacts key material from errors.

App Store Connect uses a team API key. In App Store Connect, Users and Access → Integrations → App Store Connect API, create a key that can manage the app, then point the environment at it:

```bash
export AGENTSHIP_APPLE_KEY_ID="the key id"
export AGENTSHIP_APPLE_ISSUER_ID="the issuer id"
export AGENTSHIP_APPLE_KEY_PATH="/absolute/path/AuthKey_XXXXXXXX.p8"
```

The `.p8` file is the ES256 private key. An Apple ID password is not accepted.

Google Play uses a service-account JSON file. In Play Console, invite that service-account email on the app, then:

```bash
export AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH="/absolute/path/play-service-account.json"
```

A Google account password is not accepted.

Without those variables, `submit` returns the request plan and `credentials: "missing"`. Each JSON body in that plan is the body the live adapter sends. Store-assigned ids are placeholders, and screenshot or bundle bytes are recorded as `bodySha256`. It does not invent a store response. A live write also requires `dryRun: false`, `confirmSubmit: true`, a sealed packet, and an `approved` review decision for the current packet hash. Any missing piece returns `needs_human` or `sealed` with `executed: []`.

To check that the credentials can read the stores, without submitting:

```bash
export AGENTSHIP_PLAY_PACKAGE_NAME="com.example.app"   # Play only
npm run smoke:live
```

`scripts/live-smoke.ts` lists one page of App Store Connect apps, and for Play it opens an edit and deletes it. It is not run by `npm test` or CI. It prints HTTP status and counts, not tokens.

## Tools

Implemented:

- `detect_project`
- `extract_design`
- `preflight`
- `render_screenshots`
- `render_feature_graphic`
- `map_app_screens`
- `capture_screenshots`
- `generate_capture_flow`
- `build_metadata`
- `map_store_differences`
- `generate_privacy_policy`
- `generate_report`
- `seal_packet`
- `open_review`
- `record_review_decision`
- `submit` (dry-run by default; a live write needs the approval gate and credentials)
- `monitor`
- `verify`
- `get_packet`
- `explain_store_error`
- `rescue`
- `export_launch_kit`
- `configure_store_credentials` (optional App Store Connect and Google Play keys; no arguments returns status and the generation steps)

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e
npm run corpus -- --fixtures-only
```

`npm test` covers React Native detect, Flutter detect, token extraction, linter blockers and warnings, packet generation for both stores, image dimensions, the status state machine, error translation, Launch Kit export, the pre-submission review page, and live submit with a mocked HTTP client. No test calls Apple or Google. `npm run corpus -- --fixtures-only` scores documented rejection causes and false blockers from `fixtures/corpus/corpus.json`; `npm run corpus` also runs dated `kind: app` entries, and `npm run corpus:add` appends one with a store listing or a documented cause. `npm run verify:live -- --bundle-id <id>` is the manual read-only live check for a credentialed developer (`AGENTSHIP_ALLOW_LIVE_READ=1`). `npm run dogfood -- --app <path>` is the local first pass and is not part of CI; `--capture` also runs the configured capture provider. `npm run dogfood -- --capture` runs the configured command provider before rendering. `npm run e2e` builds, then starts `dist/index.js` over stdio and runs detect → preflight → render → packet → Launch Kit → review page against `fixtures/react-native-basic` and `fixtures/flutter-basic`. `npm run bench:render` times that Harbor render and prints PNG and GIF bytes. `npm run smoke:live` is the manual credential check. Neither bench nor the live smoke is part of CI.

## Pipeline

1. **Detect** the project and normalize it to one internal model, whether the app is React Native or Flutter. A monorepo reports each app under `apps/` or `packages/` and asks for one root. Symlinks are not followed. `eas.json` can supply an App Store Connect app id; an Apple ID password in that file is ignored. Static Expo locale maps are read. iOS purpose-string needs are read from app source. A camera package listed in `package.json` is not, by itself, a use of the camera. Colors come from static token files, not from running the app. A missing font file is recorded as a substitution and does not throw away colors that were read from the project.
2. **Preflight** and block a submittable packet on store-breaking gaps. That includes a ranking claim in the name or title, an emoji in the Play title, a missing demo account when login is required, and an empty iOS purpose string. Acknowledging a blocker leaves the blocker in place. Caption text is checked with the metadata denylist.
3. **Screenshot studio** renders store-style hero previews at the snapshot sizes: a full-bleed brand gradient, a large wrapped headline and subhead, and the capture in a rounded, shadowed frame with the logo. Captions default from the app screen map, so each screenshot names the screen and its features. iPad output is included only when the project supports iPad. An imported background replaces the gradient and stays in the flattened PNG. Caption headlines are checked with the same denylist as metadata. Re-rendering the same inputs yields the same bytes. `npm run bench:render` prints milliseconds and bytes for the Harbor fixture. It is not part of CI.
4. **Metadata pack** drafts the fields the packet can carry, including Apple promotional text and review notes, and writes a copy sheet for the fields the APIs do not accept yet. Sealing without that draft stays a draft. Each requested locale uses its own project text. The primary paragraph is not copied onto the others. Apple what's new is included only when `build_metadata` receives a changelog. A locale the project does not already contain cannot be sealed until `confirmedLocales` names it. Store locale tags come from `snapshot.yaml`. `map_store_differences` projects privacy and returns the snapshot rows for asset slots, metadata fields, and review steps. On-device-only data stays off both collected sets. A verified data type with no sample question id stays off the importable Play CSV.
5. **Review** the packet on a local HTML page, then record an approval for that exact content hash.
6. **Submit** the sealed packet. The default is a dry-run. A live call runs only when `dryRun` is false, `confirmSubmit` is true, the recorded approval matches the current packet hash, and that store's credentials are present. The sealed manifest hashes font files and the rest of the design tokens. Detect writes that project into the local `projects` table. Drafts and rendered assets are stored on the same row. An older database that kept those payloads in `work_items` is migrated on open, and that table is dropped. The demo password in the packet is `[redacted]`. API keys stay on environment paths.
7. **Monitor** local, mocked, or polled status. `waitMs` 0 is one poll. A longer wait sleeps with jitter, honors `Retry-After`, and stops at 30 minutes. Then translate a rejection into a change list. The rule table is `docs/requirements/translator-rules.json`. A ranking claim in a title is `policy`. An HTTP 403 is an auth error. A letter that only mentions those digits stays unknown. The first sighting of an unseen message stays unknown. The translation does not say the next submission will be approved. `rescue` applies a metadata, asset, or privacy edit to a child packet and stops after three children of that store version. It does not submit the child. The child needs a new review approval of its own hash. A binary or unknown rejection creates no child. `verify` can run before the review page: it reads store state read-only, reports version or identity drift as blockers, and never writes to the store or the packet.

`open_review` writes `review.html` in the packet directory, plus one ZIP of images per store under `downloads/`, and returns a `file://` URL. It does not start a server and does not open a browser. The page carries the AgentShip MCP mark and opens on an action plan that sorts every finding, console form and project gap by owner: done for you, a tool call your agent can make, or steps for you. It also flags copy defects preflight does not block on, such as a short field cut mid-word or keyword bytes spent on stop words. Then, for each store and locale, it shows the listing text, with a copy button and a store-limit counter on every field, and every iOS and Android image, each zoomable in a lightbox and downloadable. After that come blockers and warnings, the manual console checklist, the optional store API access steps, privacy, and the hash being approved. Images are relative paths next to that file. The page cannot record the decision itself: `file://` cannot write into the packet store. `record_review_decision` stores the human decision for one content hash. A confirmed submit without an `approved` decision for the current hash returns `needs_human` and does not call a store. A dry-run does not require that approval. A draft review page is still written and says NOT SUBMITTABLE.

A live `submit` records each finished store call in `executed` (`store`, `operation`, `resourceId`, `at`) and in SQLite. Calling `submit` again after a partial failure reuses those rows: it does not create a second App Store version or a second Play edit for the same packet. If the attempt is still `submitting` and has no remote ids, the next call reads the remote version or edit and adopts it only when that body matches the stored request hash. A mismatch stops with `submit.drift`. `monitor` reads the recorded version or track when credentials are present. `AGENTSHIP_MOCK_STATES` still replaces that poll. Apple privacy nutrition labels stay a checklist. After you enter the label in App Store Connect, seal again with `privacyAnswersEntered`. That stores an attestation and still does not write or read the label back. Play Data safety is posted only when the packet CSV is marked importable. Otherwise the listing commit is kept and Play stays `needs_human` until you file the form and pass `playDataSafetyFiled`, or until an importable CSV is posted. The review page names that step.

When Apple is targeted, `seal_packet` requires a review contact name, email, and phone. Live submit writes those, plus notes and the demo username, to the App Store review detail. The demo password is stored as `[redacted]` and is not sent. The review page tells you to paste it in App Store Connect.

Age rating, Play content rating, agreements, export compliance, and category are checklist steps on the packet and on the review page. Pass `policyAnswers` to store them. The tool does not post those forms. Category stays unsent until you confirm it, and a confirmed category is still not posted.

Optional `submit` fields for a live call: `buildId` (an already-uploaded App Store build), `playVersionCode`, `playTrack` (defaults to `production` when a version code is set), and `playBundlePath` (an `.aab` you already built). The tool does not compile one.

Launch Kit writes a local folder only after every targeted store is `approved` or `released`: status, before/after images with each source capture beside its render, a preview GIF, and a post draft. Sentences that hit the ranking denylist are left out of `post.md`. It does not contact a store and it does not post. A draft, a sealed packet that has not been approved, `in_review`, `submitted`, and `unknown` return `launch_kit.not_approved` and write nothing. `status.md` says "Approved, not released." when that is the recorded state. See [the spec](docs/SPEC.md).

## Who it is for

A developer who has a React Native or Flutter app, a signing setup they already use, and an App Store Connect API key or a Play Console service account. They want an agent in Cursor or Claude Code to do the store work on that machine.

v1 is built for one app on one machine. It is the wrong tool for a release team pushing dozens of accounts through a hosted queue. That queue is a later opt-in, specified in [the technical recommendations](docs/TECHNICAL_RECOMMENDATIONS.md).

## Anti-jobs

- It does not write, refactor, or design the app.
- It does not compile, code-sign, or invoke EAS, Xcode, or Gradle.
- It does not manage ads, ASO experiments, or custom product pages.
- It does not promise that a review will pass, or how long a review will take.
- It does not post to X or any other network.
- It does not create Apple or Google accounts, and it does not ask for those account passwords.
- It does not file privacy answers the developer has not confirmed.
- It does not report a store submission that did not happen.
- It does not claim measured real-app verification quality before Tier 1 evidence exists; the release note carries that caveat.

The full boundary is in [the spec](docs/SPEC.md#anti-jobs) and [decisions](DECISIONS.md).

## Repo map

| Path | What it decides |
| --- | --- |
| [src/server.ts](src/server.ts) | MCP registration only. |
| [src/tools/](src/tools/) | One file per tool. The schema sits next to the handler. |
| [fixtures/](fixtures/) | React Native and Flutter projects used by the tests. |
| [fixtures/corpus/](fixtures/corpus/) | Corpus manifest: documented outcomes, expected blockers, baseline column. |
| [GLOSSARY.md](GLOSSARY.md) | Canonical vocabulary for the contract, review gate, and verification layer. |
| [docs/adr/](docs/adr/) | Decisions that changed the product's shape. |
| [docs/CAPTURES.md](docs/CAPTURES.md) | Capture providers and recipes for Maestro, Flutter, Detox, and directories. |
| [docs/CUSTOM-RESOURCES.md](docs/CUSTOM-RESOURCES.md) | Custom polished assets, metadata overrides, and the privacy policy generator. |
| [docs/CORPUS.md](docs/CORPUS.md) | How to add accepted apps and documented causes to the corpus. |
| [docs/PUBLISHING.md](docs/PUBLISHING.md) | The `0.x` beta publish checklist and caveats. |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | Verification evidence plan and gates. |
| [docs/SPEC.md](docs/SPEC.md) | Product contract. Features, gates, v1 scope, anti-jobs. |
| [docs/TECHNICAL_RECOMMENDATIONS.md](docs/TECHNICAL_RECOMMENDATIONS.md) | Stack, MCP tools, data model, milestones. |
| [docs/STORE_DIFFERENCES.md](docs/STORE_DIFFERENCES.md) | Apple versus Google, and what the engine does with each difference. |
| [docs/requirements/snapshot.yaml](docs/requirements/snapshot.yaml) | Normative sizes, limits, and enums. Snapshot `2026-10-18.1`. |
| [docs/V1_STATUS.md](docs/V1_STATUS.md) | What shipped, the live-submit gate, and where the code diverges. |
| [DECISIONS.md](DECISIONS.md) | Decisions that should not be relitigated during implementation. |
| [LICENSE](LICENSE) | MIT. Rationale in [DECISIONS.md](DECISIONS.md). |

## How to use these specs

1. Read [DECISIONS.md](DECISIONS.md) before choosing a library or a shortcut.
2. Treat [docs/SPEC.md](docs/SPEC.md) as the contract. A behavior that contradicts it is a bug, unless [docs/V1_STATUS.md](docs/V1_STATUS.md) records the difference.
3. Load numbers from [snapshot.yaml](docs/requirements/snapshot.yaml). When the prose and the snapshot disagree, the snapshot wins, and the prose is fixed in the same change.
4. Anything tagged `UNVERIFIED` is not safe to enforce. Clear the tag by reading the linked source, then update the snapshot.

## Fact discipline

Store rules change, and two sections of the same Apple page currently disagree about which iPhone screenshot class is required. That conflict is recorded, not smoothed over, in the [snapshot](docs/requirements/snapshot.yaml) and in [store differences](docs/STORE_DIFFERENCES.md). The implementation renders `1206×2622` and keeps the class mismatch as a warning.

## Beta testers wanted

The first `0.x` release is a beta. If you are shipping a React Native or Flutter app and want a second pair of eyes before submission, try `npm run dogfood -- --app <path>` or the full MCP flow, then file a [beta run report](.github/ISSUE_TEMPLATE/beta-run-report.md). What is useful to the project: a real blocker it caught, a finding that was wrong, time saved, and any trust breach (a store action or state printed that did not happen). Zero trust breaches is the bar for 1.0.

Tracking issues: [#16 Tier 1 public-app evidence](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/16) · [#15 Tier 2 live read](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/15) · [#17 Tier 3 trial / 1.0](https://github.com/MohamedBenTaher/agent-ship-mcp/issues/17).

## License

[MIT](LICENSE). The copyright line is "AgentShipMCP contributors", 2026.
