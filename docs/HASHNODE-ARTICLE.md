Title: Replacing Satori with Takumi, then adding an HTML panel path for store screenshots

Subtitle: Two renderers in one local MCP server: a deterministic default, and an opt-in browser path for slides that need real art direction.

Tags: reactnative, flutter, opensource, mcp, design, screenshots

Canonical repo: https://github.com/MohamedBenTaher/agent-ship-mcp

---

Earlier this month I was getting billy, my React Native bill-splitting app, ready for the App Store. The code was ready long before the listing was. Four screens needed clean shots, the copy had to work at iPhone and iPad sizes, and Google Play wanted its own feature graphic.

I already had a renderer for store assets inside AgentShip MCP, the local stdio MCP server I use to prepare submission packets. The output was fine. That was the problem. Every slide had the same shape: a gradient, one headline, a phone floating in the middle. It looked like every other auto-generated screenshot set, which is a bad thing to look like on a store page full of hand-made creatives.

Two changes fixed that. First I replaced Satori and resvg with Takumi as the default renderer. Then I added an optional Chromium backend where an agent can write the panels in HTML and CSS. The first change made the default faster to work with and still browser-free. The second gave me a way to make slides that looked like billy instead of a template.

## What was wrong with the first renderer

AgentShip started with Satori laying out the slide as SVG, resvg converting that to PNG, and sharp flattening it to the final store dimensions. That stack is small, local and easy to reproduce. It is a good place to start if you want deterministic output and no browser.

It also ran out of room fast. Satori covers a subset of CSS. Shadows, filters, layered backgrounds and anything close to a real page layout hit the edge quickly. At one point a box-shadow filter made resvg panic, so I painted the shadow as a separate raster layer in sharp outside the layout tree. Every new visual idea turned into more compositing code.

For simple store slides that was workable. For screenshots that needed depth, cropped device corners, stacked cards or receipt-style edges, I was writing a tiny design tool by hand.

## Moving the default path to Takumi

Takumi is a native Rust renderer with Node bindings. It takes a node tree with explicit container, text and image nodes and renders it to PNG without a headless browser. The package is @takumi-rs/core (2.23.2 when I switched), with prebuilt binaries for macOS, Linux and Windows.

My existing trees were shaped like Satori nodes: type, props, style and children. So the migration was a small adapter rather than a rewrite. `toTakumiNode` walks the tree, turns image nodes into images, text children into text nodes and everything else into containers:

```ts
export function toTakumiNode(node: SatoriNode): TakumiNode {
  const props = node.props as Record<string, unknown>;
  const style = (props.style ?? {}) as Record<string, unknown>;

  if (node.type === 'img') {
    return {
      type: 'image',
      src: String(props.src ?? ''),
      width: typeof props.width === 'number' ? props.width : undefined,
      height: typeof props.height === 'number' ? props.height : undefined,
      style: style as never,
    };
  }

  const raw = props.children;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const children: TakumiNode[] = [];
  for (const child of list) {
    if (typeof child === 'string' || typeof child === 'number') {
      const text = String(child);
      if (text.length > 0) children.push({ type: 'text', text });
    } else if (child && typeof child === 'object') {
      children.push(toTakumiNode(child as SatoriNode));
    }
  }

  return { type: 'container', style: style as never, children };
}
```

Fonts are still registered per render from the project's own files. The renderer never downloads a font or calls a service. The packet manifest changed from recording sharp, satori and resvg versions to sharp and takumi. The Satori and resvg dependencies came out of the package.

I regenerated the golden screenshot hashes after the switch. Rasterisation differs between native platforms, so the test file stores hashes per platform: one set for darwin-arm64 and one for linux-x64. CI runs the suite on Linux; I run it locally on macOS arm64. Rendering the same inputs twice on the same platform gives the same bytes. That still matters for the default path.

One thing I deliberately did not do was keep both layout engines alive in the default path. A fallback renderer sounds safe until you have two sets of layout bugs and two visual baselines. Takumi became the default and the vector trees moved with it.

## Where Takumi still wasn't the right tool

Then I worked on billy's full listing: four iPhone slides, four iPad slides, four Play phone slides, tablet sets, Apple Creative Assets and the Play feature graphic. I wanted the slides to use billy's own visual pieces: receipt edges, ledger rows, dotted leaders, stamp badges, split bars and cards stacked behind the phone, the way the app stacks expenses.

