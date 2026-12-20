# Technical recommendations

How to build the contract in [SPEC.md](SPEC.md). Store facts are in [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md) and [requirements/snapshot.yaml](requirements/snapshot.yaml). Decisions that constrain this design are in [DECISIONS.md](../DECISIONS.md).

This is the architecture to implement, not a survey of options. Where a later scale path exists, it is named once and left out of v1.

## Stack

TypeScript, end to end. ESM only. One package, `agentship-mcp`, launched over stdio by any MCP client (Cursor, Claude Code, OpenCode, Codex, VS Code) — the server depends only on the standard MCP protocol. The MCP SDK's own first-server guide, fetched 2026-10-18, requires Node 20 or newer. Use the current Node LTS at package-create time, and record it in the package engines field.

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

MCP SDK, as documented on 2026-10-18 at the v2 docs (`https://ts.sdk.modelcontextprotocol.io/v2/`):

- `@modelcontextprotocol/server` and `serveStdio` from `@modelcontextprotocol/server/stdio`
- `registerTool(name, config, handler)` with an `inputSchema` of `z.object(...)`
- Zod 4, imported from `zod/v4`
- The v1 `server.tool()` helper is removed. Do not use it.

Pin the SDK major to the current v2 line when the package is created, and re-read the upgrade notes before bumping it. Schemas for domain objects (packet, finding, tokens, practices) are Zod, and the same schemas validate tool input, the manifest, and the snapshot file.

Other runtime libraries:

| Job | Library | Why |
| --- | --- | --- |
| HTTP to the stores | `fetch` in Node | No client framework. Adapters are thin. |
| Apple JWT | `node:crypto`, ES256 | Matches Apple's documented JWT shape. No JWT library. |
| Play auth | `node:crypto`, RS256 service-account JWT, scope `https://www.googleapis.com/auth/androidpublisher` | The signed assertion is exchanged at Google's token endpoint. `google-auth-library` and `jose` are not dependencies. |
| Image resize and flatten | `sharp` | Pixel-accurate output, alpha removal, hashes of the encoded file. |
| Layout | `@takumi-rs/core` → PNG | Layout from tokens and real font files. Sharp then flattens and sets the final dimensions. |
| Premium layout (optional) | `playwright-core` → headless Chromium | `backend: "html"` renders a self-contained HTML/CSS slide; `panelHtmlPath` exports agent-authored `.panel` HTML at store pixel sizes for store screenshots, Apple Creative Assets and the Play feature graphic. Opt-in; needs a Chrome/Chromium binary. Not used by default. |
| Local database | `node:sqlite` `DatabaseSync` | Node 22.13+ ships it. On 22.14 it still prints `ExperimentalWarning`, which the bin disables. |
| Secrets | environment paths | `AGENTSHIP_APPLE_*` and `AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH`. The AES-256-GCM vault in [DECISIONS.md](../DECISIONS.md) is not built. See [V1_STATUS.md](V1_STATUS.md). |

