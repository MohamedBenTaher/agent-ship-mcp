import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  type Asset,
  blockers,
  type Finding,
  finding,
  type MetadataDraft,
  type Project,
  type Store,
} from '../domain.js';
import { localeSupport } from '../locales.js';
import { assetPolicyHits, fieldTooLong, policyHits, titleHasEmoji } from '../metadata/limits.js';
import { referencedIosUsageKeys } from '../project/read.js';
import { loadSnapshot, pair } from '../snapshot.js';

export type PreflightInput = {
  project: Project;
  stores: Store[];
  locales?: string[];
  drafts?: MetadataDraft[];
  assets?: Asset[];
  captions?: Array<{ headline: string; subhead: string }>;
  requiresLogin?: boolean;
  demoAccount?: { username: string; password: string };
  confirmedLocales?: string[];
  acknowledgedWarningIds?: string[];
};

export async function preflight(
  input: PreflightInput,
): Promise<{ ok: boolean; findings: Finding[] }> {
  const findings: Finding[] = [];
  findings.push(...identityFindings(input));
  findings.push(...urlFindings(input));
  findings.push(...permissionFindings(input.project));
  findings.push(...splashFindings(input.project));
  findings.push(...(await iconFindings(input)));
  findings.push(...ipadFindings(input.project, input.stores));
  findings.push(...assetFindings(input));
  findings.push(...captionFindings(input.captions ?? []));
  findings.push(...metadataFindings(input));
  findings.push(...localeFindings(input));
  if (input.stores.includes('apple')) {
    findings.push(
      finding({
        id: 'apple.screenshot_class.conflict',
        severity: 'warning',
        store: 'apple',
        stage: 'assets',
        message:
          "Apple's screenshot page lists two iPhone requirements that do not agree. v1 renders Dynamic Island medium and does not treat a class mismatch as a blocker.",
        fix: 'Confirm the required class against a real App Store Connect draft before enforcing it.',
      }),
    );
    findings.push(
      finding({
        id: 'apple.icon.unverified_spec',
        severity: 'warning',
        store: 'apple',
        stage: 'preflight',
        message:
          'The App Store marketing icon pixel spec was not re-fetched. This check does not block submission.',
        fix: 'Re-read the current icon specification and update snapshot.yaml before promoting this to a blocker.',
      }),
    );
  }
  const ack = new Set(input.acknowledgedWarningIds ?? []);
  const visible = findings.filter((item) => {
    if (item.severity === 'blocker' || item.id === 'locale.draft_translation') {
      return true;
    }
    return !ack.has(item.id);
  });
  const relevant = visible.filter((item) => applies(item, input.stores));
  return { ok: blockers(relevant).length === 0, findings: relevant };
}

function applies(item: Finding, stores: Store[]): boolean {
  if (item.store === 'project' || item.store === 'both') {
    return true;
  }
  return stores.includes(item.store);
}

function identityFindings(input: PreflightInput): Finding[] {
  const findings: Finding[] = [];
  if (input.stores.includes('apple') && !input.project.identity.ios?.bundleId) {
    findings.push(
      finding({
        id: 'project.identity.ios',
        severity: 'blocker',
        store: 'apple',
        stage: 'detect',
        message: 'The iOS bundle id is missing.',
        fix: 'Set expo.ios.bundleIdentifier or CFBundleIdentifier.',
      }),
    );
  }
  if (input.stores.includes('google') && !input.project.identity.android?.applicationId) {
    findings.push(
      finding({
        id: 'project.identity.android',
        severity: 'blocker',
        store: 'google',
        stage: 'detect',
        message: 'The Android application id is missing.',
        fix: 'Set expo.android.package or applicationId.',
      }),
    );
  }
  return findings;
}

