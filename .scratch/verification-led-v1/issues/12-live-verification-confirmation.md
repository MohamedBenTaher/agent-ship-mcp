# 12: Live verification confirmation (Gate 2)

**What to build:** `verify` is demonstrated against live read-only store state on one real app per store, owned by the maintainer or a consenting developer. The reported store state matches the consoles, failures are typed, provenance is recorded, and no write is performed. The result becomes the Gate 2 evidence in the repository. Spec: GitHub issue #13.

**Blocked by:** 08 (`verify` tool: acceptance-readiness report).

**Status:** tracked as GitHub issue #15 (`ready-for-human`).


- [ ] A live Apple read through the developer's App Store Connect key produces a verify report whose version and app state match App Store Connect.
- [ ] A live Play read through the developer's service account produces a verify report whose listing and track state match the Play Console.
- [ ] Every live report records `reader: live`, payload hashes, snapshot version, and the check date; no credentials appear in the output.
- [ ] Auth and permission failures are typed, and unreadable states remain `unknown` rather than being guessed.
- [ ] No store write request is made during the confirmation; the packet is unchanged.
- [ ] The evidence is written down with app provenance and date so it can be cited at the publish gate.
