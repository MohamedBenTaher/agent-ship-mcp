# Launch pack for AgentShip MCP 0.6.1

Working copy for the public launch of the repo and npm package. Keep the beta caveats in longer posts. Background is in [ANNOUNCEMENT.md](ANNOUNCEMENT.md); dated release steps are in [SHIPPING-PLAN.md](SHIPPING-PLAN.md).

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
| Optional HTML renderer | needs Chrome/Chromium (or `AGENTSHIP_CHROMIUM_PATH` / `npx playwright install chromium`); the default Takumi renderer needs no browser |

## Launch log

- **2026-12-27, Reddit r/SideProject:** published at https://www.reddit.com/r/SideProject/comments/1yv0n24/agentship_mcp_free_local_app_store_and_play/ (u/Left_Owl_7401).
- **2026-12-27, Hacker News:** blocked. `Show HN:` posts redirect to https://news.ycombinator.com/showlim while HN limits Show HNs. A normal link post returned "Sorry, your account isn't able to submit this site." (`fnop=toonew`). No post was created. Wait until the pause lifts and the account is eligible. Do not try to get around it.
- **Subreddit rules:** r/reactnative bans self-promotion, and r/FlutterDev bans app promotion and low-effort posts. Do not post this launch there. r/SideProject fits and is live.

**What it is, in one breath:** AgentShip MCP is a local MCP server for React Native and Flutter apps. It drafts store copy, renders screenshots and Apple/Google creatives from real captures, runs preflight checks, and seals a submission packet. Nothing goes to a store until you approve the packet and add your own API keys.

**Beta caveats (keep these in long posts and release notes):**

- Live store reads are not verified until Tier 2. Recorded-read verification is tested.
- Play pre-submission state is partly manual and partly recorded-only.
- The fixture corpus is a regression contract. It does not measure real-app quality.
- No external trial has happened yet. The 1.0 bar is not met.
- It never predicts review outcomes.

## Assets

All tracked in the public repo:

| Asset | Path | Use |
| --- | --- | --- |
| 4-panel collage | `docs/assets/billy-html-panels.png` (1560x831) | README hero, X header, LinkedIn |
| Social/OG card | `docs/assets/social-preview-1200x630.png` | GitHub social preview, OG, Product Hunt thumbnail |
| Slides 01-04 | `docs/assets/launch/01-balances.jpg` to `04-add-expense.jpg` (900x1958) | X thread, Reddit, Product Hunt gallery |
| Play feature graphic | `docs/assets/launch/feature-graphic.png` (1024x500) | Product Hunt gallery, X |
| Apple product page header | `docs/assets/launch/product-page-header.jpg` (1600x686) | Reddit, Product Hunt gallery |
| Demo GIF | to record (20-30s: render, review pick, seal) | X, Product Hunt, README later |

**Alt text:**
- Collage: "Four store screenshot panels for the billy bill-splitting app on orange, dark, cream and yellow backgrounds. Each has a phone showing the real app, receipt-style tickets and ledger rows. Headlines read: Split bills, not friendships; Know exactly who to pay; Shares down to the cent; Add a bill in seconds."
- Product page header: "Wide dark banner with billy's orange receipt ticket, an iPhone screen and the headline Split bills, not friendships."

## Posting sequence

| When | Channel | Action |
| --- | --- | --- |
| Day 0 | npm + GitHub | Confirm `agentship-mcp@0.6.1` is live, tag and release `v0.6.1`, set the GitHub social preview to `docs/assets/social-preview-1200x630.png`, publish the MCP Registry record, run a fresh `npx` smoke |
| Day 1, 8-10am PT (Tue-Thu) | HN + X | Submit HN only once the account and Show HN pause allow it. Post the X thread and pin it. Stay around for replies. |
| Day 2 | Indie Hackers | Founder post. Skip r/reactnative and r/FlutterDev launch posts. |
| Day 3, 12:01am PT | Product Hunt + LinkedIn + Dev.to | Product Hunt launch with the gallery, LinkedIn post, technical article |
| Day 4+ | Lobsters, Bluesky, Mastodon, Discord/Slack | Share the technical write-up or short blurb. Reply to comments within a day. |

