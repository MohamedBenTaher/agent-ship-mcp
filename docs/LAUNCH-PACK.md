# Launch pack — AgentShip MCP 0.6.1

Operational pack for launching the public repo + npm package. Copy is ready to paste with light personal edits; keep the beta caveats in every long-form post. Strategy and positioning background are in [ANNOUNCEMENT.md](ANNOUNCEMENT.md); dated release steps are in [SHIPPING-PLAN.md](SHIPPING-PLAN.md).

## Launch facts

| Item | Value |
| --- | --- |
| Repo | https://github.com/MohamedBenTaher/agent-ship-mcp |
| npm | https://www.npmjs.com/package/agentship-mcp (`agentship-mcp@0.6.1`) |
| MCP Registry | `io.github.MohamedBenTaher/agentship` |
| License / price | MIT, free, local, no account |
| Install | `claude mcp add agentship -- npx -y agentship-mcp` or JSON `command: npx`, `args: ["-y","agentship-mcp"]` |
| Dogfood CLI | `npx -y -p agentship-mcp agentship-dogfood --app /path/to/app` |
| Node | >= 22.13 |
| Optional HTML renderer | needs Chrome/Chromium (or `AGENTSHIP_CHROMIUM_PATH` / `npx playwright install chromium`); default Takumi renderer needs no browser |

## Launch log

- **2026-12-27 — Reddit r/SideProject published:** https://www.reddit.com/r/SideProject/comments/1yv0n24/agentship_mcp_free_local_app_store_and_play/ (author u/Left_Owl_7401).
- **2026-12-27 — Hacker News blocked:** `Show HN:` submissions redirect to https://news.ycombinator.com/showlim (HN is temporarily restricting Show HNs), and a normal link submission returned "Sorry, your account isn't able to submit this site." (`fnop=toonew`). No HN post was created; retry later from an established account (do not create duplicate accounts or evade the restriction).
- **Subreddit rule check:** r/reactnative rule 1 bans all self-promotion; r/FlutterDev bans app advertising and low-effort posts. Do not post this launch there as-is — only share a substantive technical article if published later. r/SideProject is the allowed launch venue.

**One-liner:** Free, local MCP server that preps a React Native or Flutter app for App Store and Google Play submission — localized metadata, store screenshots + Apple/Google creatives from your real UI, preflight checks, and an approval-gated submission packet. No account, no cloud.

**Beta caveats (always include in long posts / release notes):**

- Live store reads are unverified until Tier 2; recorded-read verification is tested.
- Play pre-submission state is console/recorded-only.
- The fixture corpus is a regression contract, not measured real-app quality.
- No external trial has happened yet; the 1.0 bar is not met.
- Review outcomes are never predicted.

## Assets

All tracked in the public repo:

| Asset | Path | Use |
| --- | --- | --- |
| 4-panel collage | `docs/assets/billy-html-panels.png` (1560×831) | README hero, X header, LinkedIn |
| Social/OG card | `docs/assets/social-preview-1200x630.png` | GitHub social preview, OG, PH thumbnail |
| Slides 01–04 | `docs/assets/launch/01-balances.jpg` … `04-add-expense.jpg` (900×1958) | X thread, Reddit gallery, PH gallery |
| Play feature graphic | `docs/assets/launch/feature-graphic.png` (1024×500) | PH gallery, X |
| Apple product page header | `docs/assets/launch/product-page-header.jpg` (1600×686) | Reddit/PH gallery |
| Demo GIF | **to record** (20–30s: render → review pick → seal) | X, PH, README later |

**Alt text (reuse everywhere):**
- Collage: "Four orange, dark, cream and yellow store screenshot panels for the billy bill-splitting app, showing receipt-style tickets, ledger rows and real app screens with headlines: Split bills, not friendships; Know exactly who to pay; Shares down to the cent; Add a bill in seconds."
- Product page header: "Wide dark banner with billy's orange receipt ticket + iPhone screen and the headline Split bills, not friendships."

## Posting sequence

