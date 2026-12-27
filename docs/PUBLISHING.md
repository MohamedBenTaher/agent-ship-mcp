# Publishing `0.x` (beta)

`0.x` is a beta. It makes no measured-quality claim yet; the evidence plan is `docs/VERIFICATION.md` and the caveats below are part of the release note.

## Before you publish

- [ ] `main` is green: `npm test`, `npm run e2e`, `npm run corpus -- --fixtures-only` (CI runs these).
- [ ] `npm run build` succeeds and `npm pack --dry-run` contains `dist/index.js` and `docs/requirements/`.
- [ ] `docs/V1_STATUS.md` matches the shipped behavior.
- [ ] You are logged in to npm with 2FA on the correct account: `npm whoami`.
- [ ] The version in `package.json` (and `server.json`) is the one you intend to publish (current: `0.6.1`).
- [ ] The release note pastes the caveats from `docs/VERIFICATION.md#not-measured-yet-ship-these-caveats-with-0x`.
- [ ] The GitHub repository is public so the package metadata and README links resolve for everyone.

See [docs/SHIPPING-PLAN.md](SHIPPING-PLAN.md) for the current dated release sequence and status.

## Publish

```bash
npm run build
npm pack --dry-run          # inspect the tarball
npm publish --access public # publishes agentship-mcp@<version>
npm view agentship-mcp version
# then register the published bin in any MCP client (Cursor, Claude Code, OpenCode, Codex, VS Code) and list tools
```

CI never publishes. Publishing is a manual owner action.

## After publish

- [ ] Create a GitHub release/tag `v<version>` with the caveat list and a link to `docs/VERIFICATION.md`.
- [ ] Open/keep the evidence issues: Tier 1 (#16), Tier 2 (#15), Tier 3 (#17).
- [ ] Add the "beta testers wanted" link to the release note.
- [ ] Do not describe the release as "verified against real apps" until Tier 1 and Tier 2 pass.

## Rolling back

`npm deprecate agentship-mcp@<version> "reason"` for a bad beta; do not unpublish a version others may have installed.