Don't drop the same link into five subreddits in an hour. Say you're the author. Never ask for upvotes.

---

## Hacker News

Status: blocked by the Show HN pause and by account eligibility (`toonew`). Keep this ready for when both clear.

**Title (70 chars):**

> Show HN: AgentShip MCP - free local App Store and Play submission prep

**URL:** https://github.com/MohamedBenTaher/agent-ship-mcp

**First comment:**

> I built this while shipping billy, my own React Native bill-splitting app. The app was finished before the store listing was. Four screens to capture, different sizes for iPhone, iPad and Play tablets, metadata fields with different limits on each store, review notes, privacy answers, and plenty of ways to send something unfinished to App Store Connect by mistake.
>
> AgentShip MCP runs locally over stdio. You point it at a React Native or Flutter repo and it reads the setup, drafts metadata per locale, renders screenshots plus Apple Creative Assets and the Play feature graphic from your captures, runs preflight checks, seals a local packet with hashes, and opens a review page. Submit is a dry run by default. A live call needs your own store keys and a recorded approval for that exact packet hash.
>
> The default renderer is Takumi. It needs no browser and gives the same bytes for the same inputs. There is also an optional Chromium path and a panelHtmlPath option where the agent writes a .panel HTML element for each slide. The billy examples in the README use receipt and ledger shapes from the app's own UI instead of generic blobs. The tradeoffs are in docs/CAPTURES.md.
>
> What it does not do yet: live store reads are not verified against real accounts, Play's pre-submission state is partly manual, the fixture corpus is a regression contract and not a quality score, and nobody outside my own apps has tried it. It never predicts review outcomes.
>
> I'd like HN's thoughts on the approval gate, and on where the preflight checks get real projects wrong. Issues and beta reports are welcome.

**HN notes:** Don't mention upvotes. Answer technical questions. If someone reports a false blocker, ask for the app fixture or repo shape and log it. If it does not take off, leave it alone. One submission.

---

## X / Twitter

**Main thread (each tweet is under 280 chars; attach images as noted):**

1. I spent more time on App Store screenshots and metadata than on the last feature of my own app. So I built AgentShip MCP: a local MCP server that handles that last stretch for React Native and Flutter apps. 0.6.1 is on npm. *(attach `docs/assets/launch/01-balances.jpg` or the collage)*

2. It reads your repo, drafts localized store metadata, renders screenshots plus Apple and Play creatives from real captures, runs preflight checks, and seals a local packet. Nothing hits a store until you approve the packet and add your own keys.

3. Screenshots took the most turns. Default renderer is Takumi: deterministic, no browser. Optional Chromium path lets an agent write .panel HTML per slide. Exports cover iPhone, iPad, Play phone/tablet, Apple Creative Assets and the feature graphic. *(attach the four slide JPGs or the collage)*

4. My app billy uses receipts, ledger rows and split bars in its UI, so I used those for the panels instead of gradient blobs. Every slide is made from real captures, local fonts and the app icon. *(attach `feature-graphic.png` and `product-page-header.jpg`)*

5. The approval gate is plain: the sealed manifest hashes fonts and assets, the review page shows that packet, and live submit checks that your approval matches its hash. Dry run is the default.

6. Keys stay in env file paths. They are not written to the repo, SQLite or packet, and errors redact them. Everything else lives under AGENTSHIP_HOME.

7. It is a plain stdio MCP server, so it works in Claude Code, Cursor, OpenCode, Codex, VS Code and Claude Desktop. No harness SDK, no hosted state. I built it for my app; the store work is dull for everyone, so I opened it up.

