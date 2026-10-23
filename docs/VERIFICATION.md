# Verification evidence: progressive plan for a solo maintainer

This plan replaces the earlier "prove quality before anyone can use it" gates with a sequence a solo maintainer can actually run. The claim still has to be measured before it is stated as measured quality; it just does not have to be measured before a `0.x` release exists.

## The claim

> AgentShipMCP tells a solo React Native or Flutter developer what will block or reject an App Store or Google Play submission before it is submitted, and gives an exact click-path for the steps only a human can finish.

Two parts are always measured together: **recall** of documented rejection causes, and **false blockers** on apps that are known to pass. A claim without both numbers is not evidence.

## Tier 0 — publish gate for `0.x`

A `0.x` npm publish is a beta, not a quality claim. It may ship when all of these are true:

- [ ] The trust invariants have tests: packet integrity (immutable id, record/disk/asset hash agreement), status provenance, store-confirmed Launch Kit gate, persisted privacy security answers, Play icon format.
- [ ] `npm test`, `npm run e2e`, and `npm run corpus -- --fixtures-only` are green in CI.
- [ ] `verify` works against recorded store state and is tested; the live Apple read is labelled **unverified** until Tier 2 runs it.
- [ ] README and `docs/V1_STATUS.md` say exactly what is shipped, what is dry-run, and what is unmeasured.
- [ ] The publish note lists the caveats from "Not measured yet" below.

See `docs/PUBLISHING.md` for the command checklist.

## Tier 1 — public-app corpus and documented-cause catalog

This is the first real evidence layer and does not need app owners or credentials.

**Accepted apps (false-blocker rate).** 6–10 public React Native or Flutter repositories whose apps are verifiably live on a store. The public listing is the provenance; record the repo license. Target: **zero blockers** on every accepted app (warnings are allowed).

```bash
npm run corpus:add -- --app /path/to/app --outcome accepted --listing https://apps.apple.com/app/id000 --license MIT
npm run corpus
```

**Documented causes (recall).** Public rejection causes, each with a source URL and a fixture that reproduces it, in `fixtures/corpus/causes.json` (`docs/CORPUS.md` explains the format). Target: catch **at least 80%** of catalogued causes.

When both exist, generate the tier table from `corpus-report.json` and state: "Catch X of Y documented causes; zero blockers on Z live apps." Until then, say "fixture corpus only".

## Tier 2 — live read confirmation (any credentialed developer)

One person with an App Store Connect key and/or Play service account runs a read-only check, not necessarily the maintainer:

```bash
export AGENTSHIP_ALLOW_LIVE_READ=1
export AGENTSHIP_APPLE_KEY_ID=... AGENTSHIP_APPLE_ISSUER_ID=... AGENTSHIP_APPLE_KEY_PATH=/path/AuthKey.p8
npm run verify:live -- --bundle-id com.example.app
```

Bar: the reported state matches the console; no store write occurs; unreadable state is a warning and never reported as success. When this passes, drop the "live read unverified" caveat from the docs. Play remains console/recorded-only because reading track state opens an edit (a write).

## Tier 3 — dogfood and beta cohort (1.0)

- **Dogfood (n=1):** run the full flow on the maintainer's own app and publish a short case study: findings acted on, time versus the previous method, any trust breach. The repo ships a first-pass command for this (`npm run dogfood -- --app ...`).
- **Beta cohort (n=3+):** three solo developers run it on a real release and file a beta run report (`.github/ISSUE_TEMPLATE/beta-run-report.md`).

Bar for 1.0: at least 3 completed releases, at least 2 would-use-again, **zero trust breaches**; any breach gets a regression test first.

## Not measured yet (ship these caveats with `0.x`)

- Live store reads are unverified until Tier 2; recorded-read verification is tested.
- Play pre-submission state is console/recorded-only.
- The fixture corpus is a regression contract, not measured real-app quality.
- No external trial has happened; the 1.0 bar is not met.
- Review outcomes are never predicted.

## Kill / stop criteria

Stop expanding the claim and fix or narrow it if any of these is true:

- Tier 1 misses the recall bar or shows false blockers on accepted apps.
- Tier 2 reveals that the live read reports a state that does not match the console.
- A trust breach is reported and not fixed within one week.

The fallback remains: keep the live submission product and publish the snapshot, privacy crosswalk, rule pack, and verification checks upstream as a library or skill.
