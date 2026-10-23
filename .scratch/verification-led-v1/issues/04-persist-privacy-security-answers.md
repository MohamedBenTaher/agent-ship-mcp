# 04: Persist privacy security answers to the Play CSV

**What to build:** Answers to the Play security questions — encryption in transit and deletion mechanism — survive from the store-difference mapping through sealing into the packet and the generated Data Safety CSV. A developer who supplies an answer sees it in the sealed packet; an answer that is omitted is explicitly unset rather than silently dropped. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary).

**Status:** delivered in PR #14.


**Verified:** `npm run build`, `npm run lint`, `npm test` (40 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: supplied answers in packet and CSV, omitted answers explicit unset, changed answers in a child packet.

- [x] The store-difference mapping accepts both security answers and exposes them in its result.
- [x] The sealed packet stores the supplied answers, and `get_packet` exposes them so an agent can confirm them.
- [x] The Data Safety CSV generated at seal reflects the supplied answers instead of emitting an unset placeholder for them.
- [x] Omitting an answer produces an explicit unset state in the mapping result and the CSV; nothing provided is dropped.
- [x] A reseal with changed answers produces a child packet whose CSV reflects the new answers.
- [x] Acceptance tests cover supplied, omitted, and changed-answer cases over the stdio boundary.