8. It is still 0.x. Live store reads are not verified yet, Play pre-submission is partly manual, and nobody outside my apps has tried it. I won't promise review outcomes. First pass on your app: `npx -y -p agentship-mcp agentship-dogfood --app /your/app`

9. Repo and docs: https://github.com/MohamedBenTaher/agent-ship-mcp. If you ship React Native or Flutter, tell me where the checks get your project wrong.

**Standalone tweets:**

- "App Store and Play submission is the part I keep putting off. I built a local MCP server that drafts the metadata, renders store screenshots and creatives from real captures, runs preflight checks and seals a packet for approval. MIT, no account. 0.6.1 on npm." *(attach collage)*
- "New in AgentShip MCP 0.6: an optional Chromium HTML renderer and agent-written .panel HTML for store slides, including Apple Creative Assets and the Play feature graphic. The default Takumi path still needs no browser and stays deterministic. Examples from billy are in the repo." *(attach four slides)*

**Alt text:** use the collage and product header alt text above. Attach the four slide JPGs separately when the thread has room.

---

## Reddit

Check rules per subreddit. r/reactnative bans self-promotion, and r/FlutterDev bans app promotion. Skip both for launch posts. A real technical write-up could work on r/FlutterDev later if it stands on its own.

### r/SideProject (published)

**Live URL:** https://www.reddit.com/r/SideProject/comments/1yv0n24/agentship_mcp_free_local_app_store_and_play/

**Title:** AgentShip MCP - Free local App Store and Play submission prep for RN and Flutter

**Body (updated version):**

> I'm building billy, a bill-splitting app for trips and roommates. The app worked fine. The store listing was another story: four screens to capture, copy for each locale, screenshot sizes for iPhone, iPad and Play tablets, review notes, privacy answers. I kept putting it off.
>
> I built AgentShip MCP to get through that part. It's a local stdio MCP server for React Native and Flutter repos (MIT, no account, no hosted service). Connect it to Claude Code, Cursor, OpenCode, Codex or any MCP client and it reads the project, drafts store metadata, renders screenshots and creatives from your real captures, runs preflight checks, and writes a local review page before anything goes to a store.
>
> A few details:
>
> - Screenshots and creatives render locally. The default renderer is Takumi and needs no browser. There is an optional Chromium path, and an agent can write a .panel HTML file per slide if you want more art direction.
> - The billy images in the repo use receipt and ledger shapes from the app itself, not generic gradient shapes.
> - Submit runs as a dry run by default. A live submit needs your own App Store Connect or Play keys and an approval tied to the sealed packet hash.
>
> What it does not have yet: live store reads are not verified against real accounts, Play's pre-submission flow is partly manual, and this is the first time anyone outside my own apps will use it. It does not predict review outcomes.
>
> If you want to try it on an app first:
>
> `npx -y -p agentship-mcp agentship-dogfood --app /path/to/app`
>
> Repo: https://github.com/MohamedBenTaher/agent-ship-mcp
> npm: https://www.npmjs.com/package/agentship-mcp
> Release: https://github.com/MohamedBenTaher/agent-ship-mcp/releases/tag/v0.6.1
>
> If you ship a React Native or Flutter app, I'd like to know what's missing and where the checks get your project wrong.

### r/FlutterDev and r/reactnative

Do not post the launch copy. Both subreddits restrict promotion. If a real technical article gets written later (see Dev.to outline), it can be shared on r/FlutterDev if it fits the rules.

### Indie Hackers

**Title:** I built a local tool for the App Store submission chores I kept avoiding

**Body:**

