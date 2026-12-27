# Shipping plan — agentship-mcp 0.6.0

Dated 2026-12-27. This is the tracked release plan for the public launch of AgentShip MCP. Tactical personal notes stay in `docs/SHIPPING-PLAN.local.md` (gitignored). The reusable checklist is [docs/PUBLISHING.md](PUBLISHING.md); evidence and caveats are [docs/VERIFICATION.md](VERIFICATION.md).

## Release target

| Item | Value |
| --- | --- |
| Package | `agentship-mcp@0.6.0` (unscoped, public) |
| Repo | https://github.com/MohamedBenTaher/agent-ship-mcp (public) |
| npm latest now | `0.2.6` |
| Target npm latest | `0.6.0` |
| MCP Registry name | `io.github.MohamedBenTaher/agentship` (`server.json` at 0.6.0) |
| License / engine | MIT / Node `>=22.13` |

## What ships in 0.6.0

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

- [x] GitHub repo is **public**: https://github.com/MohamedBenTaher/agent-ship-mcp (verified via `gh repo view`).
- [x] `origin` uses the canonical public URL.
- [x] Version aligned at `0.6.0` in `package.json` and `server.json`; `mcpName` set.
- [x] Local verification green on 2026-12-27: `npm test` **175/175**, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run e2e`, `npm run corpus -- --fixtures-only` (**5/5**).
- [x] `npm pack --dry-run` succeeds: 102 files, 199 kB packed / 809 kB unpacked, includes `dist/`, `README.md`, `LICENSE`, `docs/requirements/snapshot.yaml`, `docs/requirements/translator-rules.json`. `prepack` rebuilds `dist/`.
- [x] README updated for the public repo: npm-first quick start, current 0.6 renderer/panel capabilities, fresh hero image (`docs/assets/billy-html-panels.png`), complete 28-tool list, publish section, repo map.
- [x] Public-repo secret scan: no `.env`, `.p8`, keystore, or credential files tracked (matches were source/tokens test code only).
- [x] Tracked shipping plan (this file) and updated publishing/announcement docs.
- [x] Tracked README/plan image and docs committed and pushed to `main`.

### Blocked (owner action)

- [ ] **npm publish — BLOCKED on npm auth.** The token in `~/.npmrc` is rejected:
  - `npm whoami` → `E401 Unauthorized`
  - `npm publish --access public` → `E404 Not Found - PUT https://registry.npmjs.org/agentship-mcp` (registry hides unauthorized writes as 404; package owner is `medbentaher <mbentaher1998@gmail.com>`)
  - Fix: run `npm login` (browser + 2FA) as `medbentaher`, or replace the token with a granular token that has read/write access to `agentship-mcp`. Then `npm whoami` must print `medbentaher` before retrying.

### Open after publish

- [ ] GitHub release/tag `v0.6.0`.
- [ ] MCP Registry publish (`io.github.MohamedBenTaher/agentship`).
- [ ] Announcement/launch distribution and post-publish verification.

## Phase 1 — Final pre-flight (local, repeat before publish)

```bash
git checkout main
git pull --ff-only origin main
git status --short                 # expect clean working tree
npm ci
npm run typecheck
npm run lint
npm test                           # 175/175
npm run build
npm run e2e
npm run corpus -- --fixtures-only  # 5/5
npm pack --dry-run                 # 102 files, dist/ present
```

Exit: all commands exit 0; `package.json` and `server.json` both say `0.6.0`.

## Phase 2 — Publish to npm (owner; current blocker)

```bash
npm login                          # browser + 2FA as medbentaher, or set a fresh granular token
npm whoami                         # expect: medbentaher
npm publish --access public        # publishes agentship-mcp@0.6.0
npm view agentship-mcp version     # expect: 0.6.0
npm view agentship-mcp dist-tags   # expect: { latest: '0.6.0' }
```

Then prove the published artifact in a fresh directory (not the repo):

```bash
mkdir -p /tmp/agentship-smoke && cd /tmp/agentship-smoke
npx -y agentship-dogfood@0.6.0 --app /absolute/path/to/your/app
# and register in any MCP client:
#   claude mcp add agentship -- npx -y agentship-mcp@0.6.0
# list tools through the client or the stdio smoke from scripts/pack-smoke.ts
```

Exit: npm latest is `0.6.0`; fresh `npx` resolves `0.6.0` and the MCP server lists tools; registry tarball contains `dist/index.js`.

