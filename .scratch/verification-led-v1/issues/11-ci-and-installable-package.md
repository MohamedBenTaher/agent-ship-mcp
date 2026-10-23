# 11: CI and installable package

**What to build:** Every push exercises the acceptance boundary, and the packed package installs and starts. A maintainer can merge with confidence that the publishable binary works, and a developer can install the tarball and reach the server without a local build ritual. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam).

**Status:** already on main before PR #14.


**Verified:** `npm test` (61 passing), `npm run e2e`, `npm run corpus -- --fixtures-only`, and `npm run pack:smoke` all pass locally on 2026-10-22. The CI workflow adds the same sequence plus `npm ci`; it has not run on a remote runner in this environment. The package remains unpublished.

- [x] CI runs install, type check, lint, tests, build, the stdio acceptance suite, the fixture corpus, and a packed-install smoke test on the supported Node version.
- [x] A failing check blocks the change; the workflow is deterministic and has no publish step.
- [x] Package metadata is complete (repository, keywords, author, files, engines), and a prepublish build guarantees the bin exists.
- [x] The packed tarball contains an executable bin; installing it in a temporary directory and starting the server answers one tool call.
- [x] A fresh clone can install, build, and run the acceptance suite without undocumented steps.
- [x] The package is not published by this ticket.
