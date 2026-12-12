# Category references: creative patterns from top apps

AgentShip drafts App Store / Google Play creatives from the *patterns* used by
successful apps in the same category — never from their artwork, logos, names
or trade dress. This file is the curated reference set behind the renderer's
category presets (`src/render/category.ts`). Review it quarterly against the
current charts; keep the rules, swap the examples.

How to use: the renderer infers the category from the app name/description,
then applies that category's layout grammar, headline formula, palette
behavior and device treatment. The client agent should study the reference
apps' product pages, then choose captures/captions that fit the pattern —
and must never copy another app's creative assets.

## Finance — outcome first, trust close-up

Reference apps: Splitwise, Tricount, Settle Up, Splid, Spendee, YNAB, Monarch,
Copilot (top finance charts; e.g. Tricount 4.9★/7.8k iOS ratings and 10M+
Play downloads, Splitwise 10M+ Play downloads, Settle Up 1M+).

Patterns (from finance screenshot studies of 55–100 top apps):
- 73–80% of first screenshots are text-top/device-bottom; benefit-statement
  headlines lead (53%), then imperatives (19%).
- Flat color or gradient fields dominate (91%); framed devices 54%.
- First slide shows the *outcome* (who owes what, settled state), not a
  generic dashboard. Frame 2 shows the core add-expense flow with realistic data.
- Layout for header/search: split — brand + one benefit line left, one phone right.
- Avoid: dollar-sign/receipt icon walls, "free forever" claims, competitor names.

Renderer preset: `split` layout, ledger motif, device card. Headline formula:
outcome statement with one highlighted word ("Split bills, *not* friendships").

## Travel — place first, interface second

Reference apps: Booking.com, Airbnb, Skyscanner, Kayak, Omio.

Patterns: destination/lifestyle imagery carries the creative; generous
negative space; minimal overlay text; large immersive device or no device;
calm sky/deep-sea gradients. Headline names the trip, not the feature list.

Renderer preset: `immersive` layout, route motif, no device card.
Headline formula: destination or journey outcome ("Every trip, *one* ledger").

## Productivity — calm paper, tidy stacks

Reference apps: Todoist, TickTick, Notion, Things 3, Sunsama.

Patterns: light paper fields, stacked-card/checklist close-ups, lots of
whitespace, small precise type accents, devices straight-on and large.
Copy is quiet and confident; screenshots prove order, not features.

Renderer preset: `stacked` layout, cards motif, device card.
Headline formula: calm outcome ("Every plan, *in order*").

## Health — energy, big numbers

Reference apps: Calm, Headspace, Strava, MyFitnessPal, Sleep Cycle.

Patterns: saturated energetic fields, oversized stats/rings as the visual
hero, immersive devices, short imperative copy. Motivation over explanation.

Renderer preset: `immersive` layout, pulse motif, no device card.
Headline formula: imperative + measurable outcome ("Move *more* today").

## Food — warmth and appetite

Reference apps: Too Good To Go, Uber Eats, Blinkit, McDonald's, Yuka.

Patterns: warm appetite colors (amber, tomato, cream), food-forward imagery,
friendly rounded type, device card grounding the UI. Copy is sensory and
benefit-led, never price-led (also a store-policy rule).

Renderer preset: `split` layout, steam motif, device card.
Headline formula: sensory benefit ("Good food, *less* waste").

## Education — friendly, legible, playful

Reference apps: Duolingo, Khan Academy, Quizlet, Brilliant.

Patterns: bright friendly fields, mascot/illustration energy translated into
motif and accent color, big legible type, stacked composition that reads at
thumbnail size in Search.

Renderer preset: `stacked` layout, grid motif, no device card.
Headline formula: encouragement + skill ("Learn *anything*, daily").

## Games — artwork is the ad

Reference apps: Monument Valley, Alto's Odyssey, Stardew Valley,
Sky: Children of the Light.

Patterns: cinematic game artwork fills the frame, minimal or no overlay text,
safe-area discipline for the key subject. The screenshot *is* the creative;
chips and badges only to name genre/mode.

Renderer preset: `immersive` layout, spark motif, no device card.
Headline formula: world or feeling, few words ("A journey in *silence*").

## Utility — one clear moment

Reference apps: 1Password, Bitwarden, Shazam, VLC.

Patterns: neutral fields, one recognizable UI moment at large scale, split
layout, copy that states the job in plain words. Trust through restraint.

Renderer preset: `split` layout, arc motif, no device card.
Headline formula: plain job statement ("Scan, *done*").

## Rules for using references

1. Patterns and grammar only — never copy artwork, logos, screenshots, names,
   or distinctive trade dress. (Also a store-policy requirement.)
2. Keep the app's own tokens: palette, fonts and icon come from the project;
   the category preset only chooses field treatment, motif and layout.
3. Real-data captures only: reference apps show populated, believable states;
   match that standard instead of empty placeholders.
4. Re-check quarterly: charts move. Update this file and the presets together.