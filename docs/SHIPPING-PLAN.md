# Shipping plan — agentship-mcp 0.6.1

Dated 2026-12-27. This is the tracked release plan for the public launch of AgentShip MCP. Tactical personal notes stay in `docs/SHIPPING-PLAN.local.md` (gitignored). The reusable checklist is [docs/PUBLISHING.md](PUBLISHING.md); evidence and caveats are [docs/VERIFICATION.md](VERIFICATION.md); launch drafts are in [docs/LAUNCH-PACK.md](LAUNCH-PACK.md).

## Release target

| Item | Value |
| --- | --- |
| Package | `agentship-mcp@0.6.1` (unscoped, public) |
| Repo | https://github.com/MohamedBenTaher/agent-ship-mcp (public) |
| npm latest now | `0.6.1` (published 2026-12-27; 0.6.0 had the dogfood bin bug) |
| Target npm latest | `0.6.1` (shipped; 0.6.0 deprecate pending) |
| MCP Registry name | `io.github.MohamedBenTaher/agentship` (`server.json` at 0.6.1) |
| License / engine | MIT / Node `>=22.13` |

## What ships in 0.6.1

- **0.6.1 patch:** `agentship-dogfood` now resolves its entry via realpath, so the npm `.bin` symlink runs instead of exiting 0 silently. `pack-smoke` executes the installed dogfood bin; a symlink unit test covers the entry check; README shows the correct `npx -y -p agentship-mcp agentship-dogfood --app <path>` invocation.
- **0.6.0 launch features (already on npm):**
  - **Takumi default renderer** (`@takumi-rs/core`, native, no browser) replaced satori/resvg; vector path stays golden-hash deterministic.
  - **Optional Chromium HTML backend** (`backend: "html"`): full CSS slides with gradients, bezels, shadows, callout chips. Needs `playwright-core` (optional dependency) plus Chrome/Chromium/Edge or `AGENTSHIP_CHROMIUM_PATH`; browser is not bundled.
  - **Agent-authored panels** (`panelHtmlPath`): `.panel` HTML exported at exact store pixel sizes for screenshots (iPhone, iPad, Play phone, tablet 7"/10"), optional Apple Creative Assets (`apple.product_page_header`, `apple.search_results` with `a`/`b` variants) and Play feature graphic (`play.feature_graphic`). `render_feature_graphic` accepts `panelHtmlPath` too.
  - **Panel art-direction guidance** in tool descriptions and docs: derive motifs from the app's own UI, avoid stock orbs/circles/blobs, keep callouts off hero UI, inspect rendered PNGs, respect Apple safe areas.
  - Existing submission pipeline: detect, preflight, metadata, seal, local review gate, dry-run/live submit, monitor, rescue, Launch Kit.