function urlFindings(input: PreflightInput): Finding[] {
  const findings: Finding[] = [];
  const privacy = input.project.storeHints.privacyPolicyUrl;
  const support = input.project.storeHints.supportUrl;
  if (input.stores.includes('apple') && !privacy) {
    findings.push(
      finding({
        id: 'apple.privacy_policy_url.missing',
        severity: 'blocker',
        store: 'apple',
        stage: 'preflight',
        field: 'privacyPolicyUrl',
        message: 'Apple requires a privacy policy URL.',
        fix: 'Set privacyPolicyUrl in agentship.project.json or expo.extra.',
      }),
    );
  }
  if (input.stores.includes('google') && !privacy) {
    findings.push(
      finding({
        id: 'google.privacy_policy_url.missing',
        severity: 'blocker',
        store: 'google',
        stage: 'preflight',
        field: 'privacyPolicyUrl',
        message: 'Google Play requires a privacy policy URL, including when no data is collected.',
        fix: 'Set privacyPolicyUrl in agentship.project.json.',
      }),
    );
  }
  if (input.stores.includes('apple') && !support) {
    findings.push(
      finding({
        id: 'apple.support_url.missing',
        severity: 'blocker',
        store: 'apple',
        stage: 'preflight',
        field: 'supportUrl',
        message: 'Apple requires a support URL.',
        fix: 'Set supportUrl in agentship.project.json or expo.extra.',
      }),
    );
  }
  return findings;
}

function permissionFindings(project: Project): Finding[] {
  const findings: Finding[] = [];
  for (const permission of project.permissions) {
    if (permission.platform === 'ios' && (permission.reason ?? '').trim().length === 0) {
      findings.push(
        finding({
          id: 'apple.permission_reason.missing',
          severity: 'blocker',
          store: 'apple',
          stage: 'preflight',
          field: permission.key,
          message: `The iOS purpose string for ${permission.key} is empty.`,
          fix: 'Write a sentence that says what the app does with that permission.',
        }),
      );
    }
  }
  const present = new Set(
    project.permissions.filter((item) => item.platform === 'ios').map((item) => item.key),
  );
  for (const key of referencedIosUsageKeys(project.root)) {
    if (!present.has(key)) {
      findings.push(
        finding({
          id: 'apple.permission_reason.missing',
          severity: 'blocker',
          store: 'apple',
          stage: 'preflight',
          field: key,
          message: `App code references ${key}, and Info.plist has no purpose string.`,
          fix: 'Add the usage-description key with a sentence a reviewer can read.',
        }),
      );
    }
  }
  const declared = project.permissions.filter((item) => item.platform === 'android');
  if (declared.length > 0) {
    findings.push(
      finding({
        id: 'privacy.permission.undeclared',
        severity: 'warning',
        store: 'google',
        stage: 'preflight',
        message: `${declared.length} Android permission(s) have no data-practice row yet.`,
        fix: 'Add practices to agentship.project.json once the privacy crosswalk covers them.',
      }),
    );
  }
  return findings;
}

function splashFindings(project: Project): Finding[] {
  const referenced = referencedSplash(project.root);
  if (referenced && !existsSync(referenced)) {
    return [
      finding({
        id: 'design.splash.missing',
        severity: 'blocker',
        store: 'project',
        stage: 'preflight',
        field: referenced,
        message: 'The project points at a splash or launch image that is not on disk.',
        fix: 'Add the file or remove the broken path from the manifest.',
      }),
    ];
  }
  return [];
}

function referencedSplash(root: string): string | undefined {
  const appJson = path.join(root, 'app.json');
  if (existsSync(appJson)) {
    const parsed = JSON.parse(readText(appJson)) as { expo?: { splash?: { image?: string } } };
    const image = parsed.expo?.splash?.image;
    if (image) {
      return path.resolve(root, image);
    }
  }
  return undefined;
}

