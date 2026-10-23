# Building the evidence corpus

The corpus has two parts: apps with a known outcome, and documented rejection causes. Both are recorded as files in `fixtures/corpus/`; the runner scores them and CI enforces the fixture part.

## Accepted apps (no false blockers)

An accepted app is a public React Native or Flutter repository whose app is **verifiably live on a store**. The public listing URL is the provenance; no owner consent is needed to run the tool locally over a public repository, but record its license so the repo does not redistribute anything.

```bash
npm run corpus:add -- \
  --app /path/to/public/app \
  --outcome accepted \
  --listing https://apps.apple.com/app/id000000000 \
  --license MIT
```

This detects the framework, appends a `kind: "app"` entry with today's date and the listing as provenance, validates it against the manifest schema, and writes `fixtures/corpus/corpus.json`. Then run `npm run corpus` and check that there are no false blockers (warnings are allowed). If a blocker appears, fix the rule or the expectation before recording the app as accepted.

## Rejected apps

A rejected app needs the rejection cause documented. If you do not own the app, use the **documented-cause catalog** instead of a real app: every public rejection cause with a link, reproduced as a fixture.

```bash
npm run corpus:add -- \
  --app /path/to/public/app \
  --outcome rejected \
  --cause "Missing privacy policy URL" \
  --expected apple.privacy_policy_url.missing,google.privacy_policy_url.missing \
  --provenance https://example.com/postmortem-that-documents-the-cause
```

## Documented-cause catalog

`fixtures/corpus/causes.json` holds causes taken from public sources. Each entry records the store, the cause, a source with a URL and fetch date, the expected blocker ids, and a fixture under `fixtures/` that reproduces it.

Add a cause by appending an object with the same shape (id, store, cause, source, expectedBlockerIds, fixture). `npm test` validates the catalog; the fixtures are the same ones the fixture corpus already runs, so no new app has to be invented.

When the catalog and the accepted-app run exist, the Tier 1 evidence table can be generated from `corpus-report.json`: recall over the documented causes and false blockers over accepted apps.

## Rules

- Every accepted app needs a public store listing URL and a fetch date.
- Every rejected entry needs a documented cause and expected blocker ids.
- Fixtures are for causes without an app you own. Do not invent store rules; link the source.
- Run `npm run corpus` before committing; a failing expectation is either a rule bug or a wrong entry, never an accepted blocker.