I could have built those in the Takumi tree and painted the rest as sharp layers. I have done that before. It would have meant more one-off layout code for shapes and shadows that CSS already knows how to draw.

Agents, including the ones using AgentShip, are good at writing HTML and CSS. A single HTML file with a stylesheet can describe layered gradients, a serrated edge, a rotated card and a phone frame clipped at the bottom. So I added a second backend next to the vector path and made it opt-in:

- `backend: "html"` composes a self-contained HTML document for a slide, embeds the fonts and capture as data URIs, and screenshots it with headless Chromium.
- `panelHtmlPath` goes one step further. The agent writes the HTML and CSS for every panel, and AgentShip exports the panels into the exact store slots.

The HTML path uses playwright-core as an optional dependency. playwright-core does not download a browser by itself. AgentShip looks for a cached Playwright Chromium, a system Chrome, Chromium or Edge, or a binary set through AGENTSHIP_CHROMIUM_PATH. If none exist, the error tells you to install Chrome or run npx playwright install chromium. The default Takumi path still needs none of that, and the install stays without a browser unless someone opts in.

## Letting an agent author the panels

A panel file is one HTML document with a `.panel` element per slide. A minimal one looks like this:

```html
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    @font-face {
      font-family: "Instrument Sans";
      src: url("../assets/fonts/InstrumentSans-Bold.ttf");
      font-weight: 700;
    }
    .panel {
      position: relative;
      width: 402px;
      height: 874px;
      overflow: hidden;
      background: linear-gradient(160deg, #f58445, #c44618);
    }
    .panel h1 {
      position: absolute;
      left: 26px;
      top: 120px;
      width: 350px;
      margin: 0;
      font-family: "Instrument Sans", sans-serif;
      font-size: 42px;
      line-height: 1.05;
    }
    .phone {
      position: absolute;
      left: 29px;
      bottom: -14px;
      width: 344px;
    }
  </style>
</head>
<body>
  <div class="panel" data-slot="apple.iphone" data-locale="en-US" data-capture="01-balances">
    <h1>Split bills, <em>not</em><br>friendships</h1>
    <img class="phone" src="../01-balances.png" alt="">
  </div>
</body>
</html>
```

The data attributes tell the exporter where the panel belongs:

- `data-slot` is the store slot. Apple iPhone and iPad, Play phone, tablet 7 and tablet 10, plus optional Apple Creative Assets and the Play feature graphic.
- `data-locale` defaults to the project's primary locale.
- `data-capture` is optional and gets recorded on the exported asset.
- Creative slots also take `data-variant="a"` or `"b"`, and `data-label` for the review badge. If variants are left off, the first panel for a slot becomes A and the second becomes B. More than two panels for the same slot and locale is a warning; the extra one is skipped.

The exporter measures each panel's CSS box and picks a device scale factor so the screenshot lands on the real store size. The 402x874 panel above is exactly 1/3 of 1206x2622, so it renders at scale factor 3. The screenshot is then flattened to opaque RGB PNG, run through sharp to guarantee the exact pixel dimensions, and written to the work directory. Local relative fonts and captures are allowed. HTTP, HTTPS and WebSocket requests are aborted and reported as a warning, so the panel cannot quietly pull a font from a CDN. If a panel's aspect ratio drifts more than 0.5% from the slot, the exporter warns and centre-crops to fit.

Here are the slot sizes it supports:

| Slot | Output |
| --- | --- |
| `apple.iphone` | 1206x2622 |
| `apple.ipad` | 2064x2752 |
| `play.phone` | 1080x1920 |
| `play.tablet7` | 1200x1920 |
| `play.tablet10` | 1600x2560 |
| `apple.product_page_header` | 3840x1646 |
| `apple.search_results` | 3840x2560 |
| `play.feature_graphic` | 1024x500 |

The Apple Creative Assets have safe areas. The product page header's safe area is 1646x661 at (1097, 493) inside the 3840x1646 canvas. Search results use 2168x1030 at (836, 765) inside 3840x2560. I designed the billy panels at half and quarter scale so the safe boxes map cleanly to CSS pixels, then kept the logo, headline, ticket and phone inside those boxes. The decorative grid and receipt shapes can bleed outside.