`playwright-core` is an optional dependency, and a browser is never required for the default renderer. The HTML backend is opt-in and fails with a clear message when no Chrome/Chromium binary is installed. See [Console fallback](#console-fallback).

Out of the default path, named so they are not "temporarily" added: Next.js, Postgres, Drizzle, BullMQ, Redis, a required browser, a font CDN, an LLM SDK inside the server. Copy drafting is the host agent's job, using the tool's grounding rules. The server checks limits and sources. It does not call a model.

## Process shape

```mermaid
flowchart LR
  host[any MCP client]
  mcp[agentship stdio MCP]
  adapters[Framework adapters]
  render[Takumi, sharp]
  stores[Store adapters]
  db[(SQLite)]
  disk[Packet files]
  asc[App Store Connect API]
  play[Play Developer API]

  host --> mcp
  mcp --> adapters
  mcp --> render
  mcp --> stores
  mcp --> db
  mcp --> disk
  stores --> asc
  stores --> play
```

One process. No worker. Tool calls are the only entry points. A tool that polls accepts `waitMs` and returns before 30 minutes. See [Polling](#polling).

Layout of the future package:

```text
src/
  server.ts            # McpServer registration only
  tools/               # one file per tool, schemas colocated
  project/             # RN adapter, Flutter adapter, Project schema
  design/              # token extractor, no execution
  preflight/           # findings
  render/              # layout, raster, golden tests
  privacy/             # neutral model and projections
  packet/              # canonical JSON, seal, child revisions
  stores/apple/        # JWT, read, write
  stores/google/       # service account, edits, data safety
  monitor/             # state map
  translate/           # error rules
  launch/              # export gate
  secrets/             # AES-GCM
  db/                  # sqlite
```

`src/server.ts` does not import a store SDK except through `stores/*`. `stores/*` does not import `sharp`. The render pipeline does not import a store client. That split is what makes the dry-run milestone possible before credentials exist.

## MCP tools

Fourteen tools. Each one does the job in its name. Inputs and outputs below are the Zod shapes. Handlers also return a short text content block for clients that ignore `outputSchema`; the text is `JSON.stringify` of the same object.

Confirm flags are booleans the agent must set. Every tool description that has one states: set this only after the user has agreed to the specific draft you are sealing or sending.

### `detect_project`

Input: `{ projectRoot: string }`

Output: `{ candidates: Project[]; chosen?: Project; findings: Finding[] }`

`chosen` is set when exactly one app matches. Otherwise `findings` contains `project.framework.ambiguous` and `candidates` lists the roots.

### `extract_design`

Input: `{ projectRoot: string; backgroundPath?: string }`

Output: `{ tokens: DesignTokens; filesRead: string[] }`

`backgroundPath` becomes `tokens.backgroundOverride` after a hash. Missing file is a tool error, not a finding.

### `preflight`

Input: `{ projectRoot: string; stores: ("apple" | "google")[]; locales: string[] }`

Output: `{ ok: boolean; findings: Finding[] }`

`ok` is true when no finding for the targeted stores or for `project` has severity `blocker`.

### `render_screenshots`

Input:

```ts
{
  projectRoot: string;
  stores: ("apple" | "google")[];
  captures: Array<{ id: string; path: string; locale: string }>;
  captions: Array<{ locale: string; captureId: string; headline: string; subhead: string }>;
}
```

Output: `{ assets: Asset[]; findings: Finding[] }`

Renders every applicable slot in the spec except the Play feature graphic and the Play icon. The icon is copied and checked, not recomposed.

### `render_feature_graphic`

Input: `{ projectRoot: string; locale: string; headline: string; subhead?: string }`

Output: `{ asset: Asset; findings: Finding[] }`

Separate tool so a model asked for screenshots does not also publish a cover.

### `build_metadata`

Input: `{ projectRoot: string; locales: string[]; stores: ("apple" | "google")[]; sourceText?: string }`

Output: `{ drafts: Array<{ store: "apple" | "google"; locale: string; fields: Record<string, string>; groundedIn: string[] }>; findings: Finding[] }`

`groundedIn` lists the file hashes or `"user"` for `sourceText`. Empty grounding produces `metadata.copy.ungrounded`.

### `map_store_differences`

Input: `{ practices: DataPractice[]; encryptionInTransit?: boolean; deletionMechanism?: boolean }`

Output: `{ appleSheet: unknown; playCsv: string; findings: Finding[] }`

Refuses a complete CSV when `privacy.map.incomplete` would fire. Returns the gaps instead of a partial CSV that looks submittable.

### `seal_packet`

Input:

```ts
{
  projectRoot: string;
  stores: ("apple" | "google")[];
  locales: string[];
  confirmCopy: boolean;
  confirmPrivacy: boolean;
  requiresLogin: boolean;
  reviewContact?: { name: string; email: string; phone: string; notes?: string };
  demoAccount?: { username: string; password: string };
  acknowledgeWarningIds?: string[];
  parentPacketId?: string;
}
```

Output: `{ packetId: string; dir: string; manifestHash: string; findings: Finding[] }`

`confirmCopy` and `confirmPrivacy` must be true. The handler checks the flags and also checks that drafts and practices exist. A true flag with an empty draft still fails `metadata.copy.ungrounded`. Demo passwords are encrypted and stored off the hashed manifest.

### `submit`

Input: `{ packetId: string; stores: ("apple" | "google")[]; dryRun: boolean; confirmSubmit: boolean; buildId?: string; release: "manual" | "automatic" }`

Output:

```ts
{
  results: Array<{
    store: "apple" | "google";
    status: InternalStatus;
    remoteIds: Record<string, string>;
    manualSteps: Array<{ title: string; detail: string; url?: string }>;
  }>;
}
```

`dryRun` defaults to true in the schema (`.default(true)`). Live submit requires `dryRun: false` and `confirmSubmit: true`. `release` defaults to `"manual"`.

### `monitor`

Input: `{ packetId: string; waitMs?: number }`

Output: `{ states: Array<{ store: "apple" | "google"; internal: InternalStatus; raw: string; changed: boolean; terminal: boolean }> }`

### `get_packet`

Input: `{ packetId: string }`

Output: the manifest, the latest status per store, and findings. This is the resume handle. Agents call it before they call submit again.

### `explain_store_error`

Input: `{ store: "apple" | "google"; rawText: string; code?: string; packetId?: string }`

Output: `{ translation: Translation }`

The raw text is stored hashed. It is not echoed back in full if it is longer than 4 KB; the output carries `summary`, `actions`, and `rawHash`.

### `rescue`

Input: `{ packetId: string; store: "apple" | "google"; rawText?: string; confirmCopy: boolean; confirmPrivacy: boolean }`

Output: `{ packetId?: string; stopped?: { reason: string; translation: Translation } }`

Creates a child packet or stops, per the spec. Never calls submit.

### `export_launch_kit`

Input: `{ packetId: string }`

Output: `{ dir: string; files: string[] }` or a tool error `launch_kit.not_approved`.

## Framework adapters

Both adapters implement:

```ts
interface FrameworkAdapter {
  id: "react-native" | "flutter";
  detect(root: string): Promise<DetectHit | null>;
  read(root: string): Promise<Project>;
}
```

`detect` is cheap and side-effect free. `read` performs the file reads listed in the spec. Neither shells out.

React Native files: `package.json`, `app.json`, `app.config.json`, `eas.json`, `ios/**/Info.plist`, `ios/**/*.pbxproj` (for `TARGETED_DEVICE_FAMILY` only), `android/app/build.gradle`, `android/app/build.gradle.kts`, `android/app/src/main/AndroidManifest.xml`.

Flutter files: `pubspec.yaml`, the same Android and iOS identity files, `lib/**/*.dart` capped at 200 files for the literal `ColorScheme` scan, `ios/Runner/Assets.xcassets`, `android/app/src/main/res/mipmap-*`.

A hit on `app.config.ts` or `app.config.js` sets `project.identity.dynamic_config` and still returns any JSON identity it could see. It does not transpile the config.

Monorepo search is depth 3 under `apps/` and `packages/`, with the skip list in the spec. Symlinks are not followed.

## Store adapters

```ts
interface StoreAdapter {
  id: "apple" | "google";
  reconcile(packet: Packet): Promise<ReconcilePlan>;
  dryRun(packet: Packet): Promise<DryRun>;
  submit(packet: Packet, plan: DryRun): Promise<SubmitAttempt>;
  poll(packet: Packet): Promise<RawStatus>;
}
```

`reconcile` reads the remote app and returns the diff against the packet. `dryRun` returns the requests it would send. `submit` sends them and persists the attempt before returning, using a write-ahead row so a crash mid-request is detectable on the next call.

### Apple

Auth: JWT as documented. Header `alg: ES256`, `kid`, `typ: JWT`. Team-key payload `iss`, `iat`, `exp`, `aud: appstoreconnect-v1`. Cache the token until one minute before `exp`. Cap `exp` at 20 minutes unless the call is on Apple's longer-lived exception list, which is read from their token docs during the Apple milestone and checked in. Individual keys use `sub: user` and no `iss`.

Base URL: `https://api.appstoreconnect.apple.com`.

v1 operations, in milestone order:

1. `GET /v1/apps?filter[bundleId]=` to prove the credential and find the record.
2. Read the latest `appStoreVersions` and whichever state attribute the payload has (`appVersionState` or `appStoreState`). Persist both if both appear.
3. Read builds and their processing state.
4. Write version localization fields the dry-run listed.
5. Upload screenshots through the asset flow the current docs describe. Apple's asset upload page, fetched 2026-10-18, says the older screenshot resources are deprecated in favor of the App Asset Library and placements. Implement the flow that the OpenAPI spec marks current at milestone time, and record the choice in the snapshot. Do not implement both.
6. Attach the build, set the release type, create the review submission.

Creating the app record stays a manual step until `unverified.apple_create_app_record_api` is cleared.

Roles: the key needs rights to manage the app and submit. The exact role name is whatever App Store Connect shows when the key is created (Account Holder or Admin can create team keys). The tool's auth error quotes the HTTP status and Apple's error id, and tells the user which capability failed. It does not guess a role string beyond what the current help page says.

### Google

Auth: service-account JSON, scope `https://www.googleapis.com/auth/androidpublisher`. The Play Console invite for that email is a manual precondition. A 403 with a permission body becomes `auth`, and the manual step says to invite the service-account email. It does not say to paste a password.

Edits, as documented:

1. `POST /androidpublisher/v3/applications/{packageName}/edits` copies the live state.
2. `PUT` listing fields and `POST` images inside the edit.
3. `PUT` the track assignment for an already-uploaded bundle.
4. `POST .../edits/{editId}:validate`, then `:commit`.
5. Data safety is not part of the edit. `POST /androidpublisher/v3/applications/{packageName}/dataSafety` with `{ safetyLabels }` takes effect on its own. Call it only after commit succeeds, and only when privacy is confirmed. If it fails, the packet status is `needs_human` with the CSV path on disk so the user can upload it in the console. The listing commit is not rolled back by a data-safety failure, because Google does not wrap those in one transaction. The attempt records that split.

Image `imageType` path segments used here are `phoneScreenshots`, `featureGraphic`, and `icon`, from the Android Publisher `AppImageType` reference. See [DECISIONS.md](../DECISIONS.md).

If commit fails because a console edit discarded the API edit, open one new edit and re-diff. Drift against the dry-run base hash stops the submit.

### Console fallback

```ts
interface ConsoleFallback {
  // Implemented by no class in v1.
  run(step: ManualStep): Promise<never>;
}
```

A later milestone may implement this with Playwright only when all of the following are true:

- The operation is still absent from the public API, with the OpenAPI or Discovery doc cited in the snapshot.
- The user passes `allowConsoleFallback: true` on that call.
- The session does not ask for an Apple ID or Google account password. If the site requires one, the step stays manual.
- Cookies are stored in the encrypted secret store, not in the packet and not in the app repo, and exports redact them.

Until that milestone, `ManualStep` is the output. There is no browser code in the tree, so it cannot be "just this once" called.

## Image pipeline

```text
tokens + caption + capture
        │
        ▼
     takumi (PNG, explicit font files)
        │
        ▼
        │
        ▼
     sharp (flatten onto background, strip alpha for screenshot slots,
            assert width × height, encode PNG or JPEG, sha256)
```

The Play icon skips Takumi. Sharp only inspects it: dimensions, 32-bit PNG, alpha present, byte length ≤ 1048576.

Determinism:

- Takumi and sharp versions are pinned and written into the packet.
- Fonts are the extracted files or the one bundled OFL face. No system font fallback, because machines differ.
- No network during render.
- PNG encoding uses sharp's default zlib settings pinned by the sharp version. The golden test compares hashes, not perceptual distance.
- If a dependency upgrade changes a golden hash, the change updates the fixture in the same commit and bumps `renderer` in new packets. Old packets keep their bytes on disk.

Layout constants (caption size, margins) live in one module, `layout.ts`, next to the golden fixtures. The center 80% rule for the feature graphic is marked `HEURISTIC` in that file.

Golden fixtures: one solid-color capture, one token file, one background override. Expected PNG hashes are committed. Two runs in the milestone check must match.

## Local-first storage

Directory `~/.agentship/`, mode `0700`, created on first tool call.

```text
~/.agentship/
  master.key              # 32 bytes, mode 0600
  agentship.sqlite        # mode 0600
  packets/<packetId>/
    manifest.json
    assets/...
    play-data-safety.csv
    launch-kit/...        # only after approval
  cache/fonts/...         # the bundled face, copied on install
```

The app repo is not written. An opt-in `--in-repo` is later. v1 has nowhere to put it, because a flag without a caller is unused surface.

### SQLite

```sql
create table projects (
  project_key text primary key,          -- sha256 of the canonical realpath
  framework text not null,
  display_name text not null,
  updated_at text not null,
  project_json text not null
);

create table packets (
  id text primary key,
  parent_id text references packets(id),
  project_key text not null,
  schema_version text not null,
  snapshot_version text not null,
  manifest_json text not null,           -- no secrets
  manifest_hash text not null,
  created_at text not null
);

create table findings (
  packet_id text not null references packets(id),
  finding_id text not null,
  severity text not null,
  payload_json text not null,
  primary key (packet_id, finding_id)
);

create table attempts (
  idempotency_key text primary key,      -- live: packetId:store  dry-run: packetId:store:dry
  packet_id text not null,
  store text not null,
  dry_run integer not null,
  remote_ids_json text not null,
  request_hash text,
  response_hash text,
  status text not null,
  created_at text not null,
  updated_at text not null
);

create table status_events (
  id integer primary key,
  packet_id text not null,
  store text not null,
  internal_status text not null,
  raw_status text not null,
  payload_hash text not null,
  created_at text not null
);

create table secrets (
  id text primary key,                   -- "apple" | "google" | "demo:<packetId>"
  nonce blob not null,
  ciphertext blob not null
);
```

Status events are append-only. A poll whose `payload_hash` equals the latest event writes nothing.

Secrets are ciphertext only. The manifest stores the Apple key id and issuer id, and the Play service-account email, so a human can see which credential sealed a packet. The private key material is only in `secrets`.

### Later hosted path

When a user opts in, later:

- The same packet manifest is the write model. Postgres stores it; Drizzle is the query layer.
- BullMQ on Redis runs the poller this process refuses to daemonize.
- The laptop remains able to submit with SQLite if the hosted service is down. The hosted watcher is a reader of store status, not the owner of the packet. If that split ever feels wrong, the decision to reopen is [DECISIONS.md](../DECISIONS.md) item 3, not a silent second writer.

No code for this path in v1. The manifest schema is the seam.

### Share page

Later, a Next.js route that reads one exported Launch Kit directory and renders `status.md`, the images, and the GIF. No login, no write API, no analytics. It is a proof page. It is not the product UI, and v1 has no frontend.

## Secrets

`master.key` is 32 random bytes from `crypto.randomBytes`, written once, mode `0600`. Values are AES-256-GCM with a random 12-byte nonce stored beside the ciphertext.

What is encrypted:

- App Store Connect `.p8` and the issuer id / key id pair (the ids are also stored in clear on the packet, as identifiers, not as secrets)
- Play service-account JSON
- Demo-account passwords

What is refused:

- Apple ID passwords
- Google account passwords
- Anything passed in a field named `password` that is not the review demo account

Tool arguments that arrive containing a `.p8` or a service-account JSON are written to the secret store and the argument is not logged. MCP clients log tool calls. The tool schema therefore takes file paths (`appleKeyPath`, `playServiceAccountPath`) and reads them itself, so the key material is not in the tool arguments. After a successful ingest the tool tells the user the path was read and does not echo the file.

Threat model, stated in the package README when it exists: this protects against accidental git commits and casual inspection of the SQLite file. It does not protect against someone who can read `master.key`. OS keychain storage is a later milestone.

Exports of a packet omit `secrets` rows. `export_launch_kit` does not receive the demo password.

## Status state machine

```mermaid
stateDiagram-v2
  [*] --> sealed
  sealed --> needs_human: console-only gap
  sealed --> submitting: live submit
  submitting --> submitted
  submitting --> failed_retryable
  failed_retryable --> submitting: same packet
  submitted --> in_review
  submitted --> unknown
  in_review --> rejected
  in_review --> metadata_rejected
  in_review --> approved
  in_review --> unknown
  rejected --> rescue_draft: packet-only fix
  metadata_rejected --> rescue_draft: packet-only fix
  rescue_draft --> sealed: child packet
  approved --> released
  released --> [*]
```

`unknown` and `needs_human` have no edge to Launch Kit and no edge to an automatic rescue. A later poll may leave `unknown`.

The Apple mapping is the enum in the snapshot. The Google mapping table in the implementation starts empty except for values read from the pinned Discovery document. An unmapped string is `unknown`.

## Polling

v1 has no daemon. `monitor` is a tool call.

- Default `waitMs` is 0: one poll, return.
- When `waitMs` is set, sleep with jitter of ±10% between polls, and return when a status changes, a terminal state is reached, or the budget is spent.
- Cap `waitMs` at 30 minutes. A longer watch is the user calling `monitor` again, or the later hosted poller.
- Suggested intervals, encoded as constants the tool uses when looping: 60 seconds while a build is processing, 15 minutes while the state is `submitted` or `in_review`.
- Honor `429` `Retry-After` when present. On `5xx`, one backoff of 30 seconds inside the same call, then `failed_retryable`.
- Do not poll a packet in `released`, `rejected`, or `metadata_rejected` except for a single confirming read.

Apple documents webhooks for status. They need a public URL. That is the hosted milestone, not v1.

## Error taxonomy

| Class | Examples | Retry | Child packet |
| --- | --- | --- | --- |
| `auth` | 401, bad JWT, Play service account not invited | After the user replaces the credential | No |
| `precondition` | No app record, no build, agreements unsigned | After the human step | No |
| `validation` | Field too long, locale rejected | No | Yes, via rescue |
| `asset_spec` | Alpha, wrong dimensions | No | Yes, via rescue |
| `policy` | Denylist in a title | No | Yes, via rescue |
| `review_rejection` | `REJECTED`, `METADATA_REJECTED` | No | Only if every action is packet-editable |
| `rate_limit` | 429 | Same packet, after `Retry-After` | No |
| `transient` | 5xx, network reset | Same packet | No |
| `unknown` | Unseen rejection text | No | No |

The rule table is a checked-in JSON file in the implementation, not a switch full of string matches scattered through adapters. New rules land with a fixture of the raw message and the expected `Translation`. A message that matches no rule is `unknown`, including the first time a real rejection is pasted in.

Translator output never includes the sentence that the next submission will be approved.

## Idempotency and reproducibility

Canonical manifest: JSON, UTF-8, keys sorted recursively, no whitespace. `packetId = sha256(manifest without id)`.

Renderer reproducibility: the golden test in the render milestone. A packet records `snapshotVersion`, `toolVersion`, and the sharp and Takumi versions. Rendering from the packet's hashed inputs with those versions is the definition of "the same submission".

Submit idempotency:

1. Insert the live `attempts` row with status `submitting` before the HTTP call.
2. The live key is `{packetId}:{store}`. A dry-run writes `{packetId}:{store}:dry` and may be overwritten. A dry-run must not occupy the live key, or the real submit would look like a duplicate.
3. On retry of a live attempt, if `remote_ids` are present, return them.
4. If the row is `submitting` and remote ids are empty, `reconcile` reads the store. Adopt the remote version or edit only when its content hash equals `request_hash`. Otherwise return `submit.drift` and leave the row for a person.
5. Google's discarded-edit case uses the same drift check.
6. Child packets are new ids and may submit. The parent attempt is not reused.

Clock skew does not enter the hash. `createdAt` is excluded from the hashed material the same way `id` is, so two seals of the same inputs in the same second are one packet, and two seals a minute apart are also one packet. The database row keeps the first `created_at`.

## Build order

One job per milestone. The check passes before the next milestone starts. Fixtures are synthetic directories in the implementation repo, not a real app and not a network call, until the milestone says otherwise.

| # | Job | Done when |
| --- | --- | --- |
| 0 | Package, ESM, SDK registration, Zod schemas for `Project`, `Finding`, `Packet`, snapshot loader | `detect` is not registered yet. A unit test loads `snapshot.yaml` and rejects an unknown `status`. |
| 1 | React Native adapter | Fixture with `app.json` returns a `Project`. Fixture with only `app.config.ts` returns `project.identity.dynamic_config` and does not execute the file. |
| 2 | Flutter adapter | Fixture with `pubspec.yaml` plus a tiny `Info.plist` returns the same `Project` shape. A repo with both frameworks returns two candidates. |
| 3 | Token extractor | `agentship.tokens.json` wins over a `colors.xml`. A theme file that is a function is ignored. No `import()` of the fixture. |
| 4 | Preflight | Missing privacy policy URL and an empty `NSCameraUsageDescription` are blockers. An inferred color is a warning. Acknowledging a blocker does nothing. |
| 5 | Render one iPhone PNG | Hash stable across two runs. Dimensions `1206×2622`. Alpha absent. |
| 6 | Play feature graphic and phone set | `1024×500` and `1080×1920`, no alpha. Icon fixture with alpha passes; a flattened icon fails `asset.play_icon`. |
| 7 | Metadata drafts | Over-long title fails `metadata.limit`. Empty sources fail `metadata.copy.ungrounded`. Keywords measured in UTF-8 bytes. |
| 8 | Privacy projection | A fixture practice with a purpose that exists only on one store yields `privacy.purpose.unmapped`. Seal is refused while the data-type map is incomplete. The map is filled in this milestone from the official pages, row by row, with URLs. |
| 9 | Seal | Same inputs produce the same `packetId`. A child records `parentId`. Demo password is absent from `manifest.json`. |
| 10 | Apple read-only | Against a recorded HTTP fixture, not a live account: list apps, read a version, map every snapshot enum value, and map an unknown value to `unknown`. |
| 11 | Play read-only | Recorded fixture: insert-edit is not called. GET listing parsed. An unmapped track status becomes `unknown`. |
| 12 | Dry-run submit | Both adapters return the request list and write an `attempts` row with `dry_run = 1`. No live call. |
| 13 | Live submit, one store | Behind `confirmSubmit`, against a developer sandbox or an account the implementer owns. Second call with the same packet id does not create a second version. Then the other store. |
| 14 | Monitor | Recorded payload sequence walks `submitted` → `in_review` → `approved` → `released`. A repeated payload writes no second event. |
| 15 | Translate and rescue | A metadata fixture yields a child packet. An `INVALID_BINARY` fixture yields no child. The third child hits `rescue.limit`. |
| 16 | Launch Kit | `export_launch_kit` returns a tool error `launch_kit.not_approved` for `in_review` and writes the directory for `approved`. |

Milestone 13 is the first one that needs real credentials. Everything before it runs offline in CI.

## Risks

| Risk | What we do |
| --- | --- |
| Store rules move | Snapshot version on every packet. Blockers only from `verified` rows. |
| The iPhone screenshot class conflict | Warning until a real draft settles it. Recorded in the snapshot. |
| Apple privacy has no public write | Checklist and attestation. No browser. |
| Play review status is opaque | `unknown`, which cannot release a Launch Kit. |
| Token extraction misses a dynamic theme | `design.tokens.inferred` and `agentship.tokens.json`. We do not execute the app to get a better answer. |
| Render output drifts across machines | Pinned renderer, bundled font, golden hashes. |
| An agent sets `confirmSubmit` without asking | Tool descriptions forbid it. The server cannot see the conversation. The flag is still required so the call is explicit in the transcript. |
| Secrets in MCP logs | Credentials are file paths, read by the tool, never arguments. |
| Data safety commit is not in the edit transaction | Recorded on the attempt. CSV left on disk if the post fails. |
| April 2027 iPhone Duo requirement | In the snapshot now. Not a v1 slot. |
| This spec's unverified rows get implemented as gates anyway | Milestone 0's snapshot loader test fails the build if a blocker id is wired to a row whose status is not `verified`. That test is part of milestone 0, not a follow-up. |

## Open questions

Clear these by editing the snapshot, not by deciding them inside a tool handler.

1. Does the current OpenAPI document allow `POST /v1/apps`?
2. Is there a privacy-details write resource in that document?
3. Which JSON attribute carries the live version state on a real response?
4. Which Play tracks field means in review, rejected, and live?
5. What is the current App Store marketing-icon spec, in pixels and alpha?
6. Does the Play Console counter use UTF-16, code points, or grapheme clusters?
7. What are the exact `imageType` strings on `edits.images`?
8. Does the public Apple API return the resolution-center message body, or only the state?
9. Which Play "App content" declarations are required for a simple phone app with no ads, and which of those have API writes?
10. When iPad support is unset in an Expo app, what does the generated Xcode project actually contain? The adapter should treat it as `unknown` until that is checked against a current Expo template.

Questions 1–8 block a gate. They do not block milestones 0–9.