| When | Channel | Action |
| --- | --- | --- |
| Day 0 (pre-launch) | npm + GitHub | Confirm `agentship-mcp@0.6.1` live, tag/release `v0.6.1`, set GitHub social preview to `docs/assets/social-preview-1200x630.png`, publish MCP Registry record, run fresh `npx` smoke |
| Day 1, 8–10am PT (Tue–Thu) | Hacker News + X | Submit Show HN (link to repo), immediately add first comment; post X thread and pin it; watch replies all day |
| Day 2 | Reddit + Indie Hackers | r/reactnative and r/FlutterDev (stagger, check each sub's self-promo rules), Indie Hackers founder post |
| Day 3, 12:01am PT | Product Hunt + LinkedIn + Dev.to | Launch PH with gallery, post LinkedIn, publish technical Dev.to write-up |
| Day 4+ | Lobsters, Bluesky, Mastodon, Discord/Slack | Share technical angle or short blurb; keep replying to comments within 24h |

Do not post the same link to five subreddits in one hour. Disclose you are the author everywhere. Never ask for upvotes or use vote rings.

---

## Hacker News (Show HN)

**Title (use exactly, <80 chars):**

> Show HN: AgentShip MCP – free, local App Store and Play submission prep

**URL:** https://github.com/MohamedBenTaher/agent-ship-mcp

**First comment (post immediately after submitting):**

> I built this while shipping my own React Native app: store submission is the last unpaid chore before launch, and most of the risk is boring correctness — localized screenshots, metadata limits, policy wording, privacy notes, and not firing a half-baked request at App Store Connect.
>
> AgentShip MCP is a local stdio MCP server (no account, no hosted queue, MIT). Point Claude Code, Cursor, OpenCode, Codex or any MCP client at a React Native or Flutter repo and it:
>
> - detects the project and reads its design tokens/fonts
> - drafts store metadata per locale
> - renders screenshots, Apple Creative Assets and the Play feature graphic from real captures
> - runs preflight checks and seals a local packet with hashes
> - opens a local review page; live submit only runs after a human approves that exact packet hash and store API keys are present (dry-run by default)
>
> Rendering: the default renderer is Takumi (native, no browser, deterministic). There is also an optional Chromium backend and an agent-authored `.panel` HTML path for art-directed slides across every store slot. The README examples are from my bill-splitting app using receipt/ledger shapes lifted from its own UI. I wrote up the renderer tradeoffs in docs/CAPTURES.md and docs/TECHNICAL_RECOMMENDATIONS.md.
>
> Honest beta limits: live store reads are not yet verified against real accounts (Tier 2), Play pre-submission state is partly console/recorded-only, the fixture corpus is a regression contract rather than measured real-app quality, and no external trial has happened yet. Review outcomes are never predicted.
>
> I would love HN's take on the approval-gate model and where the renderer/preflight checks are wrong. Issues and beta run reports are very welcome.

**HN notes:** Don't mention upvotes. Answer every technical question; if someone reports a false blocker, ask for the app fixture or shape and log it. Don't repost if it doesn't take off; one clean submission.

---

## X / Twitter

**Main thread (post as thread; attach images as noted; each tweet is <=280 chars):**

1. I built AgentShip MCP: a free, local MCP server that preps a React Native or Flutter app for App Store + Google Play submission — metadata, screenshots/creatives, preflight, approval-gated submit. No account, no cloud. 0.6.1 is on npm. *(attach `docs/assets/launch/01-balances.jpg` or collage)*

2. The part I care most about: store creatives. Default renderer is Takumi (deterministic, no browser). Optional Chromium backend renders HTML/CSS, and agent-authored `.panel` HTML exports to every slot: iPhone, iPad, Play phone/tablet, Apple Creative Assets, Play feature graphic. *(attach 4 slides or collage)*

3. For my app billy, the panels use receipt/ledger shapes from the app's real UI (stamps, dotted leaders, split bars, torn receipts) instead of generic gradient blobs. All from real captures + Instrument Sans. *(attach `feature-graphic.png` + `product-page-header.jpg`)*

4. The flow: detect → capture → render → metadata → preflight → seal → open local review page → human approves exact packet hash → dry-run/live submit → monitor + Launch Kit. No store call before approval.

5. Secrets stay local: store API keys live in env file paths, are never written to the repo/SQLite/packet, and are redacted from errors. The sealed manifest hashes fonts + assets so the approval is tied to the bytes.

6. Harness-agnostic by design: plain stdio MCP. Works with Claude Code, Cursor, OpenCode, Codex, VS Code/Copilot, Claude Desktop, or any stdio client. No harness SDK. No hosted state.

7. Honest beta status: live store reads unverified until Tier 2, Play pre-submission state partly manual/recorded-only, fixture corpus is a regression contract not measured real-app quality, no external trial yet. It never predicts review outcomes.

8. Try it: `claude mcp add agentship -- npx -y agentship-mcp` or `npx -y -p agentship-mcp agentship-dogfood --app /your/app` for a first-pass report. Repo + docs: https://github.com/MohamedBenTaher/agent-ship-mcp — tell me what breaks or what's missing.

**Standalone tweets (alternates):**

- "Store submission is the last unpaid chore before launch. I built a free local MCP server that does the boring parts for RN/Flutter apps: localized metadata, store screenshots + Apple/Google creatives from real UI, preflight, approval-gated packet. No account. MIT. 0.6.1 on npm ↓" *(attach collage)*
- "New in AgentShip MCP 0.6: optional Chromium HTML renderer + `.panel` HTML export for store screenshots, Apple Creative Assets and the Play feature graphic. Default path stays deterministic Takumi (no browser). Examples from billy in the repo ↓" *(attach 4 slides)*

**Alt text:** use the collage/product header alt text above. Attach the 4 slide JPGs individually for higher resolution rather than one compressed grid when possible.

---

## Reddit

Check each subreddit's self-promotion rules first; if a sub bans launch posts, ask the mods or share in a weekly thread instead of posting cold.

### r/reactnative

**Title:** I built a free, local MCP server for React Native App Store / Play submission prep — screenshots, metadata, preflight, approval-gated submit

**Body:**

> I ship React Native apps and got tired of the last-mile store work: localized screenshots, metadata fields and limits, policy wording, review notes, and making sure nothing half-finished gets sent to App Store Connect or Play.
>
> I turned it into a local stdio MCP server: AgentShip MCP (MIT, no account, no hosted service). Point Claude Code/Cursor/OpenCode at your RN repo and it detects the project + tokens, drafts store metadata, renders screenshots and Apple Creative Assets/Play feature graphic from your real captures, runs preflight, seals a local packet with hashes, and opens a local review page. Submit is dry-run by default; a live write needs your API keys + an approval tied to the exact packet hash.
>
> The screenshot renderer has a deterministic default (Takumi, no browser) and an optional Chromium HTML backend + agent-authored panels for art-directed slides. README has the billy examples.
>
> Beta caveats: no external trial yet, live store reads aren't verified yet (Tier 2), Play pre-submission state is partly manual, and it never predicts review outcomes.
>
> Quick first pass without wiring the client: `npx -y -p agentship-mcp agentship-dogfood --app /path/to/app`. Repo: https://github.com/MohamedBenTaher/agent-ship-mcp
>
> I'm mostly looking for: is this solving a real pain for you, what's missing, and where do the checks get RN projects wrong? I'm happy to answer anything.

### r/FlutterDev

**Title:** I built a free local MCP server for Flutter App Store / Play submission prep (localized creatives, metadata, preflight, approval-gated submit)

**Body:** Same structure as above, first line: "Flutter apps too — detection reads `pubspec.yaml`, `l10n`/locale setup and font assets. I built AgentShip MCP to do the store last mile locally..." Mention Flutter fixtures and `fixtures/flutter-basic`, e2e runs both RN and Flutter fixtures, no account/MIT, honest beta caveats, same dogfood command and repo link. Ask Flutter devs what the detector gets wrong.

### r/SideProject

**Title:** Launching AgentShip MCP – free local tool that preps App Store and Play submissions

**Body:** Short founder story (indie dev, store submission chore, visual creatures need good screenshots, billy example), what it does in 4 bullets, beta limits in 2 lines, repo + npm links, ask for feedback. Attach collage / slides.

### Indie Hackers

**Title:** I built a free local MCP for App Store/Play submission prep — looking for beta feedback

**Body:** Longer founder post: why submission is the unpaid chore; why local/MIT/no account; why screenshots/creative renderer got focus (top charts convert on design); approval gate + dry-run safety; what is not measured yet; ask 5 min feedback / beta run reports; link repo + npm. End with specific question: "What would make you trust an agent with your store submission?"

### Individual comments / DMs (short)

> Hey — I built AgentShip MCP, a free local MCP server that preps React Native/Flutter apps for App Store + Play submission (localized screenshots/creatives from real UI, metadata, preflight, approval-gated submit). No account, MIT. If you're shipping soon I'd value a beta run report: https://github.com/MohamedBenTaher/agent-ship-mcp

Only send where relevant/asked; don't cold-DM spam.

---

## Product Hunt

- **Name:** AgentShip MCP
- **Tagline (<=60):** Free local MCP for App Store and Play submission prep
- **Description (short):** AgentShip MCP turns a React Native or Flutter app into a sealed, approval-gated store submission packet — localized metadata, store screenshots and Apple/Google creatives from your real UI, preflight checks, dry-run submit. Local stdio MCP. No account. Free and MIT.
- **Topics:** Developer Tools, Open Source, Artificial Intelligence, Productivity
- **Gallery order:** 1) collage/social preview, 2) 01-balances, 3) 02-ledger, 4) 03-split, 5) 04-add-expense, 6) product-page-header.jpg, 7) feature-graphic.png
- **First comment (maker):**

