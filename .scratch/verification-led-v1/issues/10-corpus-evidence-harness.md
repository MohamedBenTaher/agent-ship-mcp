# 10: Corpus harness and fixture corpus

**What to build:** A repeatable evidence runner for the verifier claim. Given a corpus manifest (app fixture or local path, framework, store outcome, documented cause when rejected, expected blocker ids), it runs the local pipeline through the shared seam and reports documented-cause recall, false blockers on accepted apps, crash-free completion, and comparison against the free preflight baseline. A fixture corpus runs in CI; real-app entries are run by the maintainer and dated. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam).

**Status:** delivered in PR #14.


**Verified:** `npm run corpus -- --fixtures-only` → 5/5 entries passed, mean recall 100%, 0 false blockers, 0 crashes; `npm test` (61 passing) covers manifest validation and scoring; `npm run e2e` exit 0.

- [x] A corpus manifest format is defined and validated; malformed entries fail with a readable message.
- [x] The runner invokes the pipeline through the stdio seam and emits both stable JSON and a markdown table.
- [x] Scores cover recall of documented causes, false blockers on accepted apps (warnings excluded), crash-free completion, and the baseline comparison.
- [x] Baseline results for the free preflight rule pack can be recorded per corpus entry, with a documented manual fallback when the baseline tool is unavailable.
- [x] A fixture corpus with expected blocker ids runs in CI and exits non-zero when an expectation regresses.
- [x] Real-app entries record source/provenance and run date; an entry without a documented outcome is rejected.
- [x] The runner does not require network access for fixture entries.