async function iconFindings(input: PreflightInput): Promise<Finding[]> {
  if (!input.stores.includes('google')) {
    return [];
  }
  const snapshot = loadSnapshot();
  const [width, height] = pair(snapshot.google_play.icon.px, 'play icon');
  const rendered = input.assets?.find((asset) => asset.slot === 'play.icon');
  const hinted = input.project.storeHints.playIcon
    ? path.resolve(input.project.root, input.project.storeHints.playIcon)
    : undefined;
  const icon = rendered && existsSync(rendered.path) ? rendered.path : hinted;
  if (!icon || !existsSync(icon)) {
    return [
      finding({
        id: 'asset.play_icon',
        severity: 'blocker',
        store: 'google',
        stage: 'preflight',
        message: `Google Play requires a ${width}×${height} PNG icon. No icon at least that size was found to generate it from.`,
        fix: `Set playIcon in agentship.project.json, or the app icon, to a square PNG of at least ${width}×${height}; render_screenshots then generates the 32-bit icon.`,
      }),
    ];
  }
  const size = statSync(icon).size;
  const meta = await sharp(icon).metadata();
  const problems: string[] = [];
  if (meta.format !== 'png') {
    problems.push(`format ${meta.format ?? 'unknown'}`);
  }
  if (meta.width !== width || meta.height !== height) {
    problems.push(`dimensions ${meta.width ?? 0}×${meta.height ?? 0}`);
  }
  if (!meta.hasAlpha) {
    problems.push('no alpha channel');
  }
  if (size > snapshot.google_play.icon.max_bytes) {
    problems.push(`${size} bytes`);
  }
  if (problems.length === 0) {
    return [];
  }
  return [
    finding({
      id: 'asset.play_icon',
      severity: 'blocker',
      store: 'google',
      stage: 'preflight',
      message: `The Play icon is invalid (${problems.join(', ')}). Required: ${width}×${height} 32-bit PNG with alpha, at most ${snapshot.google_play.icon.max_bytes} bytes.`,
      fix: 'Export a 512×512 32-bit PNG.',
    }),
  ];
}

function ipadFindings(project: Project, stores: Store[]): Finding[] {
  if (!stores.includes('apple')) {
    return [];
  }
  if (project.identity.ios?.supportsIpad === 'unknown') {
    return [
      finding({
        id: 'apple.ipad.support_unknown',
        severity: 'warning',
        store: 'apple',
        stage: 'detect',
        message: 'iPad support could not be read from the project.',
        fix: 'Set expo.ios.supportsTablet or TARGETED_DEVICE_FAMILY.',
      }),
    ];
  }
  return [];
}

function captionFindings(captions: Array<{ headline: string; subhead: string }>): Finding[] {
  const findings: Finding[] = [];
  for (const caption of captions) {
    const fields = [
      ['headline', caption.headline],
      ['subhead', caption.subhead],
    ] as const;
    for (const [field, value] of fields) {
      const hit = assetPolicyHits(value.replaceAll('*', ''));
      if (!hit) {
        continue;
      }
      findings.push(
        finding({
          id: 'metadata.policy_wording',
          severity: 'warning',
          store: 'both',
          stage: 'assets',
          field,
          message: `${field} contains "${hit}".`,
          fix: 'Remove ranking/price claims, URLs, copyright symbols, competing platform names, and Apple-designated recognitions from screenshot captions and feature-graphic headlines.',
        }),
      );
    }
  }
  return findings;
}

