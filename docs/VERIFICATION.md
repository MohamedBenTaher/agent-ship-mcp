# Verification claim: evidence plan and gates

This file makes the pre-submission verification claim measurable. It follows [ADR 0001](adr/0001-pre-submit-verification-layer.md): verification informs the approval gate; it does not replace it.

## The claim

> AgentShipMCP tells a solo React Native or Flutter developer what will block or reject an App Store or Google Play submission before it is submitted, and gives an exact click-path for the steps only a human can finish.

## Gate 1 — Corpus replay (go/no-go for the evidence claim)

Corpus: 8–10 real React Native and Flutter app repositories with known store outcomes.

- At least 3 rejected versions with the rejection cause documented.
- At least 3 accepted versions with no known cause.
- Fixtures may be included as a regression contract but do not count toward the bar.

Protocol per repository:

1. Run detect → extract_design → preflight → render → build_metadata → map_store_differences → seal_packet. No submit.
2. Record every blocker and warning, and any manual overrides.
3. Score recall against the documented cause and false blockers on accepted apps (warnings do not count).
4. Record the free `app-store-preflight-skills` rule pack, or fastlane `precheck`, as the baseline column where it can be run.

`fixtures/corpus/corpus.json` holds one entry per app with outcome, documented causes, expected blocker ids, source/provenance, and an optional baseline column. `npm run corpus -- --fixtures-only` runs the fixture corpus in CI; `npm run corpus` also runs `kind: app` entries from a local path. A regression in the expected blocker set, a false blocker on an accepted app, a crash, or recall below the bar exits non-zero.

Bar: catch at least 80% of documented rejection causes; no false blocker on an accepted app; match or beat the recorded baseline; crash on no app.

Failure: stop claiming measured verification quality and fix the corpus or the rules before shipping the claim.

## Gate 2 — Read-only store verification

Run `verify` against recorded state for one real app per store, then against live read-only state for the same apps with the developer's own credentials (`AGENTSHIP_ALLOW_LIVE_READ=1`).

Bar: the reported state matches the consoles; version or identity drift becomes a blocker; unreadable state stays a warning and is never reported as success; no store write occurs and the packet hash is unchanged.

## Gate 3 — External trial

Three to five solo developers run verification before a real submission. Record time spent on store preparation versus their previous method, findings they acted on, whether they would use it again, and any trust breach (the tool printed something that was not true).

Bar: at least 3 complete a release, at least 2 would use it again, zero trust breaches.

## Publish gate

Before the npm package is published:

1. The trust defects in [V1_STATUS.md](V1_STATUS.md) are fixed and tested.
2. README and the contract do not claim behavior the server does not have.
3. Gate 1 results are in the repository as a table, not asserted in prose.

1.0 additionally requires Gate 3.

## Kill criteria

The 8-week timebox starts when Gate 1 begins.

Stop or pivot the verification claim if any of these is true:

- Gate 1 misses its bar.
- Gate 2 has no working live read-only demo by week 6.
- Fewer than 3 external users have completed a release by week 8.
- A trust breach is reported and not fixed within one week.

Fallback: keep the live submission product and publish the snapshot, privacy crosswalk, and rule pack as an upstream library or skill instead of a standalone verification layer.
