# Capture providers

The renderer draws store screenshots from **captures** (real images of your app). It never launches a simulator or invents UI. Two providers bring captures in, both configured in `agentship.project.json` under `captures`. A configured provider is executed by the `capture_screenshots` tool and by `npm run dogfood -- --capture`.

## Directory provider

You screenshot the running app yourself (simulator, emulator, device) and drop the images in a folder:

```json
{
  "captures": { "provider": "directory", "directory": "screenshots" }
}
```

`capture_screenshots` scans the folder (recursively, up to two levels), reads PNG/JPEG dimensions, hashes each file, and stores the set. If `captures` is absent, common folders are auto-detected: `screenshots/`, `assets/screenshots/`, `design/screenshots/`, `fastlane/screenshots/`, `docs/screenshots/`, `artifacts/screenshots/`.

## Command provider

A shell command runs in the app root. It must write PNG/JPEG files into `$AGENTSHIP_CAPTURE_OUT`; the tool reads that directory afterwards. The command comes only from your `agentship.project.json`; it is printed back and its output is recorded as a finding. The default timeout is 10 minutes.

```json
{
  "captures": {
    "provider": "command",
    "command": "bash scripts/capture-store-shots.sh",
    "timeoutMs": 600000,
    "device": "iPhone 15"
  }
}
```

Environment available to the command: `AGENTSHIP_CAPTURE_OUT`, `AGENTSHIP_PROJECT_ROOT`, `AGENTSHIP_CAPTURE_DEVICE`.

### Maestro (React Native / Expo)

Keep your flows, add a capture flow that calls `takeScreenshot`, then have the command collect those files:

```yaml
# .maestro/capture.yaml
appId: com.example.app
---
- launchApp
- takeScreenshot: home
- tapOn: "Saved"
- takeScreenshot: saved
```

```json
{
  "captures": {
    "provider": "command",
    "command": "maestro test .maestro/capture.yaml && cp .maestro/screenshots/*.png \"$AGENTSHIP_CAPTURE_OUT/\" 2>/dev/null || cp screenshots/*.png \"$AGENTSHIP_CAPTURE_OUT/\""
  }
}
```

Check where your Maestro version writes `takeScreenshot` output (the path changed across releases) and adjust the `cp` source. The agent does not guess your app ids or navigation; you write the flow.

### Flutter

`integration_test` can take screenshots through `IntegrationTestWidgetsFlutterBinding.takeScreenshot`, saved by a driver. Sketch:

```dart
// integration_test/capture_test.dart
final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
testWidgets('capture store shots', (tester) async {
  await tester.pumpWidget(const MyApp());
  await tester.pumpAndSettle();
  await binding.takeScreenshot('home');
});
```

```dart
// test_driver/integration_test.dart
import 'dart:io';
import 'package:integration_test/integration_test_driver.dart';
Future<void> main() => integrationDriver(
  onScreenshot: (name, bytes, [args]) async {
    final dir = Platform.environment['AGENTSHIP_CAPTURE_OUT']!;
    await File('$dir/$name.png').writeAsBytes(bytes);
    return true;
  },
);
```

```json
{
  "captures": {
    "provider": "command",
    "command": "flutter drive --driver=test_driver/integration_test.dart --target=integration_test/capture_test.dart -d \"$AGENTSHIP_CAPTURE_DEVICE\""
  }
}
```

Golden tests (`flutter test --update-goldens`) are not app captures; they render widgets, not the store UI, so do not point the provider at goldens.

### Detox and other E2E frameworks

Any command works if it saves images into `$AGENTSHIP_CAPTURE_OUT`. For Detox, call `await device.takeScreenshot('home')` in a test and copy the artifacts:

```json
{
  "captures": {
    "provider": "command",
    "command": "detox test -c ios.sim.debug && cp artifacts/*.png \"$AGENTSHIP_CAPTURE_OUT/\""
  }
}
```

## Prompt-driven flow generation

Instead of hand-writing the flow, ask the client agent to generate it from a prompt, then fill the TODOs and run the provider:

```text
generate_capture_flow
  prompt: "home list, then the saved tab, then settings"
  provider: maestro | flutter | detox
```