function assetFindings(input: PreflightInput): Finding[] {
  if (!input.assets) {
    return [];
  }
  const findings: Finding[] = [];
  const snapshot = loadSnapshot();
  if (input.stores.includes('apple')) {
    const iphone = input.assets.filter((asset) => asset.slot === 'apple.iphone');
    if (iphone.length < snapshot.apple.screenshots.min_count_per_device_size) {
      findings.push(missingCapture('apple', 'apple.iphone'));
    }
    if (input.project.identity.ios?.supportsIpad === true) {
      const ipad = input.assets.filter((asset) => asset.slot === 'apple.ipad');
      if (ipad.length < 1) {
        findings.push(missingCapture('apple', 'apple.ipad'));
      }
    }
  }
  if (input.stores.includes('google')) {
    const phones = input.assets.filter((asset) => asset.slot === 'play.phone');
    if (phones.length < snapshot.google_play.phone_screenshots.min_count_to_publish) {
      findings.push(missingCapture('google', 'play.phone'));
    }
    const feature = input.assets.find((asset) => asset.slot === 'play.feature_graphic');
    if (!feature) {
      findings.push(
        finding({
          id: 'play.feature_graphic.missing',
          severity: 'blocker',
          store: 'google',
          stage: 'assets',
          message: 'Google Play requires a 1024×500 feature graphic.',
          fix: 'Run render_feature_graphic.',
        }),
      );
    }
  }
  const coverageLocales = [...new Set(input.locales ?? input.project.locales)];
  const coverageChecks: Array<{
    store: 'apple' | 'google';
    slot: Asset['slot'];
    enabled: boolean;
  }> = [
    { store: 'apple', slot: 'apple.iphone', enabled: input.stores.includes('apple') },
    { store: 'google', slot: 'play.phone', enabled: input.stores.includes('google') },
  ];
  for (const check of coverageChecks) {
    if (!check.enabled) {
      continue;
    }
    const hasAny = input.assets.some((asset) => asset.slot === check.slot);
    if (!hasAny) {
      continue;
    }
    for (const locale of coverageLocales) {
      const covered = input.assets.some(
        (asset) => asset.slot === check.slot && asset.locale === locale,
      );
      if (!covered) {
        findings.push(
          finding({
            id: 'asset.locale.missing',
            severity: 'warning',
            store: check.store,
            stage: 'assets',
            field: locale,
            message: `No ${check.slot} screenshot for locale ${locale}. The packet covers other locales only.`,
            fix: `Capture in ${locale} or pass a ${locale} caption, then re-run render_screenshots with locales including ${locale}.`,
          }),
        );
      }
    }
  }
  for (const asset of input.assets) {
    if (asset.slot === 'play.icon') {
      continue;
    }
    if (asset.hasAlpha) {
      findings.push(
        finding({
          id: 'asset.spec',
          severity: 'blocker',
          store: asset.slot.startsWith('apple') ? 'apple' : 'google',
          stage: 'assets',
          field: asset.slot,
          message: `${asset.slot} has an alpha channel. Both stores reject transparent screenshots.`,
          fix: 'Re-render the slot so it is flattened.',
        }),
      );
    }
    const expected = expectedSize(asset.slot);
    if (expected && (asset.width !== expected[0] || asset.height !== expected[1])) {
      findings.push(
        finding({
          id: 'asset.spec',
          severity: 'blocker',
          store: asset.slot.startsWith('apple') ? 'apple' : 'google',
          stage: 'assets',
          field: asset.slot,
          message: `${asset.slot} is ${asset.width}×${asset.height}. The snapshot target is ${expected[0]}×${expected[1]}.`,
          fix: 'Re-render from the current snapshot.',
        }),
      );
    }
  }
  return findings;
}

function expectedSize(slot: Asset['slot']): [number, number] | undefined {
  const snapshot = loadSnapshot();
  if (slot === 'apple.iphone') {
    return pair(snapshot.implementation_choices.apple_iphone_screenshot_px, slot);
  }
  if (slot === 'apple.ipad') {
    return pair(snapshot.implementation_choices.apple_ipad_screenshot_px, slot);
  }
  if (slot === 'play.phone') {
    return pair(snapshot.implementation_choices.play_phone_screenshot_px, slot);
  }
  if (slot === 'play.tablet7') {
    return pair(snapshot.implementation_choices.play_tablet7_screenshot_px, slot);
  }
  if (slot === 'play.tablet10') {
    return pair(snapshot.implementation_choices.play_tablet10_screenshot_px, slot);
  }
  if (slot === 'apple.icon') {
    return pair(snapshot.implementation_choices.apple_app_store_icon_px, slot);
  }
  if (slot === 'apple.product_page_header') {
    return pair(snapshot.implementation_choices.apple_product_page_header_px, slot);
  }
  if (slot === 'apple.search_results') {
    return pair(snapshot.implementation_choices.apple_search_results_px, slot);
  }
  if (slot === 'play.feature_graphic') {
    return pair(snapshot.google_play.feature_graphic.px, slot);
  }
  return undefined;
}

