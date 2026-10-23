# 09: `submit` as fastlane plan generator

**What to build:** A developer gets a fastlane submission plan instead of a pretend submission. `submit` returns, per store, the action to run, the inputs to feed it, the environment variable names it expects, the idempotency key, and a click-path checklist for the human-only steps. It refuses when blockers exist, when credentials are missing, or when the required build id is missing. It performs no store write and never prints credential contents. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam), 03 (hash-verified packet reads).

**Status:** obsolete. Main ships approval-gated live submission; the plan-only direction was deliberately not ported (see ADR 0001).


- [ ] The plan contains the fastlane action per store, the files and values it consumes, environment variable names only, the idempotency key, the human checklist, and `executed: []`.
- [ ] A packet with any blocker is refused with the blockers listed; no plan is presented as runnable.
- [ ] Missing store credentials produce `needs_human` naming the environment variables; no values are printed.
- [ ] A missing build id required by the plan produces a typed `submit.build_missing` refusal.
- [ ] No network request is made by the call and no credential content appears in results or logs.
- [ ] The tool description and README state plan-only behavior; no shipped doc claims the server submits.
- [ ] Acceptance tests cover success, blockers, missing credentials, missing build id, and the no-write guarantee over the stdio boundary.