The MCP call is small:

```json
{
  "stores": ["apple", "google"],
  "panelHtmlPath": "agentship/appscreenshots/aso/panels.html",
  "locales": ["en-US"]
}
```

Overrides are optional. If the HTML file only has screenshot panels, the existing Apple Creative Assets and feature graphic stay in place. If it includes creative panels, they replace those variants and clear stale picks from the review page. A panel for a store you did not ask for is ignored, so one file can hold both Apple and Play panels. `render_feature_graphic` accepts the same `panelHtmlPath` option if you only want to export the 1024x500 graphic.

## What I got wrong about art direction

My first set of HTML panels was worse than the template. I used the same visual language I had seen in a thousand generated landing pages: big soft gradient orbs, outlined rings, dots, pill-shaped chips with a glowing dot. It looked smooth and completely forgettable.

billy does not look like that. Its interface is cards with rounded corners, receipt-like tiles, dotted ledger rows, rectangular stamps such as OWES YOU and EQUAL, and colored split bars. So I rebuilt the panels from those pieces:

- a serrated strip at the top of each slide, like a torn receipt
- thin ledger rules and margin lines across the background
- colored split cards peeking out behind the phone
- rectangular tickets with dashed rules, dotted leaders and stamp badges
- four paper-and-ink themes pulled from the app's palette: vermilion, dark ink, cream and yellow

Then I rendered the slides and looked at the PNGs. The first pass had real layout bugs. On iPad, the phone covered the subhead. A tag on slide three was clipped at the right edge. A receipt on slide four sat on top of the amount field. None of those would show up in a unit test, and all of them are obvious once you look at the image.

I wrote those lessons into the tool descriptions so the next agent does not need my weekend. The short version: pull shapes and materials from the app's own UI, not from generic decorative blobs; keep callouts off status bars, screen titles, key amounts and buttons; and inspect the rendered PNGs before sealing anything. The guidance lives next to the schema for `render_screenshots` and `render_feature_graphic`, so it reaches the agent when it decides what to draw.

## Determinism, and what the packet records

The default Takumi path stays byte-stable for the same inputs on the same platform, and its golden tests run on macOS and Linux in CI. The Chromium paths are different.

HTML rendering depends on the browser version, the font rasteriser and the operating system's font stack. In my tests the same panel differed by one channel value on a single pixel between two Chromium runs. That is small, but it is not byte-identical. So the Chromium output is not part of the golden hash test. Instead, every rendered PNG is hashed into the sealed packet, and a human review decision is tied to the packet's content hash. If an asset changes, the approval no longer matches. If you need the strict golden hashes, use the vector path. If you want the HTML panels, the packet still records exactly which bytes were rendered.

That tradeoff is the main reason Chromium is not the default. A browser is a large dependency, and a browser's rendering can move under you when the version changes. Keeping it opt-in means people who only need clean deterministic slides never have to install a browser or deal with browser version drift.

## How to try it

AgentShip MCP is MIT and runs locally over stdio. No account, no hosted queue.

```bash
claude mcp add agentship -- npx -y agentship-mcp
```

Any other MCP client can use the same command and args. To get a first-pass report on an app without wiring a client:

```bash
npx -y -p agentship-mcp agentship-dogfood --app /path/to/app
```

It is still a 0.x beta. Live store reads are not verified against real accounts yet, Play's pre-submission state is partly manual, the fixture corpus is a regression contract and not a quality score, and nobody outside my own apps has used it yet. It never predicts whether a store will approve a submission.

If you ship React Native or Flutter apps, I would like to know where the preflight checks get your project wrong, and whether HTML panels hold up on a UI that looks nothing like billy. A maps app or a photo editor would be a much better stress test than receipts.

- Repo: https://github.com/MohamedBenTaher/agent-ship-mcp
- npm: https://www.npmjs.com/package/agentship-mcp
- Panel contract and safe areas: https://github.com/MohamedBenTaher/agent-ship-mcp/blob/main/docs/CAPTURES.md
- Release notes: https://github.com/MohamedBenTaher/agent-ship-mcp/releases/tag/v0.6.1