function missingCapture(store: 'apple' | 'google', slot: string): Finding {
  return finding({
    id: 'asset.capture.missing',
    severity: 'blocker',
    store,
    stage: 'assets',
    field: slot,
    message: `No rendered capture for ${slot}.`,
    fix: 'Run render_screenshots with at least the store minimum number of captures.',
  });
}

function localeFindings(input: PreflightInput): Finding[] {
  const tags = new Set<string>(input.locales ?? []);
  for (const draft of input.drafts ?? []) {
    if (input.stores.includes(draft.store)) {
      tags.add(draft.locale);
    }
  }
  const projectLocales = new Set(input.project.locales);
  const confirmed = new Set(input.confirmedLocales ?? []);
  const findings: Finding[] = [];
  for (const tag of tags) {
    if (!projectLocales.has(tag) && !confirmed.has(tag)) {
      findings.push(
        finding({
          id: 'locale.draft_translation',
          severity: 'warning',
          store: 'project',
          stage: 'metadata',
          field: tag,
          message: `${tag} is not a locale the project already contains. The draft is unconfirmed.`,
          fix: `Pass confirmedLocales including ${tag} after a person confirms that translation.`,
        }),
      );
    }
    for (const store of input.stores) {
      const support = localeSupport(store, tag);
      if (support === 'listed') {
        continue;
      }
      const unverified = support === 'unverified';
      findings.push(
        finding({
          id: 'metadata.locale.unsupported',
          severity: unverified ? 'warning' : 'blocker',
          store,
          stage: 'metadata',
          field: tag,
          message: unverified
            ? `${tag} is only on an unverified ${store} locale row in the snapshot.`
            : `${tag} is not in the verified ${store} locale list.`,
          fix: unverified
            ? 'Re-read that store locale list before treating the tag as supported.'
            : 'Use a locale tag from the verified list for that store.',
        }),
      );
    }
  }
  return findings;
}

