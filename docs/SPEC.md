# Product spec

Status: contract for v1. Date: 2026-10-18.

Normative numbers live in [requirements/snapshot.yaml](requirements/snapshot.yaml) (`2026-10-18.1`). This document says what the product does. [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md) says how the two stores diverge. [TECHNICAL_RECOMMENDATIONS.md](TECHNICAL_RECOMMENDATIONS.md) says how to build it. Closed choices are in [DECISIONS.md](../DECISIONS.md).

## Job

AgentShipMCP takes one React Native or Flutter app that already builds and submits it to the App Store, Google Play, or both. It prepares the packet, blocks on store-breaking gaps, submits what the store APIs accept, and watches until the version is approved, rejected, or stuck on a step only a human can do.

The user is a developer in any MCP-capable client (Cursor, Claude Code, OpenCode, Codex, VS Code, …). The tool is a local MCP server over stdio. v1 has no signup, no hosted service and no harness-specific SDK.

## Pipeline

The stages run in order. A later stage may read an earlier stage's output. It may not skip a failed gate.

| Stage | Produces | Advances when |
| --- | --- | --- |
| Detect | A `Project` | The framework is unambiguous and the identity fields resolve |
| Preflight | A list of findings | Zero blockers for every targeted store |
| Screenshot studio | Sized, hashed assets | Every required slot for the targeted stores exists and matches the snapshot |
| Metadata pack | Localized drafts plus a privacy projection | The user has confirmed copy and privacy |
| Seal | An immutable packet | Canonical manifest hashed; blockers still zero |
| Submit | Store remote ids, or a human checklist | Dry-run reconciled, then a confirmed live submit |
| Monitor | A status event | A terminal state, or a typed `unknown` that is not treated as success |

