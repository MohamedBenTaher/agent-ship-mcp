# AgentShipMCP

AgentShipMCP prepares one React Native or Flutter app for App Store and Google Play submission, then submits it after a human approves the exact packet. This glossary fixes the vocabulary shared by the contract, the server, and the store projections. It is not a specification.

## Language

### Project and design

**Project**:
The normalized, framework-neutral description of one app produced by detect and consumed by everything downstream.
_Avoid_: App, config, repo

**Adapter**:
The framework-specific reader that turns a React Native or Flutter directory into a `Project`.
_Avoid_: Parser, loader

**Capture**:
A plain UI screenshot supplied as input to rendering; it is not a store asset until a slot renders it.
_Avoid_: Screenshot (for the input), raw image

**Slot**:
A named store image position (Apple iPhone, Apple iPad, Play phone, Play feature graphic, Play icon) with one required size and format.
_Avoid_: Asset, image, cover

**Render**:
The deterministic composition of one slot from a capture, design tokens, and a caption.
_Avoid_: Generate, export, mockup

### Checks and gates

**Finding**:
One preflight or verification result: a stable id, a severity, a store, a stage, a message, and a fix.
_Avoid_: Issue, lint error, diagnostic

**Blocker**:
A finding that forbids sealing or submitting for a targeted store and cannot be acknowledged away.
_Avoid_: Error, failure, hard warning

**Warning**:
A finding that is shown and may be acknowledged but does not forbid sealing or submitting.
_Avoid_: Notice, soft blocker

**Snapshot**:
The versioned, dated table of store sizes, limits, enums, and API gaps that gates and renderers load.
_Avoid_: Config, constants, spec (the spec is prose; the snapshot is normative data)

**Verified**:
A snapshot status meaning the row was read on the cited official pages for this snapshot, so it may gate.
_Avoid_: Checked, confirmed, true

**Unverified**:
A snapshot status meaning the row is recorded but not safe to enforce; it may warn and may not block.
_Avoid_: Pending, TODO, guess

### Packets

**Packet**:
The immutable, content-addressed unit of submission: one project snapshot, metadata, assets, privacy projection, and preflight findings.
_Avoid_: Payload, bundle, submission, release

**Seal**:
The act of hashing a canonical manifest into a packet id and writing the packet files.
_Avoid_: Finalize, save, publish

**Submittable**:
A packet property meaning it has zero blockers for every targeted store; it says nothing about whether a store was contacted.
_Avoid_: Ready, valid, approved

**Immutability**:
The rule that a sealed packet id maps to exactly one canonical manifest, and that stored record, disk manifest, and asset bytes agree.
_Avoid_: Locking, freeze

**Child packet**:
A new packet sealed with `parentId` set to the packet it replaces; the parent is never edited.
_Avoid_: Revision, copy, edit

### Review and submission

**Review page**:
The local HTML page that shows every listing, asset, finding, and privacy answer for one packet so a person can approve it.
_Avoid_: Dashboard, preview site

**Review decision**:
A recorded `approved` or `rejected` for one packet content hash, bound to the hash the reviewer saw.
_Avoid_: Sign-off, approval click

**Approval gate**:
The rule that a live submit runs only for a sealed packet whose current content hash has an `approved` review decision.
_Avoid_: Force flag, override

**Live submit**:
A submit that performs a store write and receives remote ids.
_Avoid_: Real submit, push

**Dry run**:
A submit rehearsal that builds and reconciles the request plan without sending a write to a store.
_Avoid_: Test submit, simulation

**Track release**:
A committed Play edit for one version on one track, whose status is read back after commit.
_Avoid_: Rollout (as a synonym for the record)

### Verification and evidence

**Verification**:
The read-only comparison of packed intent against store state and the current snapshot, producing findings before anything is sent or approved.
_Avoid_: Validation (field-format checking), preflight (packet-only), audit

**Store reader**:
The single read-only interface that returns a store state and a payload hash, from either a live store API or a recorded payload.
_Avoid_: Client, poller, fetcher

**Recorded**:
A store state observed earlier and replayed from a stored payload; it carries recorded provenance and is history, not a fresh observation.
_Avoid_: Mock, simulated

**Rehearsal**:
A status sequence replayed to exercise the pipeline, carrying rehearsal provenance and never counting as a store-approved state.
_Avoid_: Mock status (for anything that can approve), test run

**Status provenance**:
The recorded origin of a status event: `live`, `recorded`, `rehearsal`, or `local`.
_Avoid_: Source (unqualified), origin

**Acceptance readiness**:
The property a packet has when verification finds no unexplained blocker and every store-only step has an exact click-path.
_Avoid_: Compliance, approval, green build

**Corpus**:
A dated set of apps with documented store outcomes and expected blocker ids, scored for recall and false blockers.
_Avoid_: Test set, benchmark (unqualified)

**Trust**:
The product rule that no output describes a store action or store state that was not actually read from or written to a store.
_Avoid_: Accuracy, reliability