## Phase 3 — GitHub release

After npm is live:

```bash
git tag -a v0.6.0 -m "agentship-mcp 0.6.0"
git push origin v0.6.0
gh release create v0.6.0 --title "agentship-mcp 0.6.0" --notes-file /tmp/agentship-0.6.0-notes.md
```

Release note must include: link to npm package, the 0.6 highlights above, the five beta caveats from `docs/VERIFICATION.md`, quick-start JSON, and links to the evidence issues (#16 Tier 1, #15 Tier 2, #17 Tier 3) plus the beta-run issue template.

Exit: release page visible at https://github.com/MohamedBenTaher/agent-ship-mcp/releases/tag/v0.6.0; public clone works without auth.

## Phase 4 — MCP Registry

```bash
mcp-publisher login github
mcp-publisher validate   # server.json: io.github.MohamedBenTaher/agentship@0.6.0
mcp-publisher publish
```

Verify the registry record points at `agentship-mcp@0.6.0` over `stdio`. Downstream catalogs can then ingest it.

Exit: registry listing live and version matches npm.

## Phase 5 — Announce and distribute

- [ ] Set GitHub social preview to `docs/assets/billy-html-panels.png` (or a 1200×630 crop).
- [ ] Record a 20–30s demo GIF: render → review pick → seal (motion sells the tool).
- [ ] Update [docs/ANNOUNCEMENT.md](ANNOUNCEMENT.md) links/copy for 0.6.0.
- [ ] Publish launch post (Show HN / Product Hunt / r/reactnative / r/FlutterDev / X) — stagger over 2–3 days; reply same-day.
- [ ] Open/keep evidence issues #16, #15, #17 and the beta-run report template.

Exit: every announcement links to public repo + npm package; posts include beta caveats.

## Phase 6 — Post-publish verification and monitoring

- [ ] CI green on public repo after tag push.
- [ ] `npm audit signatures` / `npm view agentship-mcp@0.6.0` matches local tarball integrity recorded in shipping notes.
- [ ] Fresh-machine smoke: clone public repo, `npm ci && npm test`; `npx -y agentship-dogfood@0.6.0 --app fixtures/react-native-basic`.
- [ ] Check optional Chromium path on a machine without Chrome: error message names `AGENTSHIP_CHROMIUM_PATH` / `npx playwright install chromium`; default vector renderer still works.
- [ ] Triage issues within 24h; mark any trust breach with a regression test first.

## Rollback / hotfix

- Bad 0.6.0 release: `npm deprecate agentship-mcp@0.6.0 "reason"` — do **not** unpublish (installations depend on it).
- Fix forward with `0.6.1`: bump `package.json` + `server.json`, run Phase 1, publish, tag `v0.6.1`.
- Code regression: `git revert <commit>` on `main`, let CI pass, publish patch; never rewrite public history.
- MCP Registry metadata error: update `server.json`, `mcp-publisher validate && publish` again.

## Risks and controls

| Risk | Impact | Control |
| --- | --- | --- |
| npm token expired / wrong account | **Blocks publish now** | Owner runs `npm login` or installs a granular publish token; verify with `npm whoami` before publish |
| npm latest still `0.2.6` until publish | Public README/quick start points at older package | Phase 2 is the first launch step; do not announce before `npm view agentship-mcp version` returns `0.6.0` |
| Optional Chromium not installed | HTML/panel render fails with missing browser | Clear error + README install line; default Takumi path requires no browser; smoke both |
| Chromium raster jitter (1px) | Not byte-golden across runs/platforms | Documented; packet records rendered PNG hash; golden hashes stay on deterministic vector path |
| Public repo exposes internals | Repo is now public | Secret scan clean; enable GitHub secret scanning/push protection in Settings → Code security |
| Package grows / accidental files packed | Larger tarball or leaked files | `package.json` `files` allowlist + `npm pack --dry-run` in CI and Phase 1 |
| Live store APIs untested live | Beta caveat | Tier 2 issue #15 remains open; caveats ship in release note |

## Exit criteria (0.6.0 shipped)

1. `npm view agentship-mcp version` → `0.6.0`, fresh `npx` smoke passes.
2. Public repo + README + image render correctly without auth.
3. GitHub release `v0.6.0` published with caveats and evidence links.
4. MCP Registry record `io.github.MohamedBenTaher/agentship` points at `agentship-mcp@0.6.0`.
5. CI green on `main` and announcements link to live artifacts.