Launch Kit is not a stage. It is an export available after approval. See [Launch Kit](#launch-kit).

## Project model

Framework adapters normalize both kinds of app into one `Project`. Everything after detect speaks `Project` and never re-reads a framework file.

```ts
type Framework = "react-native" | "flutter";

type Project = {
  framework: Framework;
  root: string; // absolute path used for reads; not part of the packet hash
  identity: {
    displayName: string;
    version: string; // marketing version, e.g. 1.4.0
    buildNumber: string;
    ios?: { bundleId: string; supportsIpad: boolean | "unknown" };
    android?: { applicationId: string };
  };
  platforms: Array<"ios" | "android">;
  locales: string[]; // BCP-47, primary first
  permissions: Array<{
    platform: "ios" | "android";
    key: string; // Info.plist usage key, or Android permission name
    reason?: string; // iOS purpose string, when present
  }>;
  design: DesignTokens;
  sources: string[]; // files the adapter actually read, for the packet
};
```

### React Native adapter

Detect when `package.json` lists `react-native` or `expo` as a dependency or devDependency.

Read identity from static JSON only:

- Expo: `app.json` / `app.config.json` fields `expo.ios.bundleIdentifier`, `expo.android.package`, `expo.version`, `expo.ios.buildNumber`, `expo.android.versionCode`, `expo.icon`, splash fields, `expo.locales` when present.
- Bare: `ios/**/Info.plist` (`CFBundleIdentifier`, `CFBundleShortVersionString`, `CFBundleVersion`, usage-description keys) and `android/app/build.gradle` or `build.gradle.kts` (`applicationId`, `versionName`, `versionCode`). Gradle is scanned for those assignments. It is not executed.
- `eas.json` may supply the Asc app id and the application id. Ignore any Apple ID password field. Do not use an Apple ID as an API credential.

When the Expo config is `app.config.ts` or a function in `app.config.js`, the dynamic values are unresolved. The adapter returns the static parts and a blocker `project.identity.dynamic_config` that tells the user to commit the resolved ids into `app.json` or `agentship.project.json`. The function is not evaluated. See [DECISIONS.md](../DECISIONS.md).

`supportsIpad` is `true` or `false` only when the project says so (`TARGETED_DEVICE_FAMILY`, or Expo `supportsTablet`). Otherwise it is `"unknown"`, and preflight emits `apple.ipad.support_unknown`. The tool then waits for the user. It does not guess, because an iPad-capable app needs a 13-inch screenshot set.

### Flutter adapter

Detect when `pubspec.yaml` declares the Flutter SDK.

Read:

- `pubspec.yaml` `name`, `description`, `version` (`x.y.z+build`), and `flutter.assets`
- `android/app/build.gradle` or `.kts` for `applicationId`, `versionName`, `versionCode`
- `ios/Runner/Info.plist` for the bundle id, versions, and usage-description keys
- `AndroidManifest.xml` for declared permissions
- launcher icon paths referenced by `flutter_launcher_icons` or the default mipmap / `AppIcon.appiconset`

The same dynamic-config rule applies: no `dart run`, no execution of the project.

### Shared detect rules

- If both frameworks match, return both candidates and stop with `project.framework.ambiguous`.
- If `projectRoot` is a monorepo, search `apps/*` and `packages/*` down to depth 3. Skip `node_modules`, `build`, `.dart_tool`, `ios/Pods`, and `android/.gradle`. If several apps match, return the list and require an explicit root.
- A missing bundle id or application id for a platform the user wants to ship is a blocker (`project.identity.ios` or `project.identity.android`).
- Detect writes `Project` into the local store. It does not modify the app.

## Design-system inheritance

Screenshot and cover output use the app's visual system. The token object is:

```ts
type DesignTokens = {
  source: "override" | "extracted" | "inferred";
  color: {
    background: string;
    surface: string;
    text: string;
    primary: string;
    secondary: string;
    accent: string;
  };
  font: {
    family: string;
    files: Array<{ weight: number; path: string; sha256: string }>;
  };
  logo: { path: string; sha256: string };
  spacing: number; // base unit in px
  radius: number;
  backgroundOverride?: { path: string; sha256: string };
};
```

Resolution order:

1. `agentship.tokens.json` at the project root. These values win field by field. The font entry accepts `font.family` with either `font.path` or weighted `font.files`.
2. Static framework tokens. React Native: literal color objects in `tailwind.config.js` and theme files that are JSON or object literals. Flutter: `ThemeData` / `ColorScheme` constructors whose arguments are literals, plus `colors.xml`. Font files: Flutter `pubspec.yaml` `fonts:` assets and the TTFs of installed `@expo-google-fonts/*` packages.
3. Native assets: `colors.xml`, asset catalogs, `pubspec.yaml` flutter icons, Expo icon and splash color. Font files in project font directories (`assets/fonts` and the usual siblings).
4. Inferred: dominant color of the app icon, plus a bundled OFL fallback font. `source` is `"inferred"`. Preflight raises a warning `design.tokens.inferred`. Submission is allowed. The packet records the inference so the user can see it.

Font paths that are not font files are rejected; weights are inferred from file names when the source does not state them. Every resolved file is registered with the renderer and captions pick the nearest weight, so a bold headline uses the app's real bold face.

A user-imported background (`backgroundOverride`, or a path passed to the render tool) replaces the generated background layer only. It does not replace the UI capture, the caption, or the logo. The override is hashed into the packet.

Rules that keep this honest:

- The extractor never executes app code. See [DECISIONS.md](../DECISIONS.md).
- Fonts passed to the renderer are files, not family names looked up on the machine. If no file resolves, the bundled OFL face is used and the substitution is stored on the packet.
- The renderer does not fetch fonts or images from the network. Re-running a packet offline must produce the same bytes.

## Screenshot and cover generation

The studio composites store images. It does not launch simulators, emulators, or devices. Captures are inputs: PNGs the user or their existing CI already produced.

v1 has no device frames. Each output is a background, a caption, and the UI capture. Layout, one and only one in v1:

- Background: full bleed. Screenshots use a gradient from token `color.surface` to `color.background`; the Play feature graphic stays flat `color.background`. An imported override replaces the generated background in both.
- Brand lockup at the top when a logo resolved: the logo beside the project display name in tracked caps, coloured `color.primary` when it carries against the surface and `color.text` when it does not.
- Caption below the lockup, in the resolved font family: a short headline in the bold weight and one supporting line in the medium weight, in the locale's language.
- The capture below the caption, scaled to fit, never cropped in a way that hides the top or bottom of the UI. Contain, don't cover. It sits on a deck of two offset rounded cards tinted `color.primary` and `color.accent` at low opacity; depth without a blur pass.
- Logo is small. On the Play feature graphic the logo must not dominate the frame. Google's preview-asset page says a feature graphic that repeats the app icon competes with the icon already shown beside it.
- iOS asset generation follows Apple's [App Store Asset Best Practices](https://developer.apple.com/app-store/asset-best-practices/): real UI in use (Guideline 2.3 Accurate Metadata), 4+ age-rating appropriateness on all store-visible assets, first 1–3 slides sequenced for App Store Search results, focal point inside the center safe area, and no pricing, discounts, website URLs, copyright symbols (`©`), competing platform names, or Apple-designated recognitions (*Editor's Choice*, *App of the Day*, *Game of the Day*, *Apple Design Award*) in caption overlays.

