# 07: Read-only store readers with provenance (Apple and Play)

**What to build:** Monitor performs real read-only store reads through one reader interface. With credentials and the explicit live opt-in, a developer sees live store state with provenance; without them the result is `needs_human` with instructions, never a fabricated status. Tests and offline runs use a recorded reader selected at the process composition root. No path from this interface can write to a store. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary), 02 (status event provenance).

**Status:** delivered in PR #14.


**Verified:** `npm run build`, `npm run lint`, `npm test` (44 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: recorded Apple payload read with change-only events, missing live opt-in detail, unknown Apple state, recorded Play value stays unknown, Launch Kit approval paths.

- [x] One reader interface exists with live and recorded implementations, selected once at process start from environment configuration.
- [x] A live read requires both credential paths and the explicit live-read opt-in; otherwise the result is `needs_human` naming what is missing.
- [x] Apple states map through the snapshot enum; unmapped values become `unknown`. Play states likewise; no invented mapping.
- [x] A status event is appended only when the remote payload hash changes, and every event carries provenance, raw value, and payload hash.
- [x] The recorded reader is selected by a test-only environment override and needs no network.
- [x] The reader path makes no write requests; a test asserts the recorded fixture observed read-only calls.
- [x] The monitor tool description states the read-only behavior accurately.
