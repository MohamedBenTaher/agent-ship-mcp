# 03: Immutable, hash-verified packets with owner-only storage

**What to build:** A sealed packet is provably immutable. Resealing different content under the same packet id is refused; the stored record and the disk manifest cannot silently diverge; reading or exporting a packet verifies its content hash and refuses tampered or drifted packets; packet directories and files are owner-only; review contact details appear only when the developer supplied them, are never part of the hashed manifest, and never appear in logs or tool output. Spec: GitHub issue #13.

**Blocked by:** 01 (shared acceptance seam for the MCP stdio boundary).

**Status:** delivered in PR #14.


**Verified:** `npm run build`, `npm run lint`, `npm test` (40 passing), `npm run e2e` on 2026-10-22. Acceptance coverage: tampered manifest read/export refusal, reseal-over-tamper refusal, divergent stored record refusal, owner-only packet files, contact details absent from manifest and output.

- [x] Resealing an existing id with different content is refused with a typed error; resealing identical content stays idempotent and returns the same id.
- [x] The database record and the disk manifest are checked against each other; a mismatch refuses read and export with a typed error.
- [x] Tampering with a sealed packet file makes `get_packet` and the Launch Kit export refuse with a typed hash error.
- [x] The packet directory and its files are owner-only after sealing; a test asserts the modes.
- [x] Review contact details are written only when supplied, are excluded from the hashed manifest, and are absent from logs and tool output.
- [x] Acceptance tests cover the tamper, duplicate-id, divergent-record, and permission cases over the stdio boundary.