### Slots

| Slot | When | Size |
| --- | --- | --- |
| App Store iPhone screenshot | iOS is targeted | Implementation choice `1206×2622`, which is one of the accepted Dynamic Island (medium) sizes. See the conflict below. |
| App Store iPad screenshot | `supportsIpad === true` | Implementation choice `2064×2752`, one of the accepted 13-inch sizes. |
| Play phone screenshot | Android is targeted | `1080×1920`. Publish minimum is 2. v1 aims for 4 when at least 4 captures exist, which matches Google's recommendation-eligibility guidance and is still a choice. |
| Play feature graphic | Android is targeted | `1024×500`, 24-bit PNG, no alpha. This is the cover. |
| Play 7-inch and 10-inch tablet screenshots | Android is targeted | `1200×1920` and `1600×2560`, inside the phone side and aspect limits. One of each per capture, uploaded as `sevenInchScreenshots` and `tenInchScreenshots`. |
| Play icon | Android is targeted | `512×512` 32-bit PNG with alpha, generated from `playIcon` or the app icon. A source smaller than 512 is not upscaled; `asset.play_icon` stays a blocker. |
| App Store icon | iOS is targeted and the app icon is at least 1024 | `1024×1024` opaque PNG for the AppIcon asset catalog. It ships in the build; the API does not upload it. |
| App Store product page header | iOS is targeted and a capture exists | `3840×1646` 21:9 PNG. Critical artwork stays inside the `1646×661` safe area at `(1097, 493)` from Apple's Creative Assets specification. |
| App Store Search results | iOS is targeted and a capture exists | `3840×2560` 3:2 PNG (Apple accepts 1920×1280–3840×2560). Critical artwork stays inside the `2168×1030` safe area at `(836, 765)`. Both creative slots apply the category style inferred from the project description (finance, travel, productivity, health, food, education, games or utility), with a safe-area brand lockup, one highlighted benefit line and the real UI capture. |

Apple has no feature-graphic slot. "Cover" in this product means the Play feature graphic plus the first App Store screenshot, rendered from the same tokens. The product does not invent a third Apple asset.

Counts, formats, and the alpha rule are in the snapshot. Apple accepts JPEG or PNG and rejects alpha. Play phone screenshots and the feature graphic are JPEG or 24-bit PNG without alpha. The Play icon is the opposite: 32-bit PNG with alpha, 512×512, at most 1024 KB. The flatten step used for screenshots must not run on the Play icon.

### Conflict: which iPhone class is required

Apple's screenshot specification, fetched 2026-10-18, says both of the following:

- The required iPhone size is Dynamic Island (medium).
- The Face ID (large) size is required when Dynamic Island (large) screenshots are absent.

v1 generates Dynamic Island medium and records the conflict. It does not claim the Face ID (large) requirement is satisfied by scaling. The submit milestone confirms the class against a real App Store Connect draft before a class mismatch can block a user. Until that confirmation, a class mismatch is a warning, and a hard spec failure (alpha, zero screenshots, dimensions outside every accepted size) is a blocker.

iPhone Duo sizes become required in April 2027 for apps using the iOS 27.1 SDK. They are out of v1. The snapshot records them so the date is not a surprise.

### Captures

Each capture has an id, a file path, and a locale. Render refuses to upscale a capture by more than 1.5× (`asset.capture.upscale`). Missing captures for a required slot are blockers (`asset.capture.missing`). The studio does not synthesize a fake UI.

Caption strings are locale-specific and go through the same copy-confirmation rule as metadata. They are linted as text. v1 does not OCR pixels inside a capture.

### Outputs

Every asset record:

```ts
type Asset = {
  slot:
    | "apple.iphone"
    | "apple.ipad"
    | "play.phone"
    | "play.feature_graphic"
    | "play.icon";
  locale: string;
  path: string;
  sha256: string;
  width: number;
  height: number;
  format: "png" | "jpeg";
  hasAlpha: boolean;
  captureIds: string[];
};
```