Caveats that must ship with every release note (from [docs/VERIFICATION.md](VERIFICATION.md#not-measured-yet-ship-these-caveats-with-0x)):

- Live store reads are unverified until Tier 2; recorded-read verification is tested.
- Play pre-submission state is console/recorded-only.
- The fixture corpus is a regression contract, not measured real-app quality.
- No external trial has happened; the 1.0 bar is not met.
- Review outcomes are never predicted.

## Current status

### Done

- [x] GitHub repo is **public**: https://github.com/MohamedBenTaher/agent-ship-mcp; `origin` uses the canonical URL.
- [x] npm auth refreshed; `agentship-mcp@0.6.0` published 2026-12-27, then `0.6.1` published 2026-12-27 (`latest: 0.6.1`, gitHead `e5acf02`, 102 files). Fresh `npx -y -p agentship-mcp@0.6.1 agentship-dogfood --app ...` smoke passed.
- [x] Found and fixed the 0.6.0 packaging bug: `agentship-dogfood` exited silently through npm's symlink. Fix committed at `f94804f`; version aligned at `0.6.1` in `package.json` and `server.json`; `mcpName` set.
- [x] GitHub tag + release `v0.6.1` created: https://github.com/MohamedBenTaher/agent-ship-mcp/releases/tag/v0.6.1
- [x] Reddit launch published to r/SideProject: https://www.reddit.com/r/SideProject/comments/1yv0n24/agentship_mcp_free_local_app_store_and_play/ (u/Left_Owl_7401). HN blocked: Show HN temporarily restricted (`/showlim`), normal submit rejected (`fnop=toonew`). r/reactnative bans self-promotion; r/FlutterDev restricts app promotion.
- [x] Local verification on 0.6.1: `npm test` **176/176**, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run e2e`, `npm run corpus -- --fixtures-only` (**5/5**), and `npm pack` + `scripts/pack-smoke.ts` pass including the installed dogfood bin check.
- [x] README updated for the public repo: npm-first quick start, correct dogfood npx command, 0.6 renderer/panel capabilities, fresh HTML-panel hero image, full 28-tool list, publish steps, repo map.
- [x] Launch pack and visuals added: `docs/LAUNCH-PACK.md`, `docs/assets/social-preview-1200x630.png`, `docs/assets/launch/*` (4 slides, feature graphic, product page header).
- [x] Public-repo secret scan: no `.env`, `.p8`, keystore, or credential files tracked.
- [x] Tracked shipping plan and updated publishing/announcement docs.

### Outstanding

- [ ] **Deprecate 0.6.0 — pending owner 2FA.** `npm deprecate agentship-mcp@0.6.0 "agentship-dogfood bin exited silently via npm symlink; use 0.6.1"` returned `EOTP` in a non-interactive shell; run in a terminal with 2FA.
- [ ] **Hacker News — blocked by site/account restrictions.** Retry later from an established HN account (or after this account is allowed to submit); copy is ready in `docs/LAUNCH-PACK.md`. Do not evade restrictions.
- [ ] MCP Registry publish (`io.github.MohamedBenTaher/agentship`; `mcp-publisher` not installed yet).
- [ ] Set GitHub social preview to `docs/assets/social-preview-1200x630.png`.
- [ ] Remaining launch channels: X thread, Product Hunt, Indie Hackers, LinkedIn, Dev.to technical article; do not post to r/reactnative or promote in r/FlutterDev.

## Phase 1 — Final pre-flight (local, repeat before publish)

```bash
git checkout main
git pull --ff-only origin main
git status --short                 # expect clean working tree (pnpm-lock.yaml untracked is pre-existing)
npm ci
npm run typecheck
npm run lint
npm test                           # 176/176
npm run build
npm run e2e
npm run corpus -- --fixtures-only  # 5/5
npm pack && node --disable-warning=ExperimentalWarning --import tsx scripts/pack-smoke.ts
```

Exit: all commands exit 0; pack-smoke prints `dogfood bin ok`; `package.json` and `server.json` both say `0.6.1`.

## Phase 2 — Publish to npm (owner 2FA)

```bash
cd /Users/mohamed.bentaherinnovx/agent-ship-mcp-1
npm whoami                         # medbentaher
npm publish --access public        # enter 6-digit 2FA / complete browser auth
npm view agentship-mcp version     # expect: 0.6.1
npm view agentship-mcp dist-tags   # expect: { latest: '0.6.1' }
npm deprecate agentship-mcp@0.6.0 "agentship-dogfood bin exited silently via npm symlink; use 0.6.1"
```

Then prove the published artifact in a fresh directory (not the repo):

```bash
rm -rf /tmp/agentship-smoke && mkdir -p /tmp/agentship-smoke && cd /tmp/agentship-smoke
# run the installed dogfood bin (its entry now resolves through the npm symlink):
npx -y -p agentship-mcp@0.6.1 agentship-dogfood --app /absolute/path/to/your/app
# and register in any MCP client:
#   claude mcp add agentship -- npx -y agentship-mcp@0.6.1
#   or use scripts/pack-smoke.ts against the published tarball
```

Exit: npm latest is `0.6.1`; fresh `npx` resolves `0.6.1`; dogfood prints a report; MCP server lists 28 tools; registry tarball contains `dist/index.js` and both bins.

## Phase 3 — GitHub release

After npm is live:

```bash
git tag -a v0.6.1 -m "agentship-mcp 0.6.1"
git push origin v0.6.1
gh release create v0.6.1 --title "agentship-mcp 0.6.1" --notes-file /tmp/agentship-0.6.1-notes.md
```

Release note must include: link to npm package, the 0.6.1 dogfood-bin fix, 0.6.0 highlights, the five beta caveats from `docs/VERIFICATION.md`, quick-start JSON, and links to the evidence issues (#16 Tier 1, #15 Tier 2, #17 Tier 3) plus the beta-run issue template.

Exit: release page visible at https://github.com/MohamedBenTaher/agent-ship-mcp/releases/tag/v0.6.1; public clone works without auth.

## Phase 4 — MCP Registry

```bash
mcp-publisher login github
mcp-publisher validate   # server.json: io.github.MohamedBenTaher/agentship@0.6.1
mcp-publisher publish
```

Verify the registry record points at `agentship-mcp@0.6.1` over `stdio`. Downstream catalogs can then ingest it.

Exit: registry listing live and version matches npm.

## Phase 5 — Announce and distribute

- [ ] Set GitHub social preview to `docs/assets/social-preview-1200x630.png`.
- [ ] Record a 20–30s demo GIF: render → review pick → seal (motion sells the tool).
- [ ] Follow [docs/LAUNCH-PACK.md](LAUNCH-PACK.md): Show HN + X thread (Day 1), Reddit + Indie Hackers (Day 2), Product Hunt + LinkedIn + Dev.to (Day 3), then microblogs/communities.
- [ ] Open/keep evidence issues #16, #15, #17 and the beta-run report template.

Exit: every announcement links to public repo + npm package (0.6.1); posts include beta caveats.

## Phase 6 — Post-publish verification and monitoring

- [ ] CI green on public repo after tag push.
- [ ] `npm view agentship-mcp@0.6.1` integrity matches the publish log; `npm audit signatures` if available.
- [ ] Fresh-machine smoke: clone public repo, `npm ci && npm test`; `npx -y -p agentship-mcp@0.6.1 agentship-dogfood --app fixtures/react-native-basic`.
- [ ] Check optional Chromium path on a machine without Chrome: error message names `AGENTSHIP_CHROMIUM_PATH` / `npx playwright install chromium`; default vector renderer still works.
- [ ] Triage issues within 24h; mark any trust breach with a regression test first.

## Rollback / hotfix

- Bad 0.6.x release: `npm deprecate agentship-mcp@0.6.x "reason"` — do **not** unpublish (installations depend on it). 0.6.0 should be deprecated once 0.6.1 is live due to the dogfood bin bug.
- Fix forward with `0.6.2`: bump `package.json` + `server.json`, run Phase 1, publish, tag `v0.6.2`.
- Code regression: `git revert <commit>` on `main`, let CI pass, publish patch; never rewrite public history.
- MCP Registry metadata error: update `server.json`, `mcp-publisher validate && publish` again.

## Risks and controls

| Risk | Impact | Control |
| --- | --- | --- |
| Owner 2FA prompt pending | **Blocks 0.6.1 publish now** | Owner runs `npm publish --access public` in terminal / completes 2FA; verify `npm view agentship-mcp version` = 0.6.1 before announcements |
| npm latest is still 0.6.0 (with dogfood bin bug) | Users trying `agentship-dogfood` via npm get silent exit | Publish 0.6.1, deprecate 0.6.0, README shows correct npx invocation; pack-smoke covers installed dogfood bin |
| Optional Chromium not installed | HTML/panel render fails with missing browser | Clear error + README install line; default Takumi path requires no browser; smoke both |
| Chromium raster jitter (1px) | Not byte-golden across runs/platforms | Documented; packet records rendered PNG hash; golden hashes stay on deterministic vector path |
| Public repo exposes internals | Repo is now public | Secret scan clean; enable GitHub secret scanning/push protection in Settings → Code security |
| Package grows / accidental files packed | Larger tarball or leaked files | `package.json` `files` allowlist + `npm pack --dry-run` in CI and Phase 1 |
| Live store APIs untested live | Beta caveat | Tier 2 issue #15 remains open; caveats ship in release note |

## Exit criteria (0.6.1 shipped)

1. `npm view agentship-mcp version` → `0.6.1`, fresh `npx` + dogfood smoke passes, 0.6.0 deprecated.
2. Public repo + README + image render correctly without auth.
3. GitHub release `v0.6.1` published with caveats and evidence links.
4. MCP Registry record `io.github.MohamedBenTaher/agentship` points at `agentship-mcp@0.6.1`.
5. CI green on `main` and launch posts staged from `docs/LAUNCH-PACK.md`.