This writes the scaffold with the correct `$AGENTSHIP_CAPTURE_OUT` wiring, keeps one `takeScreenshot` per screen, and returns the exact run command plus the `captures` config to add to `agentship.project.json`. For Flutter it writes both the `integration_test` and the `test_driver` driver; for Maestro it writes a `.maestro/agentship-capture.yaml`; for Detox an `e2e/agentship-capture.e2e.js`. The prompt is embedded as a comment so the agent can expand it into concrete taps. Without an MCP client, run the same generator from a terminal inside the MCP checkout:

```bash
npm run capture:flow -- --prompt "home list, then settings" --provider maestro --app /path/to/app
```

The generator only **writes** the flow file — no screenshots exist yet. To produce them, run the flow (the provider command does this), with a booted simulator and the app installed:

```bash
# manual equivalent (set AGENTSHIP_CAPTURE_OUT to a writable dir first)
maestro test .maestro/agentship-capture.yaml --debug-output "$AGENTSHIP_CAPTURE_OUT/artifacts"
```

or, end to end: `capture_screenshots` (MCP) / `npm run dogfood -- --capture`, which executes the configured command and copies the PNGs into `$AGENTSHIP_CAPTURE_OUT`. Then `render_screenshots` turns them into store-sized assets.

## After capture

```bash
# from the app repo
sh /path/to/agent-ship-mcp/scripts/dogfood.sh --capture
```

Then in the MCP client:

1. `capture_screenshots` (runs the provider, stores the set)
2. `render_screenshots` with no captures/captions — it uses the stored set and captions from the project identity
3. `render_feature_graphic` with no locale/headline — same defaults

Pass `captures` explicitly when you want a different subset or custom captions. The tool never deletes your files; it stores paths and hashes.
## Languages: resources for every covered locale

`detect_project` collects the app's locales from `agentship.project.json`, Expo `locales`, Flutter `.arb` files, iOS `.lproj` folders and Android `values-*` folders (defaulting to `en-US` with a `locale.defaulted` warning when none are found). Resources are then generated per covered locale:

1. **Capture per locale (recommended).** Name files or folders with the locale so captures are stamped correctly: `screenshots/fr-FR/home.png`, `screenshots/home.fr-FR.png` or `home_fr-FR.png` all work, for both the directory and command providers. Capture the UI in that language — the renderer never launches a simulator itself, so per-locale UI captures come from your flow (set the simulator language before each run).
2. **Render with `locales`.** Call `render_screenshots` with `locales: ["en-US", "fr-FR"]` plus a translated caption per locale. Each locale uses its own captures when present; otherwise the primary-language capture is reused with the translated overlay only. A locale with neither a capture nor a caption is skipped with an `asset.locale.skipped` warning — the primary language is never published under another locale tag silently.
3. **Feature graphic per locale.** Call `render_feature_graphic` with `locales` and one translated `captions` entry per locale to get one `play.feature_graphic` asset per language.
4. **Preflight coverage.** `asset.locale.missing` warns when a targeted store has screenshots for some packet locales but not others.

Listing/metadata copy follows the same rule: `build_metadata` drafts per requested locale from that locale's own project text when present; other locales stay ungrounded until source text or a confirmed translation exists (`locale.draft_translation`).

## Design direction from external design tools

The renderer is deterministic and offline: it cannot call a design MCP or skill at render time, and re-running a packet must produce the same bytes. Use tools such as Doop/canvas design MCPs or design skills (e.g. Hallmark-style landing-page critique) **agent-side** to art-direct a project — palette, motif, caption voice, category — and encode the decisions into design tokens (`agentship.tokens.json`), the project category/description, and authored captions. The built-in category presets (finance, travel, productivity, health, food, education, games, utility) then apply that direction consistently to screenshots and Apple Creative Assets.

## iOS App Store asset best practices

Generation tools (`map_app_screens`, `generate_capture_flow`, `capture_screenshots`, `render_screenshots`, and `render_feature_graphic`) embed Apple's [App Store Asset Best Practices](https://developer.apple.com/app-store/asset-best-practices/) into their agent guidance and caption checks:

1. **Focus on the core experience (App Review 2.3 Accurate Metadata).** Every screenshot must depict the real app or game in use and relate directly to its functionality so people know what to expect before downloading. Never spend an entire slide on general accolades or a bare call to action.
2. **Keep assets evergreen and compliant.** Do not include specific pricing, discounts, website URLs, copyright symbols (`©`), unverifiable claims or awards, logos or references to other platforms or marketplaces (Google Play, Android), or Apple-designated recognitions (*Editor's Choice*, *App of the Day*, *Game of the Day*, *Apple Design Award*). `render_screenshots` and `preflight` flag these in captions as `metadata.policy_wording`.
3. **Design with all customers in mind (4+ asset rating & localization).** Every asset displayed on the App Store must meet a **4+ age rating** — even if the app itself is rated higher — with no explicit, gory, profane, illegal-drug, self-harm, hate, or weapon-aimed-at-viewer imagery. Use inclusive imagery for a global audience and localize overlay text and captures for every language the app supports.
4. **Win Search results and the product page.** Up to 10 screenshots are allowed per device class, and the first 1–3 appear directly in App Store Search results when no custom search result creative asset is supplied. State the obvious on the opening slides so the app's purpose is clear at a glance, lead with your strongest features, and sequence slides into a cohesive beginning–middle–end story of firsthand UI in use.
5. **Intentional text, legibility, safe area, and cohesive system.** Use a short phrase (2–5 word headline with one `*emphasized*` word, plus a concrete subhead of at most 7 words) that enhances the visual rather than merely describing it. Keep the focal point inside the center safe area so nothing clips across device sizes (iPhone Dynamic Island, iPad 13", and upcoming iPhone Duo), and keep color palette, typography, iconography, and tone cohesive across the 1024×1024 App Store icon and all screenshots.

## Apple Creative Assets

For iOS targets, `render_screenshots` also generates the two Creative Assets that appear across App Store product pages, Search results, and featuring in iOS 27 / iPadOS 27 and later:

- `apple.product_page_header`: **3840×1646**, 21:9, PNG. The safe area is **1646×661** at `(1097, 493)`.
- `apple.search_results`: **3840×2560**, 3:2, PNG (Apple accepts 1920×1280 to 3840×2560). The safe area is **2168×1030** at `(836, 765)`.

Each placement is rendered in **two variants**: `a` uses the category preset layout, `b` uses the alternate grammar (split ↔ stacked). Variants are labelled in the review page (`Variant A · split · ledger`); pick one with `record_creative_pick`, then re-seal — the pick is recorded in the packet as `creativePicks` and the Launch Kit exports only the picked images. Default pick is `a`.

Both reuse the first authored caption and first UI capture per locale. The brand lockup, benefit headline, `*highlighted*` word, subhead, and device are all placed **inside the safe area**; decorative background art may extend into the auxiliary area. Apple's [Creative Assets specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications) are recorded in `docs/requirements/snapshot.yaml`. Use the product page preview in App Store Connect to confirm the result before submitting.

## Premium HTML backend

`render_screenshots` and `render_feature_graphic` accept `backend: "html"`. The default (`vector`) composes with Takumi and sharp: fast, local, byte-reproducible, no browser. The HTML backend writes the slide as a self-contained HTML/CSS document (fonts and capture embedded as data URIs) and screenshots it in headless Chromium, so it can use full CSS: layered gradients, device bezel, depth shadows, clipped callout chips, and accent-highlighted headline words. It is the way to get aso-shots-style store creatives without leaving AgentShip.

Requirements:

- `playwright-core` is an optional dependency and ships with `npm install`. It does not download a browser.
- A Chrome/Chromium binary is needed. AgentShip discovers Playwright's cached browsers, system Chrome, Chromium, and Edge; set `AGENTSHIP_CHROMIUM_PATH` to use another binary. `npx playwright install chromium` installs one if none is present.
- Chromium rendering is stable for the same browser and OS, and the rendered PNG hash is recorded in the packet; it is not guaranteed byte-identical across browser versions or platforms. Use the default vector backend when you need committed golden hashes, and keep `backend: "html"` for hero sets you review visually.
- Apple Creative Assets (`apple.product_page_header`, `apple.search_results`) and the HTML backend currently render through the vector path; only store screenshots and the Play feature graphic switch with `backend`.

### Agent-authored panels (`panelHtmlPath`)

For art-directed slides — aso-shots style DNA, spill cards, hand-built compositions — pass `panelHtmlPath` to `render_screenshots` instead of `backend: "html"`. The file lives in the app repo (path relative to the project root) and declares one `.panel` element per slide:

```html
<div class="panel" data-slot="apple.iphone" data-locale="en-US" data-capture="01-balances">
  <!-- any HTML/CSS: local fonts + captures via relative paths or data URIs -->
</div>
```

Contract:

- `data-slot` is the AgentShip slot: screenshots `apple.iphone` (1206×2622), `apple.ipad` (2064×2752), `play.phone` (1080×1920), `play.tablet7` (1200×1920), `play.tablet10` (1600×2560); plus optional overrides `apple.product_page_header` (3840×1646), `apple.search_results` (3840×2560), and `play.feature_graphic` (1024×500). Panels for slots not in the current `stores` request are ignored, so one HTML file can cover the whole listing.
- `data-locale` defaults to the project's primary locale. Only locales in `locales` (or the primary locale) are rendered.
- `data-capture` is optional; when present it is recorded on the asset.
- Apple creative slots accept optional `data-variant="a"|"b"` (unlabelled panels default to `a` then `b` in DOM order; at most two per slot/locale) and `data-label` for the review badge. Optional creative/feature panels replace those slots when present; when absent, the existing rendered assets are kept. `render_feature_graphic` also accepts `panelHtmlPath` for a `play.feature_graphic`-only file.
- The panel HTML must be offline-safe: local relative fonts and captures or data URIs. Network requests are blocked and reported (`asset.panel.network_blocked`).
- Apple Creative Assets: keep all essential copy and focal content inside the safe area — `apple.product_page_header` safe 1646×661 at (1097, 493); `apple.search_results` safe 2168×1030 at (836, 765). Decorative background may extend beyond it.

Art direction rules (also embedded in the `render_screenshots` / `render_feature_graphic` tool guidance):

1. **Derive motifs from the app's own UI** — cards, receipts, ledger rows, stamps, tags, maps, meters, tabs, charts — and the brand palette. Do not use generic filler shapes (gradient orbs, blobs, concentric circles, glow dots, glassmorphism, pill-chip clutter) unless the app itself uses them.
2. **Editorial copy hierarchy** — 2–5 word headline with one highlighted word, a short concrete subhead, brand mark top-left, consistent type scale.
3. **Keep callouts off the hero UI** — never cover status-bar content, screen titles, key amounts, primary buttons or form inputs; anchor receipts/tags on quiet margins or screen edges.
4. **Inspect the rendered PNGs** — view the output or review page and fix overlaps, clipped text, or cramped spacing before sealing.
- Author each `.panel` at its slot's exact aspect ratio. The exporter screenshots the element at the device scale needed to hit the store pixel size. If the ratio drifts by more than 0.5%, it warns (`asset.panel.ratio`) and centre-crops to fit.
- Local relative captures and fonts are allowed. Network requests are blocked and reported (`asset.panel.network_blocked`); embed remote assets as data URIs or local files.
- Only the slots present in the HTML are replaced on the work asset list; icons and any untouched slots are kept. Run the default render first if those do not exist yet. Replacing creative slots clears stale variant picks for that slot/locale.
- Chromium rasterisation can differ by a pixel between runs, so panels are not golden-hash tested byte-for-byte; each rendered PNG is hashed into the packet.

`render_html_panels` is not a separate tool — pass `panelHtmlPath` to `render_screenshots` with `stores` (and optional `locales`); captures and captions are ignored for that call.

### Category-informed art direction

The creative renderer infers the app category from the project name/description and applies a category style preset rather than one generic orange field:

| Category | Art direction |
| --- | --- |
| Finance | Deep brand gradient, ledger rules and a receipt card behind the device |
| Travel | Airy gradient with a route motif and no extra card |
| Productivity | Paper-toned field with stacked cards |
| Health | Dark energetic field with a pulse motif |
| Food | Warm gradient with a steam motif and a device card |
| Education | Soft learning field with a grid motif |
| Games | Rich gradient with a spark motif |
| Utility | Neutral surface-to-background field with an accent arc |

Every preset keeps the real UI capture, one short `*highlighted*` benefit line, and all critical artwork inside Apple's safe area. Layout grammar follows the per-category reference set in `docs/CATEGORY-REFERENCES.md` (finance/food/utility: split; productivity/education: stacked; travel/health/games: immersive), derived from the previews, headers and Search results of each category's top apps — patterns only, never their artwork.