Re-rendering with the same captures, tokens, captions, snapshot version, and renderer versions yields the same bytes. That check is a milestone, not a hope. See [the build order](TECHNICAL_RECOMMENDATIONS.md#build-order).

## Metadata pack

The pack drafts every field the two stores ask for, per locale the project already ships. Locales are listed in [Locales](#locales).

### Fields the APIs can carry

Where the public API can write the field, the packet stores the value and submit writes it.

Apple version localization, from the platform-version page: description (4000 characters, plain text), keywords (comma-separated, each term longer than two characters; the Connect reference says 100 bytes and the product-page guide says 100 characters — v1 rejects UTF-8 byte length over 100), promotional text (170 characters), what's new (4000 characters, required only after the first version, unavailable on the first), support URL (required), marketing URL (optional). App information: name (2–30 characters), subtitle (30), privacy policy URL (required). Review information: contact name, email, phone in international form, notes (4000 bytes), and a demo account when the user says the app requires login.

Google listing, from the Play Console setup page: title (30), short description (80, required), full description (4000). Graphics: the assets in the table above.

Character-counter ambiguity for Play is unverified. Until it is checked, a string fails the limit when either its Unicode code-point length or its UTF-16 length exceeds the published maximum.

### Fields that become a copy-ready packet

When the current API cannot write a field, the pack still produces the answer, the user confirms it, and submit returns the checklist with the exact values to paste. v1 does not open a browser to paste them.

Known members of this set, each `UNVERIFIED` until the OpenAPI check in the snapshot is cleared:

- Creating the App Store Connect app record. Apple's help documents creating it in the website.
- Apple privacy nutrition answers. The pages fetched show them entered in App Store Connect and do not document a write endpoint.
- Play legal consents, and the first APK upload. Google's edits guide says the API can change an existing app that already has an APK uploaded in the console, and that it cannot complete the legal consents required to publish.
- Age-rating questionnaires and the Play content-rating questionnaire. Collect answers into the packet if the user offers them. Write them only after the current API shape is confirmed. Otherwise they are checklist items.

The checklist is part of the packet, so a second run produces the same checklist.

### Draft grounding

Draft text may quote, in order: the user's own input to the tool, `pubspec.yaml` `description`, Expo's description fields, and the first paragraph of the project README. It may not invent features from screen file names. If those sources are empty, the draft is empty and `metadata.copy.ungrounded` is a blocker until the user supplies the text.

What's new on an update may quote a user-supplied changelog. On the first Apple version the field is omitted, because Apple says it is unavailable there.

### Policy wording

A denylist drawn from the fetched Play metadata policy and the Apple product-page keyword guidance is applied to strings the tool will send:

- Blockers on the Apple name, subtitle, and keywords, and on the Play title: ranking or price claims. The starter list, from Google's own examples, is `Best`, `#1`, `Top`, `New`, `Free`, `Discount`, `Sale`, `Million Downloads`, plus the obvious forms `#1` and `No. 1`. Match case-insensitively, on whole tokens, so "Freezer" is not "Free".
- Warnings on descriptions, promotional text, screenshot captions, and feature-graphic headlines. Google's preview-asset page puts several of those bans under "highly recommended" and says failing them does not take down the listing. The metadata policy still forbids misleading metadata on screenshots and descriptions, so the warning stays visible. It does not block.

The denylist is data in the implementation, seeded from that list, and versioned with the snapshot. Trademark and competitor-name checks are not automated. The keyword warning tells the user that Apple cites those as rejection causes.

## Store-difference engine

One neutral privacy model is projected onto each store. The projection is the product's moat: the same answers become Apple's privacy details and Google's Data safety form, with the gaps called out instead of coerced.

```ts
type InternalPurpose =
  | "app_functionality"
  | "analytics"
  | "personalization"
  | "third_party_advertising"
  | "developer_advertising"
  | "developer_communications"
  | "fraud_security_compliance"
  | "account_management"
  | "other";

type DataPractice = {
  dataTypeId: string; // internal id; mapped per store in the snapshot
  collected: boolean;
  shared: boolean;
  linkedToUser: boolean;
  usedForTracking: boolean;
  optional: boolean;
  ephemeral: boolean;
  purposes: InternalPurpose[];
};
```

Projection rules:

- A purpose that exists on one store and not the other is surfaced as `privacy.purpose.unmapped`, and the user confirms the destination purpose. The engine does not silently fold Google's "fraud prevention, security, and compliance" into Apple's "app functionality", and it does not fold "developer communications" into "advertising".
- Apple's "tracking" flag and "linked to user" flag are required on the Apple sheet. Google has no single tracking flag; tracking facts are carried as sharing plus an advertising purpose, and the checklist says so.
- Google's "sharing", "optional vs required", "ephemeral", "encryption in transit", and "deletion request" questions are required on the Play sheet. Apple's nutrition label does not ask them. They stay on the Play projection only.
- On-device-only data is "not collected" on both stores, using each store's definition in [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md). The engine still records the permission, because a permission with no practice is a finding (`privacy.permission.undeclared`), not proof of innocence.
- The data-type id map ships incomplete. Submit of a privacy section is blocked by `privacy.map.incomplete` until the snapshot contains a reviewed row for every data type on both official pages. A starter of axes and purposes is already in the snapshot. Inventing the missing rows is a spec violation.

Write behavior:

- Google Data safety has a documented write: `POST /androidpublisher/v3/applications/{packageName}/dataSafety` with the CSV in `safetyLabels`. Submit uses it after `confirmPrivacy`. The CSV is generated from the current template's question ids. Those ids are imported from Google's sample CSV at implementation time, not memorized here. The page documents the mechanism and a sample; it does not freeze the ids.
- Apple privacy answers are a checklist until a write endpoint is verified. The user sets `privacyAnswersEntered` on a later seal after they have entered them. v1 cannot read the label back, so this is an attestation, and the packet says so. The tool must not describe the attestation as an API verification.

The same engine projects asset slots, metadata fields, and review steps. Those matrices are in [STORE_DIFFERENCES.md](STORE_DIFFERENCES.md). A new store field is a new row in the snapshot plus a projection, not a branch in a screen.

## Preflight

Preflight is a pure function from `Project`, drafts, and assets to findings. `submit` runs it again and refuses on any blocker for the targeted store. Warnings do not block. `acknowledgeWarningIds` silences specific warnings for that seal. There is no way to acknowledge a blocker.

```ts
type Finding = {
  id: string;
  severity: "blocker" | "warning";
  store: "apple" | "google" | "both" | "project";
  stage: "detect" | "design" | "preflight" | "assets" | "metadata" | "submit";
  field?: string;
  message: string;
  fix: string;
};
```

Ids are stable. The implementation may add ids. It may not change the severity of an id listed here without a spec change.

### Blockers

| Id | Condition |
| --- | --- |
| `project.framework.ambiguous` | Both frameworks match and the user has not picked a root |
| `project.identity.ios` / `project.identity.android` | Targeted platform has no bundle id or application id |
| `project.identity.dynamic_config` | Identity lives in code the adapter will not execute |
| `apple.privacy_policy_url.missing` | iOS targeted and no privacy policy URL |
| `google.privacy_policy_url.missing` | Android targeted and no privacy policy URL |
| `apple.support_url.missing` | iOS targeted and no support URL |
| `apple.permission_reason.missing` | A usage-description key is present and empty, or a referenced protected API has no key. Cite Guideline 5.1.1 only after its wording is re-read; until then the message says the purpose string is missing |
| `asset.capture.missing` | A required slot has no capture |
| `asset.spec` | Dimensions, format, alpha, or count violate a verified snapshot rule |
| `asset.play_icon` | Android targeted and the 512×512 32-bit icon is missing or over 1024 KB |
| `play.feature_graphic.missing` | Android targeted and no 1024×500 feature graphic |
| `metadata.limit` | A field exceeds a verified limit |
| `metadata.copy.ungrounded` | Draft text has no source |
| `metadata.required.missing` | A verified required field is empty (Apple description, keywords, copyright, review contact; Play title, short description, full description) |
| `metadata.play_title.emoji` | The Play title contains an emoji or emoticon. Play's metadata policy forbids those in the title |
| `apple.demo_account.missing` | User set `requiresLogin` and the demo account is incomplete |
| `privacy.map.incomplete` | Privacy section is being sealed and the data-type map does not cover both official lists |
| `privacy.unmapped` | A practice uses an internal type with no reviewed store row |
| `design.splash.missing` | The framework manifest points at a splash or launch screen that does not resolve on disk. This is the splash gap. Pixel sizes for splash are not a store requirement and are not checked |

### Warnings

| Id | Condition |
| --- | --- |
| `design.tokens.inferred` | Colors or the font fell through to inference |
| `apple.ipad.support_unknown` | iPad support could not be read |
| `apple.icon.unverified_spec` | Marketing icon present or missing. Spec is unverified, so this cannot block |
| `metadata.policy_wording` | Denylist hit in a non-blocking field |
| `metadata.play_short.format` | The short description has a line break, emoji, or the repeated punctuation Play lists under highly recommended guidance. That page says failing the guidance does not remove the listing |
| `privacy.permission.undeclared` | A declared permission has no data practice |
| `asset.capture.upscale` | A capture would be scaled up more than 1.5× |
| `locale.draft_translation` | A locale was machine-drafted and is not confirmed for that locale |

`apple.screenshot_class.conflict` is a warning until the App Store Connect draft check clears the snapshot conflict. Then it becomes a blocker by a spec change, not by a silent edit.

Splash is a blocker only when the project names a file that is missing. The stores do not document a splash pixel size as a submission field, so the linter does not invent one.

## Versioned packets

A packet is the unit of submission. It is immutable once sealed. Edits create a child with `parentId` set.

The manifest is canonical JSON: UTF-8, object keys sorted, no insignificant whitespace. `packetId` is the SHA-256 of that manifest with the `id` field removed. The same tree hashes the same on two machines.

```ts
type Packet = {
  id: string;
  schemaVersion: "agentship.packet.v1";
  parentId?: string;
  revision: number;
  createdAt: string; // ISO-8601
  snapshotVersion: string;
  toolVersion: string;
  renderer: { sharp: string; satori: string; resvg: string };
  project: Project; // paths replaced by hashes; no absolute machine paths
  stores: Array<"apple" | "google">;
  locales: string[];
  tokensHash: string;
  metadata: Record<string, Record<string, string>>; // store -> locale -> fields
  assets: Asset[];
  privacy: {
    practices: DataPractice[];
    appleSheet: unknown; // checklist or API body
    playCsv: string;
    confirmed: boolean;
    appleAttestation?: { entered: boolean; at: string };
  };
  preflight: Finding[];
  acknowledgedWarningIds: string[];
  requiresLogin: boolean;
  // demo password stored encrypted, outside the hashed manifest
};
```

Absolute paths and secrets are not part of the hash. The manifest records content hashes of captures, fonts, the logo, and the background override. A packet exported to another machine rebuilds from those bytes, not from the original directory.

Submit stores attempts beside the packet:

```ts
type SubmitAttempt = {
  store: "apple" | "google";
  idempotencyKey: string; // live: `${packetId}:${store}`. Dry-run: `${packetId}:${store}:dry`
  dryRun: boolean;
  remoteIds: Record<string, string>;
  requestHash: string;
  responseHash: string;
  status: InternalStatus;
  at: string;
};
```

Local retention is the SQLite history in the technical spec. The packet files live under `~/.agentship/packets/<id>/`. The app repository is left untouched.

## Locales

A locale is a BCP-47 tag. v1 ships the project's primary locale and any locale the project already contains (Flutter `arb` files, `InfoPlist.strings`, Expo locale JSON, Android `values-*`).

The tool may draft a further locale only when the user names it. That draft is marked `locale.draft_translation` and cannot be sealed for submit until the user confirms that locale. Machine translation is a draft, not a submission.

Screenshot captions and metadata are both keyed by locale. An asset rendered for `en-US` is never reused for `ja` with the English caption burned in. If the user wants the same pixels, they confirm an explicit share, and the packet records `captionSharedFrom`. `render_screenshots` accepts `locales` to expand captures across every covered language: per-locale captures win, the primary capture is reused only with an explicit translated caption for that locale, and uncovered locales are skipped with `asset.locale.skipped` instead of being silently mislabelled. `render_feature_graphic` likewise renders one asset per locale when given translated captions. Preflight warns with `asset.locale.missing` when a targeted store lacks screenshots for a packet locale.

Apple and Google locale enums are not the same set. A tag the target store does not list is `metadata.locale.unsupported` (blocker) for that store. The enum is loaded from the current API schema at implementation. It is not hardcoded in this document.

## Submit

Submit accepts a sealed packet id, a store list, `dryRun`, and `confirmSubmit`.

- `dryRun: true` builds the API requests, reconciles them with the remote app, and writes no change. It is the default.
- A live submit requires `dryRun: false` and `confirmSubmit: true`.
- Live submit runs preflight again.
- The live idempotency key is `{packetId}:{store}`. A dry-run is stored under `{packetId}:{store}:dry` and does not consume the live key. If the live attempt already has remote ids, submit returns them.
- If a previous attempt is ambiguous (request sent, response lost), the adapter reads the remote version or edit and adopts it when the remote body matches `requestHash`. When it does not match, submit stops with `submit.drift`.

Apple preconditions the tool does not remove:

- The app record already exists. If it does not, submit returns `needs_human` and the checklist for creating it in App Store Connect. It does not try `POST /v1/apps` until that method is verified.
- A processed build is already uploaded. The tool attaches the build id the user passed, or the newest build whose marketing version equals `Project.identity.version` and whose processing state is valid. If none exists, it stops with `submit.build_missing`. It does not compile one.
- Agreements, export-compliance questions, and the first in-app purchase bundled with a version are checklist items when the API reports them as incomplete. Their exact endpoints are confirmed during the submit milestone. They are not guessed here.

Google preconditions:

- The app exists and at least one APK or app bundle has been uploaded in the console. If the edits API refuses for that reason, the result is `needs_human`, with Google's stated constraint in the message.
- An open edit is created from the packet, validated, and committed. If Play reports that a console change discarded the edit, the adapter opens a fresh edit. If the fresh base differs from the dry-run base hash, it stops with `submit.drift` instead of overwriting the console.
- Data safety CSV is posted only when privacy is confirmed and the map is complete.

Submit never logs credentials, demo passwords, or the `.p8` body.

## Monitor

Monitor polls one packet's stores and appends a status event when the remote payload hash changes. Unchanged polls do not append events.

Internal states:

`sealed`, `needs_human`, `submitting`, `submitted`, `in_review`, `rejected`, `metadata_rejected`, `approved`, `released`, `failed_retryable`, `unknown`.

Mapping:

| Internal | Apple `AppStoreVersionState` | Google |
| --- | --- | --- |
| `submitted` | `WAITING_FOR_REVIEW`, `READY_FOR_REVIEW` | Committed edit or release whose raw status is non-terminal and not a known rejection |
| `in_review` | `IN_REVIEW` | Raw status once the tracks schema identifies the in-review value. Until then the raw string is kept and the internal state is `unknown` if the string is not in the snapshot |
| `rejected` | `REJECTED`, `INVALID_BINARY` | A rejection the tracks schema identifies |
| `metadata_rejected` | `METADATA_REJECTED` | Policy rejection that names listing content, when the API returns that distinction |
| `approved` | `PENDING_DEVELOPER_RELEASE`, `PENDING_APPLE_RELEASE`, `PROCESSING_FOR_APP_STORE` | Release approved and not yet fully rolled out, when the API exposes it |
| `released` | `READY_FOR_SALE` | Production release live, when the API exposes it |
| `needs_human` | Any incomplete console-only checklist | Same |

`unknown` is terminal for the purpose of Launch Kit and for rescue: neither runs. The next poll may move it. `DEVELOPER_REJECTED` maps to `needs_human` with the fix "you pulled this version; resubmit when you want it reviewed".

Completion means `released`. Approval means `approved` or `released`. The tool reports those as different facts. A manual-release app sitting on `PENDING_DEVELOPER_RELEASE` is approved and not yet on the store.

Polling intervals, caps, and the reason there is no background daemon in v1 are in the [technical recommendations](TECHNICAL_RECOMMENDATIONS.md#polling).

## Error translator

The translator turns a store error or a rejection letter into a change list. It does not predict that the next review will pass.

```ts
type ErrorClass =
  | "auth"
  | "precondition"
  | "validation"
  | "asset_spec"
  | "policy"
  | "review_rejection"
  | "rate_limit"
  | "transient"
  | "unknown";

type Translation = {
  store: "apple" | "google" | "project";
  class: ErrorClass;
  summary: string;
  rawHash: string;
  actions: Array<{
    target: "metadata" | "asset" | "privacy" | "build" | "human";
    field?: string;
    instruction: string;
    resubmit: boolean;
  }>;
};
```

Rules:

- A known API validation message that names a field becomes `validation` with `target: "metadata"` or `"asset"` and `resubmit: true`.
- `INVALID_BINARY` and any rejection that describes a crash, a missing purpose string inside the binary, or a signing problem becomes `target: "build"`, `resubmit: false`.
- Auth failures (`401`, `403` on the API itself, bad JWT, Play permission denied) are `auth`. The fix is the credential, not the packet.
- `429` and `5xx` are `rate_limit` or `transient`. They are retried by monitor or by a later submit of the same packet. They do not create a child packet.
- Anything else is `unknown` with one `human` action. The translator does not improvise a cause.

The rule table is data, reviewed when a new rejection is seen twice. The first sighting of a message stays `unknown`.

## Rejection-rescue loop

Rescue is how a rejection becomes a new packet.

1. Monitor reaches `rejected` or `metadata_rejected`, or the user passes a rejection letter to `explain_store_error`.
2. If any action has `target: "build"` or `"human"`, or `resubmit: false`, rescue stops after printing the change list. It does not edit the app.
3. Otherwise rescue applies the metadata, asset, and privacy actions to a child packet, re-runs preflight, and returns the child id. It does not submit.
4. The user confirms copy and privacy again. Submit of the child uses the child's own idempotency key.
5. After three child revisions for the same store version, rescue stops with `rescue.limit`. A person decides whether a fourth attempt is worth it.

Rescue of an `unknown` translation is refused. The user can still seal a new packet by hand.

## Launch Kit

Launch Kit runs when the packet's internal state is `approved` or `released`. Any earlier state returns `launch_kit.not_approved` and writes nothing.

v1 export, under `~/.agentship/packets/<id>/launch-kit/`:

| File | Content |
| --- | --- |
| `status.md` | App name, version, stores, state, timestamps, packet id. Approved-but-not-released is labeled that way. |
| `before-after/` | The captures next to the rendered store images, same order as the packet. |
| `preview.gif` | The rendered frames in order, at most 1200 px on the long side. Omitted, with a note in `status.md`, when fewer than two frames exist. |
| `post.md` | A short post the user can paste on X: what shipped, the version, no ranking claims, no invented metrics. The tool does not post it. |

The GIF is a slideshow of the store frames, not a recording of the app. File-size targets for any social network are unverified. The exporter keeps the GIF under 15 MB as a practical choice and says so in `status.md`.

A hosted share page is a later Next.js app that reads an exported Launch Kit. It is not a v1 dependency, and submit does not call it. Spec for that later app: one read-only page, one packet, no account, no analytics.

## v1 scope

In v1:

- React Native (Expo static config and bare) and Flutter.
- App Store for iPhone, plus iPad when the project supports it.
- Google Play phone listing, feature graphic, and 512 icon.
- Local MCP server, SQLite, local files, encrypted API credentials.
- The pipeline, the gates, the packet, monitor, translator, rescue, and the local Launch Kit.

Later, each as its own milestone when v1 submits a real app:

- Hosted watcher, Postgres, Drizzle, BullMQ, Redis.
- The share page.
- Mac, Apple TV, Vision, Watch, Wear, TV, Automotive, XR.
- iPhone Duo screenshot classes, once the April 2027 rule is in force.
- Kids category and Play Families.
- Age-rating and content-rating writes, after the API shapes are verified.
- Playwright fallback for a specific console-only operation the API still cannot do.
- OS keychain storage for the data key.
- A background poller that runs without an open MCP session.

## Anti-jobs

The product does not:

- Write, refactor, or redesign the application. Rescue that needs a code change emits a list and stops.
- Compile, code-sign, or invoke EAS, Xcode, Gradle, or `flutter build`.
- Manage ads, bids, ASO experiments, custom product pages, or promo codes.
- Promise review approval, review duration, or featuring.
- Post to X or anywhere else. `post.md` is text in a folder.
- Create Apple or Google accounts, accept legal agreements, or store account passwords.
- File privacy answers, descriptions, or keywords the user has not confirmed.
- Execute the application's code in order to read a theme.
- Force a preflight blocker.

## Acceptance

v1 is done when an engineer can point the server at a fixture React Native app and a fixture Flutter app and, with store credentials in a sandbox or a recorded fixture, show:

1. Both apps become the same `Project` shape.
2. Preflight fails a missing privacy policy URL and an empty iOS purpose string, and passes once those are filled.
3. Rendered iPhone, Play phone, and feature-graphic files match the snapshot sizes and are byte-stable across two runs.
4. A sealed packet resubmitted with the same id does not create a second store version.
5. A metadata rejection produces a child packet; a binary rejection does not.
6. Launch Kit export fails in `in_review` and succeeds in `approved`.

Those checks are the milestones in the [technical recommendations](TECHNICAL_RECOMMENDATIONS.md#build-order).
