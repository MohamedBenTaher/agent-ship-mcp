# Store differences

How the App Store and Google Play differ, and what AgentShipMCP does with each difference. The engine's job is to project one packet onto both stores. Where a fact does not survive the projection, the tool says so and stops. It does not pick a quiet default.

Normative numbers: [requirements/snapshot.yaml](requirements/snapshot.yaml) (`2026-10-18.1`), fetched 2026-10-18. Product behavior: [SPEC.md](SPEC.md). This file is the map; the snapshot is the table the code loads.

Status words mean the same thing as in the snapshot. `UNVERIFIED` items are not submission gates.

## At a glance

| Topic | App Store | Google Play | Engine behavior |
| --- | --- | --- | --- |
| Account credential | API key, JWT, ES256. Team key uses issuer id. Individual key uses `sub: user`. | Service account invited in Play Console. Scope `androidpublisher`. | User supplies either. Encrypted locally. Passwords are never accepted. |
| App must already exist | Creating the record is documented as a website step. `POST /v1/apps` is `UNVERIFIED`. | Edits API requires an existing app with at least one APK uploaded in the console. | Missing record or first binary → `needs_human` checklist. |
| Binary | Attached after Apple finishes processing the upload. | A bundle already in the console is assigned to a track inside an edit. | The tool does not build it. Missing build → `submit.build_missing`. |
| Privacy story | Privacy details ("nutrition label") plus a required privacy policy URL. | Data safety form plus a required privacy policy URL, including apps that collect nothing. | One `DataPractice` list, two projections. |
| Privacy write | No write endpoint on the pages fetched. `UNVERIFIED`. | `POST .../applications/{package}/dataSafety` with a CSV. Verified. | Apple: checklist and attestation. Play: CSV after confirm. |
| Cover image | No feature graphic. The first screenshot is the lead image. | Feature graphic 1024×500, required to publish. | Same tokens. Two outputs. No invented Apple cover slot. |
| Screenshot minimum | 1 per required device size, up to 10. No alpha. | 2 to publish, up to 8 per device type. No alpha. 24-bit PNG or JPEG. | Slots in the spec. |
| Review unit | A version submission with review contact, and a demo account if login is required. | A committed edit plus policy declarations reviewed with the app. | Review contact is metadata. Policy questionnaires without a verified API are checklists. |
| Status | `AppStoreVersionState` enum. Verified. | Track release status. The in-review field path is `UNVERIFIED`. | Unknown Google strings stay `unknown`. |
| Rejection detail | Resolution center message. Whether the public API returns the body is `UNVERIFIED`; the user can paste it. | Policy email or console. API coverage of the letter is `UNVERIFIED`. | Translator runs on API text when present, otherwise on pasted text. |

## Privacy

The two forms answer different questions. Treating them as a rename of each other is how apps ship contradictory labels. The definitions below are summarized from the pages cited. The wording that a finding quotes must be copied from those pages at implementation time, not from this summary.

### What "collect" means

