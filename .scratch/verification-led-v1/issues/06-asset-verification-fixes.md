# 06: Asset verification: Play icon, feature-graphic safe area, snapshot-sourced limits

**What to build:** The asset gates verify what they claim. An invalid Play icon is caught and blocks sealing instead of being copied and mislabeled as a valid PNG. The feature-graphic safe-area rule is either enforced in the rendered output or removed and documented as absent. Draft truncation and wording limits load from the snapshot instead of hardcoded literals, so a snapshot bump changes the behavior. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary).

**Status:** delivered in PR #14 for the Play icon format check; the feature-graphic inset and snapshot-sourced truncation were already on main.


**Verified:** `npm run build`, `npm run lint`, `npm test` (57 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: invalid Play icon blocks sealing and names the property, draft limits match the loaded snapshot, feature-graphic and screenshot padding layout tests.

- [x] A Play icon that is not a 32-bit PNG, is not 512×512, or exceeds 1024 KB blocks sealing with the Play-icon finding; a valid icon seals.
- [x] The feature-graphic safe area is applied to the rendered output and a test proves the caption and logo stay inside it, or the rule is removed from code and documentation with the reason recorded.
- [x] Draft truncation and the metadata limits no longer contain hardcoded 30/80 limit literals; changing the value in the loaded snapshot changes the truncation behavior in a test.
- [x] The wording denylist source is either loaded from snapshot data or explicitly documented as code data; documentation no longer claims snapshot versioning unless it is true.
- [x] Acceptance tests cover the bad-icon, safe-area, and snapshot-limit cases over the stdio boundary.