> I shipped billy, a bill-splitting app, then left the store listing half done for days. The screenshots alone meant four captures, copy at two sizes, an iPad set, a Play feature graphic, and metadata fields with different limits on each store.
>
> I turned the process into a local MCP server called AgentShip MCP. It reads a React Native or Flutter repo, drafts metadata, renders the screenshots and store creatives from real captures, runs preflight checks, and seals a packet that stays local until I approve it.
>
> It is free and MIT because the annoying part is the same for every small app. No account, no hosted queue. Keys stay on your machine.
>
> What I'm unsure about: whether people trust an agent enough to let it prepare store assets, and what would make that feel safe. The approval page and dry-run submit are my first pass at it. Live store reads are not verified yet, and Play's pre-submission state is still partly manual.
>
> If you're shipping soon, I'd take a beta run report or a blunt reaction. Repo: https://github.com/MohamedBenTaher/agent-ship-mcp

### Individual comments and DMs

> I made AgentShip MCP, a local MCP server that handles the store-listing chores for React Native and Flutter apps: metadata, screenshots and creatives from real captures, preflight checks, and a packet you approve before submit. MIT, no account. It's a beta and live store reads are not verified yet. If you're shipping soon I'd value a beta run report: https://github.com/MohamedBenTaher/agent-ship-mcp

Only send this where someone asked or it fits the thread. No cold DM sprees.

---

## Product Hunt

- **Name:** AgentShip MCP
- **Tagline (50 chars):** A local MCP server for the store submission chores
- **Short description:** AgentShip MCP reads a React Native or Flutter repo, drafts localized store metadata, renders screenshots and Apple/Play creatives from real captures, runs preflight checks, and seals a local packet. Nothing submits until you approve it. No account, MIT.
- **Topics:** Developer Tools, Open Source, Artificial Intelligence, Productivity
- **Gallery order:** 1) collage or social preview, 2) 01-balances, 3) 02-ledger, 4) 03-split, 5) 04-add-expense, 6) product-page-header.jpg, 7) feature-graphic.png
- **First comment (maker):**

> Hi Product Hunt. I built this after sinking too many evenings into the App Store listing for my own bill-splitting app. AgentShip MCP runs locally and talks to any stdio MCP client: Claude Code, Cursor, OpenCode, Codex, Claude Desktop. It reads the repo, drafts store copy, renders screenshots plus Apple Creative Assets and the Play feature graphic from real captures, checks limits and policy wording, and seals a packet you can review locally before sending anything to Apple or Google.
>
> The renderer defaults to Takumi, which needs no browser and gives the same bytes for the same inputs. If you want more art direction, there is an optional Chromium path and agent-written .panel HTML for each slide across every store slot. The gallery is from billy, my app, using receipt and ledger shapes from its own UI.
>
> It is a beta. Live store reads are not verified yet, Play's pre-submission state is partly manual, and I have not had outside users yet. It does not predict whether a review will pass. Free and MIT, no account. If you ship mobile apps, I'd like feedback on what would make you trust it for a real release. Repo: https://github.com/MohamedBenTaher/agent-ship-mcp

---

## LinkedIn

> I finally finished the App Store listing for billy, my React Native bill-splitting app. The code was ready long before the listing was. Screenshots for four screens, iPad and Play tablet sizes, copy for each locale, review notes. None of it was hard. It was just slow.
>
> I turned that process into AgentShip MCP, a local MCP server for React Native and Flutter apps. It drafts localized metadata, renders store screenshots, Apple Creative Assets and the Play feature graphic from real captures, runs preflight checks, and seals a local packet. Nothing is submitted until you approve that exact packet and add your own store API keys.
>
> One part I enjoyed: an agent can write a small HTML panel for each slide, using shapes from the app itself. billy uses receipts, ledger rows and split bars. The default renderer still runs without a browser and stays deterministic. It is MIT and free, no account. Repo: https://github.com/MohamedBenTaher/agent-ship-mcp

---

## Dev.to / Hashnode article

**Title:** Replacing Satori with Takumi, then adding an HTML panel path for store screenshots

