# 01: Shared acceptance seam for the MCP stdio boundary

**What to build:** One reusable acceptance boundary so every later ticket is verified the way a user's agent actually uses the server. A developer can run the acceptance suite and watch the built server start over stdio, receive a staged project fixture, and answer MCP tool calls with parsed results and the files those tools wrote. The existing end-to-end driver and all new acceptance tests go through this one helper. Spec: GitHub issue #13.

**Blocked by:** None (can start immediately).

**Status:** superseded (main has its own stdio e2e and acceptance tests; the seam helper was not ported).


**Verified:** `npm run lint`, `npm test` (29 passing), `npm run e2e`, `npm run typecheck` all pass on 2026-10-22.

- [x] A single helper starts the built stdio server, completes initialization, calls any registered tool with JSON arguments, and returns parsed content, structured content, and error state.
- [x] The helper creates a temporary server home, stages a project fixture, supplies captures and icon assets, and cleans up on success and on failure.
- [x] The existing end-to-end driver is rewritten to use the helper and still runs detect → preflight → render → packet on both framework fixtures.
- [x] A test using the helper walks detect → extract design → preflight → seal on one fixture and asserts the tool JSON contracts only, not internals.
- [x] The helper accepts, but does not require, an environment override for recorded store-state payloads so later tickets can inject a recorded reader.
- [x] The suite runs offline, with no network access, and fails with a readable message when the server fails to start or returns a tool error.
