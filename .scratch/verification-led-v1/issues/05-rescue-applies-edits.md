# 05: Rescue applies metadata, asset, and privacy edits

**What to build:** When a rejection is translated into metadata, asset, or privacy changes, rescue produces a child packet with those changes actually applied and re-runs the gates. When the rejection needs a new build or a human action, rescue stops with the change list and creates nothing. The three-child limit is enforced on the child chain, not on whichever packet the caller names. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary), 04 (persisted privacy answers are the path rescue edits use).

**Status:** already on main before PR #14 (PR #9).


**Verified:** `npm run build`, `npm run lint`, `npm test` (57 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: metadata change in a child, asset replacement re-sealed within slot rules, privacy change in packet and CSV, build rejection and unconfirmed rescue stop, three-child limit including a root-packet bypass attempt.

- [x] A metadata rejection produces a child packet whose drafts differ from the parent according to the translated actions, with the parent id recorded.
- [x] An asset rejection produces a child packet whose affected asset record is updated within the slot rules.
- [x] A privacy rejection produces a child packet whose practice or purpose data is updated and whose CSV reflects the change.
- [x] A build or human target produces no child and returns the change list.
- [x] The third child in a chain stops with the rescue limit; naming the root packet cannot bypass it.
- [x] Confirmation flags are still required before the child is written.
- [x] Acceptance tests cover metadata, asset, privacy, build, and limit cases over the stdio boundary.