**Outline:**
1. Start with what broke. Satori's CSS subset could not do the depth I wanted for device frames, shadows and full-bleed gradients.
2. Why I moved to Takumi. Native Rust renderer, no browser, fast, still deterministic enough to hash golden tests. Short notes on the adapter from Satori-style nodes.
3. Where vector rendering still hits a wall. Layered shadows, cropped device corners, cards that spill past the phone edge.
4. The optional Chromium path and why it stays optional. Install weight, offline guard, the .panel contract, per-slot export, Apple safe areas. Show the panelHtmlPath shape and one small panel example.
5. What I got wrong about art direction. I gave the first panels gradient orbs and circles. Billy's own UI is cards, receipts, ledger rows and stamps. Once the panels used those pieces, they looked like the app. Also: keep callouts off the hero UI, and actually look at the exported PNGs.
6. Determinism. Chromium differed by one pixel value between runs; the vector path stays byte-stable. How the packet records the rendered hash.
7. What I would test next, plus links to repo, npm and the panel HTML.

**Links:** https://github.com/MohamedBenTaher/agent-ship-mcp and https://www.npmjs.com/package/agentship-mcp

---

## Lobsters, Bluesky, Mastodon, Discord

**Lobsters title:** AgentShip MCP - local App Store and Play submission prep
**Tags:** `show`, `programming`, `ai` (check site rules before posting)
**URL:** repo link.

**Bluesky / Mastodon:**

> AgentShip MCP: a local MCP server for React Native and Flutter store-listing prep. Metadata, screenshots and creatives from real captures, preflight checks, a sealed packet you approve. MIT, no account. 0.6.1 on npm. https://github.com/MohamedBenTaher/agent-ship-mcp

**Discord / Slack:**

> I made AgentShip MCP, a local MCP server that handles the store-listing chores for React Native and Flutter apps: metadata, screenshots and creatives from real captures, preflight checks, and a sealed packet you approve before submit. MIT, no account. It's a beta and live store reads are not verified yet. Would value feedback if you're shipping soon: https://github.com/MohamedBenTaher/agent-ship-mcp

---

## Reply playbook

| Question | Answer |
| --- | --- |
| Does it actually submit to the stores? | Dry run by default. A live submit needs your API credentials, a sealed packet, and an approval recorded for that packet hash. Apple privacy labels and Play Data safety stay manual where the APIs do not support them. |
| Is it really free? | MIT and local. No hosted queue, account or telemetry. Your store keys stay on your machine. |
| Does it use AI to make screenshots? | No image generation. It renders from your captures. The default path is local Takumi; the optional Chromium path and agent-written .panel HTML are for art direction. |
| Will Apple or Google approve it? | I can't promise that. It checks limits, policy wording and preflight rules. Review outcomes are not predicted. |
| Why an MCP server instead of a CLI or web app? | A plain stdio MCP server works in any MCP client and keeps state local. There is also a CLI dogfood pass. Switching clients keeps the same store. |
| What about secrets? | Keys come from env file paths. They are not written to the repo, SQLite or the packet. Errors redact key material. Sealed manifests hash fonts and assets. |
| Is it production ready? | Public 0.x beta. The caveats are in docs/VERIFICATION.md. There has been no external trial yet; the Tier 1 and Tier 2 evidence issues are open. |
| Windows and Linux? | Node >= 22.13. Takumi ships native binaries for macOS, Linux and Windows. The optional Chromium path finds system Chrome, Chromium or Edge, or use AGENTSHIP_CHROMIUM_PATH. CI runs on Ubuntu. |
| Why receipts and ledger rows in the demo? | Those are pieces from billy's own UI. The guidance tells agents to pull motifs from the app instead of adding generic circles and orbs. |

## Metrics and follow-up

- Week 1 target: 50+ install attempts or landing clicks if the launch lands, 10+ conversations, 3 outside users reporting a successful render, 1 outside sealed packet.
- Track GitHub stars and traffic, npm downloads, issues and comments. Write down what people actually say, not a summary.
- Reply within a day. Fix the top friction first and ship 0.6.x before adding features.
- If people only care about screenshots, lead with the creative renderer in the next round. If 15 conversations show nobody runs it on a real app, rethink the approach.
