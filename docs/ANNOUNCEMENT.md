# Announcing AgentShip MCP

Ready-to-post drafts per channel (HN, X, Reddit, Product Hunt, etc.) live in [LAUNCH-PACK.md](LAUNCH-PACK.md).

Launch plan for sharing AgentShip with indie developers. The one-line pitch:

> **Free, local MCP that gets your React Native or Flutter app submitted to the
> App Store and Google Play — localized creatives included, approval-gated,
> no account, no cloud, no cost.**

## Pre-launch blockers (human-only steps)

- [x] Repository is public: `https://github.com/MohamedBenTaher/agent-ship-mcp`.
- [x] npm auth refreshed (`npm whoami` = medbentaher); `agentship-mcp@0.6.0`
  was published 2026-12-27.
- [ ] Publish `agentship-mcp@0.6.1` (patch: fixes `agentship-dogfood` bin
  exiting silently through npm's bin symlink; commit `f94804f`). Publishing
  needs the owner's 2FA prompt; confirm `npm view agentship-mcp version`
  returns `0.6.1` before announcing.
- [ ] MCP Registry: install `mcp-publisher`, `mcp-publisher login github`,
  `validate`, `publish` (metadata only; `server.json` is 0.6.1-ready).
- [ ] Record a 20–30s demo GIF: render → review page pick → seal. The README
  hero image (`docs/assets/billy-html-panels.png`) covers static sharing;
  motion sells the tool.
- [ ] Set the GitHub repo social preview image (Settings → Social preview)
  using `docs/assets/billy-html-panels.png` (or a 1200×630 crop of it).
- [ ] Paste the repo URL into Slack/X/iMessage and check the link preview.

## Sequence

1. **GitHub release** (this repo) — public, citable artifact. Tag `v0.6.1`
   carries the notes below; pin the repo link everywhere else.
2. **npm publish** — unblocks `npx -y agentship-mcp` (the install line every
   announcement needs).
3. **MCP Registry publish** — one publish feeds downstream catalogs
   (Glama, PulseMCP, directory sites that pull the registry).
4. **Directories** — Awesome MCP Servers PR, Glama, PulseMCP, MCPToolHub-style
   listings: same one-liner + hero image.
5. **Communities** — Show HN, Product Hunt (needs a maker account + gallery
   images: hero + 2 screenshots), r/reactnative, r/FlutterDev, Indie Hackers,
   X/LinkedIn thread. Stagger over 2–3 days, reply to every comment same-day.
6. **Feedback loop** — collect issues/questions into the repo; first-fix speed
   is the launch marketing.

## Copy bank

**Show HN title:** AgentShip MCP – free local tool that prepares App Store + Play submissions (localized screenshots included)

**Product Hunt tagline:** Submit your app to both stores with localized, tasteful creatives and a human approval gate — free and local.

**X / LinkedIn opener:**
> I built a free MCP server for indie devs: point it at your React Native or Flutter app and it drafts store copy, renders localized screenshots + Apple/Google creatives in your app's own design system, and seals an approval-gated submission packet. No account, no cloud, no cost. Demo ↓

**Reddit (r/reactnative / r/FlutterDev) subject:** I made a free MCP that handles the boring 80% of app-store submission (screenshots, creatives, metadata, preflight) — feedback wanted

**30-second demo script:**
1. `detect_project` on billy (2s)
2. `render_screenshots` — slides + header/search variants appear (5s)
3. Open `review.html` — action plan, copy buttons, variant badges (8s)
4. "Pick variant B" → `record_creative_pick` → seal revision (5s)
5. Close on the hero creative: "generated from the real app UI, in every language you ship"

## Positioning notes

- Lead with the indie pain: store submission risk and screenshot drudgery,
  not "AI agent framework".
- Proof over adjectives: the billy creative and the review-page walkthrough
  are the pitch. No fabricated stats, no "AI-powered" filler.
- Free means free: say it plainly, and mean the local/offline architecture.
- Apple/Google policy safety is a feature: mention approval gates, accurate
  metadata, and per-locale generation whenever submission risk comes up.