Apple, [App privacy details](https://developer.apple.com/app-store/app-privacy-details/): transmitting data off the device in a way that lets you or a third-party partner access it for longer than it takes to service the request in real time. Data processed only on device is not collected. Data sent and discarded as part of servicing the request is not collected.

Google, [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469): transmitting data off the device. This includes libraries and SDKs, and a WebView the app controls. Ephemeral processing (in memory, only long enough to service the request) is still answered in the form, and Google says it is not shown in the public Data safety section when it meets that standard. On-device-only processing is out of scope. End-to-end-encrypted payloads the developer cannot read are out of scope.

Engine: a practice marked `ephemeral: true` is omitted from the Apple sheet and included in the Play CSV as ephemeral. A practice marked on-device-only is omitted from both collected sets and kept on the packet so the permission finding can still fire.

### Axes

| Axis | Apple | Google | Projection |
| --- | --- | --- | --- |
| Collected | Yes, per data type | Yes, per data type | Direct. |
| Shared with a third party | Folded into "third-party partners" inside collect. No separate share flag. | Separate flag, with exemptions for service providers, legal process, a user-initiated action, and fully anonymous data. | `shared: true` is a Play answer. On Apple it forces a review of whether a third-party partner must be declared. It does not by itself tick tracking. |
| Linked to the user | Explicit flag. | No equivalent flag. Pseudonymous data that can be re-associated still must be disclosed. | Apple flag comes from `linkedToUser`. Play ignores the flag and the checklist says that. |
| Tracking | Explicit definition: linking with third-party data for targeted ads or ad measurement, or sharing with a data broker. | No tracking toggle. Advertising purpose plus sharing carry the fact. | `usedForTracking` sets the Apple flag. On Play it requires an advertising purpose or a share, and `privacy.purpose.unmapped` fires if neither is set. |
| Purposes | Six: third-party advertising, developer's advertising or marketing, analytics, product personalization, app functionality, other. | Seven: app functionality, analytics, developer communications, advertising or marketing, fraud prevention / security / compliance, personalization, account management. | No silent collapse. Unmatched purposes need a user-confirmed destination. The lists are in the snapshot. |
| Optional vs required | Optional disclosure has a four-part test. It is not a per-type "optional" toggle. | Per data type, optional or required. Optional is allowed only if every user can decline and still use the app. | `optional` is a Play field. On Apple the tool shows the four-part test and does not auto-omit the type. |
| Encryption in transit | Not a nutrition-label question. | Security-practices question. | Play only. |
| Deletion mechanism | Not a nutrition-label question. A privacy-choices URL is optional. | Security-practices question. | Play question. Apple privacy-choices URL is an optional metadata field when the user supplies one. |
| Who must fill it | Required to submit new apps and updates. Privacy policy URL required for all apps. | Every app on closed, open, or production tracks, even when no data is collected. Internal-only testing is exempt. | Both URLs are blockers when that store is targeted. An internal-only Play track is out of v1, so the exemption is not applied. |

### Data types

Apple publishes a closed list (contact info, health, financial, location, sensitive info, contacts, user content, browsing history, search history, identifiers, purchases, usage, diagnostics, surroundings, body, other). Google publishes its own list and a CSV of question ids (`PSL_...` in the sample). The two lists do not line up name for name. Precise location is a good example: Apple defines it as latitude/longitude with three or more decimal places; Google defines it as an area smaller than 3 square kilometers, and both say an inferred location (IP address) still counts.

The snapshot `data_type_map` is that crosswalk. A row is `verified` only when both labels were on the pages fetched for this snapshot and the definitions describe the same fact. `unverified` rows are reviewed gaps: precise and coarse location use different definitions, and some types exist on only one store. Those rows warn (`privacy.map.unverified`) and do not block sealing. A practice whose id has no row is `privacy.unmapped` and blocks. An official label with no row is `privacy.map.incomplete` and blocks. Both messages name the missing type. Play question ids are copied only from the Data safety help sample. Other question ids are not invented.

### Responsibility

Both companies say the developer is responsible for the answers, including third-party SDKs. The tool's confirm step exists because of that. A packet with `confirmPrivacy: false` cannot seal. An Apple attestation (`privacyAnswersEntered`) is labeled as an attestation, because v1 cannot read the label back.

## Assets

| Asset | App Store | Google Play |
| --- | --- | --- |
| Phone screenshots | At least 1, up to 10, per device size. JPEG or PNG. No alpha. Required class: Dynamic Island medium, accepted portrait sizes `1179×2556` and `1206×2622`. | At least 2, up to 8, per device type, to publish. Each side 320–3840 px. Long side at most twice the short side. JPEG or 24-bit PNG, no alpha. |
| Recommendation bar | Apple scales smaller classes from the required set when the UI is consistent. The page also contains the conflicting Face ID (large) rule. See below. | 4 screenshots at ≥1080 px, 9:16 or 16:9, are required for some recommendation placements. Google says failing the "highly recommended" guidance does not remove the listing. |
| Tablet | 13-inch set required if the app supports iPad. Accepted portrait: `2064×2752`, `2048×2732`. | Tablet, Chromebook, TV, Wear, Automotive, and XR have separate rules. Out of v1. A phone listing does not grow those slots. |
| Cover | None. | Feature graphic `1024×500`, required, JPEG or 24-bit PNG, no alpha. |
| Icon | Marketing icon spec not re-fetched. `UNVERIFIED`. Warning only. | `512×512`, 32-bit PNG with alpha, ≤1024 KB. Blocker. |
| Alpha | Forbidden on screenshots. | Forbidden on screenshots and the feature graphic. Required to be available on the store icon (32-bit). |
| Video | Up to 3 app previews per localization per device size. Optional. Out of v1. | YouTube preview URL. Optional. Out of v1. |
| Alt text | Not a screenshot field on the pages fetched. | Recommended, about 140 characters, on graphics. Warning if the user wants it filled and it is empty. Not a blocker. |

### The iPhone class conflict

Fetched from [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) on 2026-10-18.

Statement A, under "Required device sizes": at least one screenshot for iPhone with Dynamic Island (medium display), and for iPad 13-inch if the app supports iPadOS.

Statement B, on the Face ID (large) class: required if the app runs on iPhone and Dynamic Island (large) screenshots are not provided.

The same page says that when the UI is consistent you only need the highest required resolution and Apple scales it down. "Highest required" is hard to apply while A and B disagree about what is required.

v1 renders `1206×2622`, an accepted medium size (`implementation_choices` in the snapshot). The class conflict stays a warning until someone confirms it with a real draft. Details: [SPEC.md](SPEC.md#conflict-which-iphone-class-is-required).

Upcoming, same page: iPhone Duo screenshots are required starting April 2027 for apps using the iOS 27.1 SDK. Outer `1398×2034`, inner `2007×2853`. Not a v1 slot.

### Feature graphic safe area

Google describes cutoff zones and says to keep the focal point centered. The fetched page does not give pixel insets. The renderer keeps caption and logo inside the center 80% of the 1024×500 frame. That inset is a heuristic (`HEURISTIC`), not a documented store requirement. Do not present it as one.

## Metadata fields

| Field | App Store | Google Play | Notes |
| --- | --- | --- | --- |
| Name / title | 2–30 characters | 30 characters | Both stores. Block ranking and price claims here. |
| Subtitle | 30 characters | No equivalent. Short description is the near analog, and it is a different field. | Do not copy the subtitle into the short description unchanged without showing the user. They have different jobs. |
| Short description | None. | 80 characters, required. | |
| Promotional text | 170 characters. Editable without a new version. | None on the pages fetched. | Apple only. |
| Description | 4000 characters, plain text, required. | 4000 characters, required. | |
| Keywords | Required. Comma-separated. Each term longer than 2 characters. The Connect reference says 100 bytes; the product-page guide says 100 characters. | No keyword field. Stuffing the description is a metadata-policy violation. | v1 rejects UTF-8 byte length over 100, which covers both wordings for non-ASCII. |
| What's new | 4000 characters. Unavailable on the first version. Required later. | Release notes exist on the release object. Exact limit `UNVERIFIED`. | Do not send what's new on the first Apple version. |
| Privacy policy URL | Required. | Required, including when no data is collected. | Blocker per targeted store. |
| Support URL | Required. Must reach contact information. | Developer contact lives in the Play account settings. Exact listing field `UNVERIFIED`. | Apple blocker. Play: do not invent a support-URL listing field. |
| Marketing URL | Optional. | Optional website on the listing. Confirm the API field name at implementation. | |
| Copyright | Required. Year and rights holder. Apple adds the symbol. | Not the same field. | Apple blocker. |
| Category | Primary, optional secondary. | Play category and tags. The tag list changes. | User picks. The tool may suggest from the project's own description. It does not submit a category the user has not confirmed. |
| Age / content rating | Questionnaire. API shape `UNVERIFIED`. | Questionnaire. API shape `UNVERIFIED`. | Checklist until verified. |
| Review contact | Name, email, phone with a leading `+`. Required. | Not part of the listing. | Apple only. |
| Demo account | Required when the app needs a login. | Play review may ask for credentials in the console. API shape `UNVERIFIED`. | Apple: blocker when `requiresLogin`. Password encrypted in the packet. |
| Review notes | 4000 bytes. | Console notes. API shape `UNVERIFIED`. | |

Play's character-counter implementation (code points versus UTF-16) is `UNVERIFIED`. The linter rejects a string when either length exceeds the published maximum.

## Review steps

### App Store

From the [status reference](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-submission-statuses/) and the [version-information page](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information):

1. App record exists (website, until the API method is verified).
2. Build uploaded and processed outside this tool.
3. Metadata, screenshots, privacy policy URL, age rating, and privacy details are complete.
4. Review contact is complete, plus a demo account when login is required.
5. Build is attached. Export compliance is answered.
6. Submit. Status moves through Waiting for Review and In Review.
7. Outcomes include Rejected, Metadata Rejected, Invalid Binary, Pending Developer Release, and Ready for Distribution.

Release can be manual, automatic, or automatic no earlier than a date. v1 defaults to manual release and lets the user pass `automatic` on submit. Phased release is a later option. The API exposes it; it is not required to ship.

The verified state enum is in the snapshot. Map `READY_FOR_SALE` to `released` and `PENDING_DEVELOPER_RELEASE` to `approved`.

### Google Play

From the [edits guide](https://developers.google.com/android-publisher/edits) and the [data safety help](https://support.google.com/googleplay/android-developer/answer/10787469):

1. App created and at least one binary uploaded in the console.
2. Store listing: title, short description, full description, 512 icon, feature graphic, at least two screenshots.
3. Data safety form and privacy policy.
4. Other policy declarations (content rating, ads, target audience, and the rest of App content). The closed list was not fully captured on 2026-10-18. Load it from the current console checklist at implementation. Do not treat this paragraph as that list.
5. Commit an edit. Google says a console change made while an edit is open discards the edit.
6. Review, then the production track. The field that means "in review" or "rejected" is `UNVERIFIED`.

v1 commits listing, graphics, and a track assignment for an already-uploaded bundle. It posts Data safety when the map is complete and the user has confirmed. It turns every other policy declaration into a checklist item.

## Rejection causes the linter actually knows

Only causes tied to a page fetched for this snapshot. Everything else waits for the translator's `unknown` bucket.

| Cause | Store | Evidence | Linter |
| --- | --- | --- | --- |
| Missing privacy policy URL | Both | Apple privacy help; Play data safety ("ensure that you've added a privacy policy") | Blocker |
| Missing screenshots, wrong format, alpha | Both | Screenshot spec; preview-asset requirements | Blocker `asset.spec` |
| Missing feature graphic or 512 icon | Play | Preview-asset requirements | Blocker |
| Missing support URL, description, keywords, copyright, review contact | Apple | Version-information page | Blocker |
| Demo account missing when login is required | Apple | Version-information page | Blocker when the user says login is required |
| Keyword misuse (trademarks, competitor names, irrelevant terms) | Apple | Product-page guidance: "a common reason for App Store rejections" | Warning. The tool cannot judge trademarks. |
| Ranking or price claims in the title, icon, or developer name | Play | Metadata policy | Blocker on the title string. Icon pixels are not OCR'd in v1. |
| Emoji or emoticon in the title | Play | Metadata policy forbids them in the title, icon, and developer name | Blocker `metadata.play_title.emoji` on the title string |
| Emoji, line breaks, or repeated punctuation in the short description | Play | Preview-asset page, under highly recommended. Failure does not remove the listing | Warning `metadata.play_short.format` |
| Ranking or price claims in descriptions and graphics | Play | Metadata policy covers them; the preview-asset page also lists examples under highly recommended guidance | Warning |
| Empty iOS purpose string | Apple | Standard review failure. Exact Guideline 5.1.1 sentence is `UNVERIFIED`. | Blocker, message does not quote the guideline until re-read |
| Data safety disagrees with behavior | Play | Google says a discrepancy can lead to enforcement | The tool cannot see runtime behavior. It can see permissions with no practice (warning) and an incomplete map (blocker on seal). |
| Invalid binary | Apple | Status reference | Not a linter finding. Translator routes it to a new build. |

## What v1 refuses to flatten

These are the differences that make a single "submit" button lie. They stay visible in the packet.

- Apple tracking and linked-to-user have no Play toggle. Play sharing, ephemeral processing, encryption in transit, and deletion have no nutrition-label toggle.
- Purpose lists are different lengths. Unmapped purposes are the user's decision.
- Apple requires a review contact and, when relevant, a demo account. Play's equivalent is a console declaration whose API is not verified.
- Apple screenshots are per device class with a closed set of pixel sizes. Play screenshots are a range plus an aspect constraint.
- The Play icon wants alpha. Both stores' screenshots forbid it.
- Creating the Apple app record and uploading the first Play binary are human steps on the evidence we have.
- Apple status is a documented enum. Play review status, on the pages fetched, is not. The monitor would rather return `unknown` than report a false `released`.