> Hi Product Hunt — I built AgentShip MCP because store submission is the last unpaid chore for indie devs. It runs locally as an MCP server for Claude Code/Cursor/OpenCode/Codex/any stdio client: detects your React Native or Flutter app, drafts localized metadata, renders screenshots + Apple Creative Assets + Play feature graphic from real captures, preflights policy/format issues, seals a hashed packet, and opens a local review page. Live submit only runs after you approve that exact hash and supply your own store API keys; dry-run is the default.
>
> The renderer defaults to Takumi (no browser, deterministic) with an optional Chromium HTML backend and agent-authored `.panel` HTML for art-directed slides across every store slot. The gallery images are from my app billy, using receipt/ledger shapes from its actual UI.
>
> Honest limits: public beta; live store reads unverified yet, Play pre-submission state partly manual, no external trial yet, review outcomes never predicted. Free/MIT, no account. I'd love feedback on what would make you trust it with a real release. Repo: https://github.com/MohamedBenTaher/agent-ship-mcp

---

## LinkedIn

> Store submission is the last unpaid chore before launch. I built AgentShip MCP — a free, local MCP server that preps React Native and Flutter apps for App Store and Google Play: localized metadata, store screenshots + Apple/Google creatives from the app's real UI, preflight checks, and an approval-gated submission packet. No account, no cloud, MIT. The optional HTML/Chromium renderer lets agents author art-directed store panels in the app's own design language; the default Takumi path is deterministic and browser-free. Beta caveats in the repo. Try it with `npx -y agentship-mcp` → https://github.com/MohamedBenTaher/agent-ship-mcp #devtools #opensource #reactnative #flutter #mcp *(attach collage or slides)*