function metadataFindings(input: PreflightInput): Finding[] {
  if (!input.drafts) {
    return [];
  }
  const findings: Finding[] = [];
  if (input.drafts.length === 0) {
    for (const store of input.stores) {
      findings.push(ungroundedDraft(store, input.locales?.[0] ?? 'default'));
    }
    return findings;
  }
  const locales = input.locales ?? [];
  for (const store of input.stores) {
    for (const locale of locales) {
      const draft = input.drafts.find((item) => item.store === store && item.locale === locale);
      if (!draft) {
        findings.push(ungroundedDraft(store, locale));
      }
    }
  }
  const snapshot = loadSnapshot();
  for (const draft of input.drafts) {
    if (!input.stores.includes(draft.store)) {
      continue;
    }
    if (draft.groundedIn.length === 0) {
      findings.push(
        finding({
          id: 'metadata.copy.ungrounded',
          severity: 'blocker',
          store: draft.store,
          stage: 'metadata',
          message: `The ${draft.store} ${draft.locale} draft has no source text.`,
          fix: 'Add a README paragraph, a pubspec description, or pass sourceText.',
        }),
      );
    }
    for (const [field, value] of Object.entries(draft.fields)) {
      if (fieldTooLong(snapshot, draft.store, field, value)) {
        findings.push(
          finding({
            id: 'metadata.limit',
            severity: 'blocker',
            store: draft.store,
            stage: 'metadata',
            field,
            message: `${draft.store} ${field} exceeds the snapshot limit.`,
            fix: 'Shorten the field and rebuild the metadata pack.',
          }),
        );
      }
      const hit = policyHits(value);
      const blockingField =
        (draft.store === 'apple' &&
          (field === 'name' || field === 'subtitle' || field === 'keywords')) ||
        (draft.store === 'google' && field === 'title');
      if (hit && blockingField) {
        findings.push(
          finding({
            id: 'metadata.title_claim',
            severity: 'blocker',
            store: draft.store,
            stage: 'metadata',
            field,
            message: `${field} contains the ranking or price claim "${hit}".`,
            fix: 'Remove the claim. Store metadata policy forbids it in the name or title.',
          }),
        );
      } else if (hit) {
        findings.push(
          finding({
            id: 'metadata.policy_wording',
            severity: 'warning',
            store: draft.store,
            stage: 'metadata',
            field,
            message: `${field} contains "${hit}".`,
            fix: 'Remove ranking and price claims from the listing copy.',
          }),
        );
      }
      if (draft.store === 'google' && field === 'title' && titleHasEmoji(value)) {
        findings.push(
          finding({
            id: 'metadata.play_title.emoji',
            severity: 'blocker',
            store: 'google',
            stage: 'metadata',
            field,
            message: 'The Play title contains an emoji.',
            fix: 'Use the words of the app name without emoji.',
          }),
        );
      }
      if (draft.store === 'google' && field === 'shortDescription' && shortFormat(value)) {
        findings.push(
          finding({
            id: 'metadata.play_short.format',
            severity: 'warning',
            store: 'google',
            stage: 'metadata',
            field,
            message: 'The short description has a line break, emoji, or repeated punctuation.',
            fix: 'Keep the short description to plain sentences.',
          }),
        );
      }
    }
    const required = requiredFields(draft.store);
    for (const field of required) {
      if (!draft.fields[field]?.trim()) {
        findings.push(missingRequired(draft.store, field));
      }
    }
    if (
      draft.store === 'apple' &&
      Object.hasOwn(draft.fields, 'whatsNew') &&
      !draft.fields.whatsNew?.trim()
    ) {
      findings.push(missingRequired(draft.store, 'whatsNew'));
    }
  }
  if (input.stores.includes('apple') && !input.project.storeHints.copyright) {
    findings.push(
      finding({
        id: 'metadata.required.missing',
        severity: 'blocker',
        store: 'apple',
        stage: 'metadata',
        field: 'copyright',
        message: 'Apple requires a copyright line.',
        fix: 'Set copyright in agentship.project.json, for example "2026 Example".',
      }),
    );
  }
  if (input.requiresLogin && input.stores.includes('apple')) {
    if (!input.demoAccount?.username || !input.demoAccount.password) {
      findings.push(
        finding({
          id: 'apple.demo_account.missing',
          severity: 'blocker',
          store: 'apple',
          stage: 'metadata',
          message: 'The app requires login and the demo account is incomplete.',
          fix: 'Pass a demo username and password to seal_packet.',
        }),
      );
    }
  }
  return findings;
}

function ungroundedDraft(store: Store, locale: string): Finding {
  return finding({
    id: 'metadata.copy.ungrounded',
    severity: 'blocker',
    store,
    stage: 'metadata',
    field: locale,
    message: `The ${store} ${locale} listing has no grounded draft.`,
    fix: 'Call build_metadata with source text before seal_packet.',
  });
}

function missingRequired(store: Store, field: string): Finding {
  return finding({
    id: 'metadata.required.missing',
    severity: 'blocker',
    store,
    stage: 'metadata',
    field,
    message: `${store} ${field} is empty.`,
    fix: "Fill the field from the project description, sourceText, or a changelog for what's new.",
  });
}

function requiredFields(store: Store): string[] {
  if (store === 'apple') {
    return ['name', 'description', 'keywords', 'supportUrl', 'privacyPolicyUrl'];
  }
  return ['title', 'shortDescription', 'fullDescription', 'privacyPolicyUrl'];
}

function shortFormat(value: string): boolean {
  return (
    value.includes('\n') || titleHasEmoji(value) || /([!?])\1/.test(value) || /\.{3,}/.test(value)
  );
}

function readText(file: string): string {
  return readFileSync(file, 'utf8');
}
