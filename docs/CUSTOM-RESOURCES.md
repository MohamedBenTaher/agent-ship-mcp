# Custom resources, copy, and privacy policy

The MCP does the repetitive work; you can replace any rendered or generated artifact with your own polished version. Everything is declared in `agentship.project.json`, so the source of truth stays in the app repo.

## Polished screenshots per slot

```json
{
  "customAssets": [
    { "slot": "apple.iphone", "locale": "en-US", "path": "assets/store/iphone-hero.png" },
    { "slot": "play.phone", "locale": "en-US", "path": "assets/store/play-hero.png" }
  ]
}
```

At seal time each entry replaces every rendered asset for that slot and locale. The file is checked at seal (readable PNG/JPEG) and the packet preflight still validates the slot against the snapshot spec, so a wrong size is a blocker, not a silent pass. Never ship a custom asset that shows a screen the app does not have.

## Copy and metadata overrides

```json
{
  "metadataOverrides": {
    "apple": { "en-US": { "description": "…", "keywords": "…", "promotionalText": "…" } },
    "google": { "en-US": { "shortDescription": "…", "description": "…" } }
  }
}
```

Overrides are merged over the drafted metadata before preflight and sealing, then validated against the same limits as every other field. Locales must be packet locales; unknown stores are ignored.

## Privacy policy draft

```text
generate_privacy_policy
  companyName, contactEmail, effectiveDate
  retention?, thirdParties?, childrenDirected?, jurisdiction?, websiteUrl?, address?
```

It reads the practices from a sealed packet (`packetId`), the practices you pass, or the last `map_store_differences` call, plus the stored encryption/deletion answers, and writes `agentship.privacy-policy.md` in the app repo. Missing retention, third-party recipients, or security answers are written as `TODO` and reported as warnings. The draft is not legal advice, is not filed with a store, and does not set `privacyPolicyUrl`; host it yourself and put the URL in `agentship.project.json` so preflight stops blocking.

## Design tokens

`agentship.tokens.json` (colors, fonts, logo, background) is still the way to replace inferred design values. See `extract_design`.

## HTML report

`generate_report` renders `agentship-report.html` in the app repo: project facts, a pipeline checklist with done/pending per step, grouped findings, rendered assets, metadata drafts, privacy practices, and the sealed packet's review and store status. Run it after any step to see everything that has been done so far.

## Order of operations

1. `detect_project` → `extract_design`
2. capture (provider or `--captures`) → `capture_screenshots`
3. `render_screenshots` / `render_feature_graphic` (defaults from the stored captures), or skip and declare `customAssets`
4. `build_metadata` → optionally edit copy via `map_store_differences`/`generate_privacy_policy`/`metadataOverrides`
5. `preflight` → `seal_packet` → `open_review` → `record_review_decision` → `submit`