---

## Dev.to / Hashnode technical article

**Title:** "We moved from Satori to Takumi, then added optional Chromium HTML panels for App Store screenshots"

**Outline (write from repo docs; don't overclaim):**
1. The problem: store screenshots must look designed, not generated; React Native/Flutter devs still hand-build them.
2. Why Takumi replaced satori/resvg: CSS coverage, speed, no browser; what stayed deterministic (golden hashes).
3. Where vector rendering hits a ceiling: depth shadows, bezels, full-bleed gradients, spill cards.
4. Optional Chromium backend + `.panel` HTML contract (`data-slot`, `data-locale`, `data-variant`, ratio checks, offline guard, optional browser path).
5. Art direction lesson: derive shapes from the app's own UI (receipts/ledger rows/stamps) instead of generic orbs/circles; keep callouts off hero UI; inspect PNGs; Apple safe areas.
6. Multi-slot coverage: screenshots + Apple Creative Assets (3840×1646 / 3840×2560) + Play feature graphic (1024×500).
7. Honest limits: Chromium raster jitter, optional dependency install, beta caveats.
8. CTA: repo, npm, dogfood command.

**Canonical links:** `https://github.com/MohamedBenTaher/agent-ship-mcp` and `https://www.npmjs.com/package/agentship-mcp`.

---

## Lobsters / Bluesky / Mastodon / Discord

**Lobsters title:** AgentShip MCP – local App Store and Play submission prep
**Tags:** `show`, `programming`, `ai` (check site rules; self-promo allowed for show)
**URL:** repo link.

**Bluesky / Mastodon (<=300 chars):**
> I built AgentShip MCP: a free, local MCP server for React Native/Flutter store submission prep — localized metadata, screenshots + Apple/Google creatives from real UI, preflight, approval-gated submit. No account, MIT. 0.6.1 on npm. https://github.com/MohamedBenTaher/agent-ship-mcp

**Discord / Slack community blurb:**
> Built a free local MCP server for RN/Flutter store submission prep (localized screenshots/creatives, metadata, preflight, approval-gated submit, no account/MIT). Would love feedback from anyone shipping soon: https://github.com/MohamedBenTaher/agent-ship-mcp — caveats: beta, live store reads not yet verified, review outcomes never predicted.

---

## Reply playbook

| Question | Answer |
| --- | --- |
| "Does it actually submit to the stores?" | Dry-run by default. Live submit runs only with your API credentials, a sealed packet, and a human approval recorded for that exact packet hash. Apple privacy nutrition labels / Play Data safety stay manual where APIs don't support them. |
| "Is it really free / what's the catch?" | MIT, local; no hosted queue, account, or telemetry. Store API keys are yours and stay in env paths. |
| "Does it use AI to make screenshots?" | No image generation is required. It renders from your real captures. Default is local deterministic Takumi; optional Chromium backend + agent-authored `.panel` HTML gives art direction. |
| "Will Apple/Google approve it?" | No promise. It checks limits/policy wording/preflight and keeps review outcomes unpredicted. |
| "Why an MCP server instead of a CLI/web app?" | Harness-agnostic; works in any stdio MCP client; no vendor lock-in. CLI dogfood pass included. No hosted state so switching harnesses keeps the same store. |
| "What about secrets?" | Keys come from env file paths; never written into repo/SQLite/packet; errors redact key material; sealed manifest hashes fonts/assets. |
| "Is it production-ready?" | Public beta 0.x; honest caveats in docs/VERIFICATION.md. No external trial yet; Tier 1/2 evidence issues open. |
| "Windows/Linux?" | Node >=22.13; Takumi ships native binaries for macOS/Linux/Windows; optional Chromium resolves system Chrome/Chromium/Edge or `AGENTSHIP_CHROMIUM_PATH`. CI runs on Ubuntu. |
| "Why receipt/ledger motifs in the demo?" | Those are billy's own UI primitives (cards, receipts, stamps, ledger rows), chosen over generic orbs/circles; guidance to agents says derive motifs from the app's UI. |

## Metrics and follow-up

- **Week 1 target:** 50+ install attempts/landing clicks if HN/PH land, 10+ conversations, 3 external users report a successful render, 1 external sealed packet.
- Track: GitHub stars/traffic, npm downloads (`npm view agentship-mcp` / npm downloads API), issues with template, comments; log exact user words.
- Reply within 24h; fix top friction first (ship 0.6.x, no new features until feedback).
- Kill/narrow signal: if interest is mostly screenshots, lead with the creative engine and narrow the pitch; if 15 conversations show nobody runs it on a real app, revisit.
