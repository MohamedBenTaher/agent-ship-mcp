# 13: Publish acceptance evidence and honest capability docs

**What to build:** Before any public release, the acceptance evidence exists and the documentation tells the truth. The real-app corpus table is published, the README, contract, and status documents distinguish shipped, planned, and human-only capability, the trust defects are verified fixed with regression tests, and the publish-gate checklist passes. If the evidence misses the Gate 1 bar, this ticket records the kill-criteria decision instead of publishing. Spec: GitHub issue #13.

**Blocked by:** 02, 03, 04, 05, 06 (trust and verification-quality fixes), 07, 08, 09 (store reads, verify, plan-only submit), 10, 11 (evidence harness, CI and packaging), 12 (live verification confirmation).

**Status:** tracked as GitHub issue #16 (`ready-for-human`).


- [ ] The real-app corpus is run on 8–10 apps with at least 3 documented rejections and 3 accepted apps, with provenance and dates that survive a licensing review.
- [ ] The corpus table is published with recall, false blockers, crash-free completion, and the baseline comparison; it meets the Gate 1 bar of at least 80% recall, no false blockers on accepted apps, and matching or beating the baseline.
- [ ] If the bar is missed, the kill-criteria decision is recorded and no release is prepared.
- [ ] README, SPEC, and V1_STATUS are reviewed: no unshipped behavior is claimed, the capability table separates shipped, planned, and human-only, and the evidence table is linked.
- [ ] The five trust defects have regression tests that pass.
- [ ] The package metadata, install smoke test, and release checklist are verified; no publish is performed by this ticket.
