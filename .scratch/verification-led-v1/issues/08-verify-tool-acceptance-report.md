# 08: `verify` tool: acceptance-readiness report

**What to build:** A developer or agent can call `verify` on a sealed packet and receive one acceptance-readiness report: local blockers, snapshot warnings, drift between packed intent and store state, exact click-paths for the steps the APIs refuse to automate, evidence hashes, and which reader produced the store side. `verify` is read-only: it never writes to a store and never mutates the packet. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam), 02 (status provenance), 03 (hash-verified packet reads), 07 (read-only store readers).

**Status:** delivered in PR #14.


**Verified:** `npm run build`, `npm run lint`, `npm test` (48 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: recorded Apple state with hashes and click paths, no drift, version-drift blocker, unknown Apple state, recorded Play state unknown, unreadable live path with no invented state, and packet unchanged before/after.

- [x] A new `verify` tool is registered, taking a packet id and an optional store list that defaults to the packet's stores.
- [x] The report contains findings with id, severity, store, source (packet, snapshot, live), field, message, and fix; plus click steps, payload hashes, snapshot version, and reader provenance.
- [x] Local blockers and warnings are reproduced from the packet's gates; the report does not invent findings for store state that was not read.
- [x] A version or listing mismatch between packed intent and store state produces a drift blocker; agreement produces no drift finding.
- [x] An unreadable or unmapped remote value produces an `unknown` finding and never a success, approval, or release claim.
- [x] No store write occurs and the packet hash is unchanged before and after the call.
- [x] Acceptance tests cover recorded Apple state, recorded Play state, drift, unknown, and no-credential paths over the stdio boundary.
