# 02: Rehearsal status cannot become approval

**What to build:** A developer running a rehearsal status sequence can no longer turn it into a launch artifact or an approval claim. Status events carry provenance (`live`, `recorded`, `rehearsal`); a mock sequence produces rehearsal events; the Launch Kit refuses rehearsal-only or approval-free packets with a typed refusal and writes nothing; a packet qualifies only when a store-confirmed `approved` or `released` event exists. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary).

**Status:** delivered in PR #14.


**Verified:** `npm run build`, `npm run lint`, `npm test` (33 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: no-status refusal, rehearsal refusal, recorded-approval export, single-store released label.

- [x] The status event model records provenance, and every monitor result reports it per store.
- [x] A rehearsal sequence appends events marked rehearsal and cannot change a packet's effective approval state.
- [x] The Launch Kit refuses a sealed packet with no store-confirmed approval and a packet whose only statuses are rehearsal; the refusal is typed and no files are written.
- [x] The Launch Kit succeeds for a packet with a recorded or live `approved` event, and the status artifact labels it approved-but-not-released; `released` is labeled released.
- [x] The monitor tool description matches the behavior it actually has; it does not claim a store read that does not happen.
- [x] Acceptance tests cover rehearsal refusal, approval success, released success, and the no-approval case over the stdio boundary.
- [x] Existing stored packets without the new provenance field do not crash the status read; they are reported as unknown provenance.
