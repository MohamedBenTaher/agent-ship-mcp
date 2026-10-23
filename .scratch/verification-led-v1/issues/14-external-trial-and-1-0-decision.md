# 14: External trial and 1.0 decision (Gate 3)

**What to build:** After publish readiness, three to five solo developers use the tool on a real release. Their time versus their previous method, the findings they acted on, whether they would use it again, and any trust breach are recorded. The written trial report and a go/no-go decision for 1.0 are added to the repository. Any trust breach blocks 1.0 until it is fixed with a test. Spec: GitHub issue #13.

**Blocked by:** 13 (publish acceptance evidence and honest capability docs).

**Status:** tracked as GitHub issue #17 (`ready-for-human`).


- [ ] At least three solo developers complete a real release using the tool, or the trial records that it was not usable with reasons.
- [ ] Each trial records the time spent on store preparation versus the developer's previous method, findings acted on, reuse intent, and trust breaches.
- [ ] Zero trust breaches is required for 1.0; a breach is fixed with a regression test before 1.0 is declared.
- [ ] The trial report is committed with dates and app provenance, without credentials or private store data.
- [ ] A written go/no-go decision for 1.0 is recorded; a no-go names the failed criterion and the fallback from ADR 0001.
