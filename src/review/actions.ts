import type { AssetSlot, Finding, PacketManifest, Store } from '../domain.js';
import { type CredentialStatus, credentialStatus } from '../stores/credentials.js';

/**
 * One list of everything between this packet and a live listing. Each item has an owner:
 * `fixed` was done by the tool, `agent` is a tool call the agent can make, `you` needs the
 * developer (a decision, a console form, a file only they have).
 */
export type ActionOwner = 'fixed' | 'agent' | 'you';

export type ActionItem = {
  id: string;
  owner: ActionOwner;
  severity: 'blocker' | 'warning' | 'info';
  store: Store | 'both' | 'project';
  title: string;
  detail: string;
  steps: string[];
  tool?: { name: string; args?: Record<string, unknown> };
  /** Ready-to-paste text (config fragment, replacement copy) shown with a copy button. */
  snippet?: { label: string; text: string };
};

type Guidance = {
  owner: ActionOwner;
  title: string;
  steps?: string[];
  tool?: { name: string; args?: Record<string, unknown> };
};

/** Known findings and what resolves them. Anything unlisted falls back to the finding's fix. */
const GUIDANCE: Record<string, Guidance> = {
  'packet.confirm.missing': {
    owner: 'you',
    title: 'Confirm the listing copy and privacy answers',
    steps: [
      'Read the listing text and privacy tables on this page.',
      'Tell your agent they are correct; it re-runs seal_packet with confirmCopy and confirmPrivacy set.',
    ],
  },
  'metadata.required.missing': {
    owner: 'agent',
    title: 'Draft the missing listing fields',
    tool: { name: 'build_metadata' },
  },
  'metadata.limit': {
    owner: 'agent',
    title: 'Shorten listing text that is over the store limit',
    tool: { name: 'build_metadata' },
  },
  'metadata.copy.ungrounded': {
    owner: 'agent',
    title: 'Ground the listing copy in the project README or description',
    tool: { name: 'build_metadata' },
  },
  'metadata.title_claim': {
    owner: 'agent',
    title: 'Remove the ranking or price claim from the title',
    tool: { name: 'build_metadata' },
  },
  'metadata.policy_wording': {
    owner: 'agent',
    title:
      'Remove prohibited claims, prices, URLs, copyright symbols, platform names, or awards from captions',
    steps: [
      "Apple App Store Asset Best Practices and Play policy forbid specific pricing, discounts, website URLs, copyright symbols (©), unverifiable claims, other platform names (Google Play, Android), and Apple-designated recognitions (Editor's Choice, App of the Day, Game of the Day, Apple Design Award) inside asset copy.",
      'Your agent rewrites the caption to focus on the core in-app benefit and re-runs render_screenshots.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'asset.caption.no_emphasis': {
    owner: 'agent',
    title: 'Highlight one key word in the screenshot headline with *asterisks*',
    steps: [
      'Per Apple Asset Best Practices, overlay text should be an intentional short phrase that enhances the visual rather than describing a route.',
      'Wrap exactly one key word in *asterisks* in a 2-5 word headline and re-run render_screenshots.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'asset.caption.headline_length': {
    owner: 'agent',
    title: 'Keep the screenshot headline to 2-5 words so it stays legible in Search',
    steps: [
      'The first 1-3 screenshots appear at thumbnail size in App Store Search results; headlines outside 2-5 words lose legibility.',
      'Rewrite the headline to 2-5 words with one *emphasized* word and re-run render_screenshots.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'asset.caption.subhead_length': {
    owner: 'agent',
    title: 'Shorten the screenshot subhead to 7 words or fewer',
    steps: [
      'Keep supporting copy to one concrete line of at most 7 words that the screenshot visibly proves.',
      'Shorten the subhead and re-run render_screenshots.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'asset.capture.missing': {
    owner: 'agent',
    title: 'Capture and render the missing screenshots',
    tool: { name: 'capture_screenshots' },
  },
  'asset.spec': {
    owner: 'agent',
    title: 'Re-render screenshots at the store size',
    tool: { name: 'render_screenshots' },
  },
  'asset.play_phone.below_target': {
    owner: 'agent',
    title: 'Add a fourth Play phone screenshot',
    steps: [
      'Google recommends at least 4 phone screenshots for its recommendation surfaces. Publishing still works with fewer.',
      'Your agent maps one more screen with map_app_screens, captures it with capture_screenshots, then re-runs render_screenshots.',
    ],
    tool: { name: 'map_app_screens' },
  },
  'play.feature_graphic.missing': {
    owner: 'agent',
    title: 'Render the Play feature graphic',
    tool: { name: 'render_feature_graphic' },
  },
  'asset.play_icon': {
    owner: 'you',
    title: 'Provide an app icon of at least 512×512',
    steps: [
      'Export a square PNG of at least 512×512 (1024×1024 is best; it also makes the App Store icon).',
      'Set playIcon in agentship.project.json, or replace the app icon, then ask your agent to re-run render_screenshots.',
    ],
  },
  'apple.privacy_policy_url.missing': {
    owner: 'agent',
    title: 'Publish a privacy policy and set its URL',
    steps: [
      'Your agent drafts the policy with generate_privacy_policy.',
      'Host the page (your site, GitHub Pages or Notion) and set privacyPolicyUrl in agentship.project.json.',
    ],
    tool: { name: 'generate_privacy_policy' },
  },
  'google.privacy_policy_url.missing': {
    owner: 'agent',
    title: 'Publish a privacy policy and set its URL',
    tool: { name: 'generate_privacy_policy' },
  },
  'apple.support_url.missing': {
    owner: 'you',
    title: 'Set a support URL',
    steps: [
      'Use any page where users can reach you: a contact page, a GitHub issues link or a mailto landing page.',
      'Set supportUrl in agentship.project.json and re-seal.',
    ],
  },
  'apple.permission_reason.missing': {
    owner: 'you',
    title: 'Add the missing iOS permission purpose strings',
    steps: [
      'Apple rejects a build that requests a permission without a purpose string.',
      'Add the NS…UsageDescription key to Info.plist, or to expo.ios.infoPlist in app.json, describing why the app needs it.',
      'Rebuild the app, then re-run detect_project.',
    ],
  },
  'apple.screenshot_class.conflict': {
    owner: 'you',
    title: 'Check that App Store Connect accepts the iPhone screenshot size',
    steps: [
      'Apple publishes two iPhone size requirements that do not agree. AgentShip renders 1206×2622, an accepted 6.3" Dynamic Island size.',
      'Open the version page in App Store Connect. If the iPhone slot accepts the uploaded set, there is nothing to do.',
    ],
  },
  'apple.icon.unverified_spec': {
    owner: 'you',
    title: 'Use the generated 1024×1024 App Store icon in Xcode',
    steps: [
      'The App Store icon ships inside the build, not through the API.',
      'Drop the generated App Store icon from this packet into the AppIcon set of your asset catalog (Expo: expo.icon in app.json), then rebuild.',
    ],
  },
  'design.tokens.inferred': {
    owner: 'agent',
    title: 'Pin the brand colors and font',
    tool: { name: 'extract_design' },
  },
  'project.identity.ios': {
    owner: 'you',
    title: 'Set the iOS bundle identifier',
    steps: [
      'Set expo.ios.bundleId in app.json (or PRODUCT_BUNDLE_IDENTIFIER in Xcode) to the id registered in App Store Connect.',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'project.identity.android': {
    owner: 'you',
    title: 'Set the Android application id',
    steps: [
      'Set expo.android.package in app.json (or applicationId in android/app/build.gradle) to the id registered in Play Console.',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'apple.ipad.support_unknown': {
    owner: 'you',
    title: 'Say whether the app supports iPad',
    steps: [
      'Set ios.supportsTablet in app.json (or the iPad device family in Xcode).',
      'If it is true, an iPad screenshot set is required and AgentShip renders it.',
    ],
  },
  'asset.capture.upscale': {
    owner: 'agent',
    title: 'Recapture at a size closer to the store target',
    steps: [
      'The capture had to be enlarged past 1.5×, so it will look soft in the store.',
      'Recapture on a matching simulator/device (iPhone 6.3-inch Dynamic Island or 13-inch iPad) and re-run capture_screenshots, then render_screenshots.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'asset.locale.missing': {
    owner: 'agent',
    title: 'Generate screenshots for the missing locale',
    steps: [
      'The packet covers other locales only, so shoppers in this language fall back to the default screenshots.',
      'Capture the app in this locale (name files with the locale, e.g. fr-FR/home.png) or pass a translated caption, then re-run render_screenshots with locales including it.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'asset.locale.skipped': {
    owner: 'agent',
    title: 'Provide a capture or translated caption for the skipped locale',
    steps: [
      'AgentShip skipped this locale rather than publishing the primary language under another locale tag.',
      'Capture in this locale or supply its caption via render_screenshots, then re-run.',
    ],
    tool: { name: 'render_screenshots' },
  },
  'capture.command.failed': {
    owner: 'agent',
    title: 'Fix the capture command and retry',
    steps: [
      'Run the captures.command from agentship.project.json directly in the app root and read the error.',
      'Fix the flow (app id, device, simulator login state), then re-run capture_screenshots.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'capture.command.missing': {
    owner: 'agent',
    title: 'Configure a capture command',
    steps: [
      'Add captures.command to agentship.project.json. The command must write PNG/JPEG files into $AGENTSHIP_CAPTURE_OUT.',
      'For Maestro, end the flow with takeScreenshot per screen and copy the files into $AGENTSHIP_CAPTURE_OUT.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'capture.command.output': {
    owner: 'agent',
    title: 'Check the capture command output',
    steps: [
      'Review the recorded command output for warnings (missing app, uninstalled build, skipped screens).',
      'Fix anything it flags, then re-run capture_screenshots.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'capture.directory.missing': {
    owner: 'agent',
    title: 'Create the capture directory or fix its config',
    steps: [
      'Create the configured directory and drop PNG/JPEG screenshots into it, or correct captures.directory in agentship.project.json.',
      'Then re-run capture_screenshots.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'capture.empty': {
    owner: 'agent',
    title: 'Make the capture command write images',
    steps: [
      'The command finished without writing PNG/JPEG files into $AGENTSHIP_CAPTURE_OUT.',
      'Check where your framework writes screenshots (Maestro path changed across versions) and copy them into $AGENTSHIP_CAPTURE_OUT, then re-run capture_screenshots.',
    ],
    tool: { name: 'capture_screenshots' },
  },
  'capture.unreadable': {
    owner: 'you',
    title: 'Replace the unreadable screenshot file',
    steps: [
      'The skipped file has no readable dimensions. Replace it with a valid PNG or JPEG.',
      'Ask your agent to re-run capture_screenshots.',
    ],
  },
  'design.splash.missing': {
    owner: 'you',
    title: 'Add the splash image referenced by the app config',
    steps: [
      'app.json points expo.splash.image at a file that does not exist.',
      'Export a splash PNG (and a dark-mode variant if you use one), update the path/backgroundColor, then ask your agent to re-run detect_project and extract_design.',
    ],
  },
  'locale.defaulted': {
    owner: 'you',
    title: 'Declare the languages the app supports',
    steps: [
      'No arb files, .lproj folders, Android values-* folders or expo.locales were found, so AgentShip assumed en-US.',
      'List every language the app is translated into in agentship.project.json; resources are then generated for each covered locale.',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'locale.draft_translation': {
    owner: 'you',
    title: 'Confirm the machine-drafted translation for this locale',
    steps: [
      'This locale is not one the project already contains, so its listing copy is an unconfirmed draft.',
      'Read the draft on this page. If the translation is correct, tell your agent to re-seal with confirmedLocales including this locale.',
      'If it is wrong, correct the source text and rebuild metadata for this locale first.',
    ],
    tool: { name: 'build_metadata' },
  },
  'metadata.locale.unsupported': {
    owner: 'you',
    title: 'Use a locale tag the store actually lists',
    steps: [
      'This tag is not in the verified store locale list in the snapshot.',
      'Pick the exact tag from App Store Connect / Play Console language lists (e.g. en-US, fr-FR, pt-BR), rebuild metadata, and re-seal.',
    ],
  },
  'metadata.play_short.format': {
    owner: 'agent',
    title: 'Rewrite the Play short description as plain sentences',
    steps: [
      'Play requires plain text: no line breaks, emoji or repeated punctuation in the short description.',
      'Your agent rewrites it with build_metadata, then re-seal.',
    ],
    tool: { name: 'build_metadata' },
  },
  'metadata.play_title.emoji': {
    owner: 'agent',
    title: 'Remove emoji from the Play title',
    steps: [
      'Play forbids emoji in the app title.',
      'Your agent rebuilds metadata with the plain app name, then re-seal.',
    ],
    tool: { name: 'build_metadata' },
  },
  'privacy.map.incomplete': {
    owner: 'you',
    title: 'Complete the privacy data-practice answers',
    steps: [
      'Some detected data use has no privacy answer yet.',
      'Tell your agent which data the app collects, shares or uses for tracking; it records the practices, generates the policy, and re-seals.',
    ],
    tool: { name: 'generate_privacy_policy' },
  },
  'privacy.map.unverified': {
    owner: 'you',
    title: 'Confirm the unverified privacy mappings',
    steps: [
      'These data types map to store labels that are not verified yet.',
      'Re-read the App Store / Play privacy pages for each row on this page and confirm, or remove the practice if the app does not do it.',
    ],
  },
  'privacy.purpose.unmapped': {
    owner: 'you',
    title: 'Give every collected data type a purpose',
    steps: [
      'Collected data without a purpose cannot be filed on either store.',
      'Tell your agent the purpose (app functionality, analytics, advertising, etc.) for each one; it re-seals with the completed practices.',
    ],
  },
  'privacy.unmapped': {
    owner: 'you',
    title: 'Map or remove the unmapped data practice',
    steps: [
      'This data type has no App Store / Play label mapping in the snapshot.',
      'If the app really collects it, tell your agent and it will record the closest practice; otherwise remove the practice and re-seal.',
    ],
  },
  'project.framework.ambiguous': {
    owner: 'you',
    title: 'Remove the second framework marker from the app root',
    steps: [
      'Both React Native and Flutter markers exist at the root, so AgentShip cannot tell which app this is.',
      'Move the unused package.json or pubspec.yaml out of the app root (monorepo apps belong in their own subdirectory).',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'project.identity.conflict': {
    owner: 'you',
    title: 'Align the conflicting app identifiers',
    steps: [
      'app.json, eas.json and native config disagree on the bundle id / package name.',
      'Pick the registered store identifier and set it consistently in app.json (expo.ios.bundleId / expo.android.package), eas.json and Xcode/Gradle.',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'project.identity.dynamic_config': {
    owner: 'you',
    title: 'Make the app config static so identifiers can be read',
    steps: [
      'app.config.js computes values at runtime; AgentShip reads static files only and never executes config code.',
      'Move bundle id, package name, version and locales into a static app.json (or keep app.config.js but also set the same literal values in app.json).',
      'Ask your agent to re-run detect_project.',
    ],
  },
  'project.root.missing': {
    owner: 'you',
    title: 'Point AgentShip at the app root',
    steps: [
      'The configured project root does not exist or is not an app directory.',
      'Start your MCP client from the app directory, or set AGENTSHIP_PROJECT_ROOT in the MCP server env to the app folder.',
      'Ask your agent to re-run detect_project.',
    ],
    tool: { name: 'detect_project' },
  },
  'verify.identity.drift': {
    owner: 'you',
    title: 'Upload the build this packet describes',
    steps: [
      'The store record for this bundle id / package name does not match the sealed packet identity.',
      'Upload the matching build from Xcode / EAS / Play Console, attach it to the version, then ask your agent to re-run verify.',
    ],
    tool: { name: 'verify' },
  },
  'verify.snapshot.drift': {
    owner: 'agent',
    title: 'Re-seal against the current store snapshot',
    steps: [
      'Store rules or limits changed since this packet was sealed.',
      'Your agent re-runs preflight and seal_packet so the packet is checked against the current snapshot.',
    ],
    tool: { name: 'verify' },
  },
  'verify.state.unknown': {
    owner: 'you',
    title: 'Check the release status in the store console',
    steps: [
      'The store state could not be read, so AgentShip cannot confirm where this release is.',
      'Open App Store Connect / Play Console and check the version status, then ask your agent to re-run verify.',
    ],
    tool: { name: 'verify' },
  },
  'verify.store.unreadable': {
    owner: 'you',
    title: 'Fix store API access, then re-verify',
    steps: [
      'The store API could not be read (missing or invalid key, or network).',
      'Provide working store keys with configure_store_credentials (see Store API access below), then ask your agent to re-run verify.',
    ],
    tool: { name: 'configure_store_credentials' },
  },
  'verify.version.drift': {
    owner: 'you',
    title: 'Upload a build with the sealed version and build number',
    steps: [
      'The build attached in the store does not match the version/build in this packet.',
      'Upload a build with the exact version and build number, attach it to the version, then ask your agent to re-run verify.',
    ],
    tool: { name: 'verify' },
  },
};

export const ACTION_GUIDANCE: Readonly<Record<string, Guidance>> = GUIDANCE;

const ANDROID_DEFAULT_PERMISSIONS = new Set([
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
]);

const CONSOLE_FORMS: Record<string, { title: string; steps: string[] }> = {
  'policy.age_rating': {
    title: 'Fill in the App Store age rating questionnaire',
    steps: [
      'App Store Connect, then your app, then App Information, then Age Rating: click Edit.',
      'Answer each content question for what the app actually shows, then Done. The rating is calculated from your answers.',
    ],
  },
  'policy.content_rating': {
    title: 'Complete the Play content rating questionnaire',
    steps: [
      'Play Console, then your app, then Policy and programs, then App content, then Content rating: Start questionnaire.',
      'Enter a contact email, pick the category that fits, answer the questions and submit to receive the IARC ratings.',
    ],
  },
  'policy.agreements': {
    title: 'Accept the current developer agreements',
    steps: [
      'App Store Connect: Business (formerly Agreements, Tax, and Banking). Accept any pending agreement as Account Holder.',
      'Play Console: open the account Home page and accept any pending Developer Distribution Agreement banner.',
    ],
  },
  'policy.export_compliance': {
    title: 'Confirm the export compliance answer on the build',
    steps: [
      'When the build is attached in App Store Connect, answer the encryption question to match this packet.',
      'Set ITSAppUsesNonExemptEncryption in Info.plist to skip the question on future builds.',
    ],
  },
  'policy.category': {
    title: 'Pick the store categories',
    steps: [
      'App Store Connect, then App Information: set the primary category.',
      'Play Console, then Store presence, then Store settings: set the app category.',
    ],
  },
};

export function actionPlan(
  manifest: PacketManifest,
  statuses: CredentialStatus[] = manifest.stores.map((store) => credentialStatus(store)),
): ActionItem[] {
  const items: ActionItem[] = [];
  items.push(...fixedItems(manifest));
  for (const item of manifest.preflight) {
    items.push(fromFinding(item, manifest));
  }
  for (const id of manifest.acknowledgedWarningIds) {
    if (manifest.preflight.some((item) => item.id === id)) {
      continue;
    }
    const guidance = GUIDANCE[id];
    const special = id === 'privacy.permission.undeclared' ? permissionItem(manifest) : undefined;
    if (special) {
      items.push({ ...special, severity: 'warning' });
      continue;
    }
    if (!guidance || guidance.owner === 'agent') {
      continue;
    }
    items.push({
      id,
      owner: guidance.owner,
      severity: 'warning',
      store: storeOf(id),
      title: guidance.title,
      detail: 'Acknowledged at seal. It does not block submission.',
      steps: guidance.steps ?? [],
    });
  }
  for (const form of manifest.consoleChecklist) {
    const known = CONSOLE_FORMS[form.id];
    items.push({
      id: form.id,
      owner: 'you',
      severity: 'info',
      store: form.store,
      title: known?.title ?? form.id,
      detail: form.detail,
      steps: known?.steps ?? [],
    });
  }
  items.push(...projectItems(manifest));
  items.push(...listingQualityItems(manifest));
  items.push(...accessItems(manifest, statuses));
  return dedupe(items);
}

function fromFinding(item: Finding, manifest: PacketManifest): ActionItem {
  if (item.id === 'privacy.permission.undeclared') {
    const special = permissionItem(manifest);
    if (special) {
      return { ...special, severity: item.severity };
    }
  }
  const guidance = GUIDANCE[item.id];
  const steps = guidance?.steps ?? [item.fix];
  return {
    id: item.id,
    owner: guidance?.owner ?? 'you',
    severity: item.severity,
    store: item.store,
    title: guidance?.title ?? item.message,
    detail: item.message,
    steps,
    ...(guidance?.tool ? { tool: withToolArgs(guidance.tool, manifest, item) } : {}),
    ...snippetFor(item, manifest),
  };
}

function withToolArgs(
  tool: { name: string; args?: Record<string, unknown> },
  manifest: PacketManifest,
  item: Finding,
): { name: string; args: Record<string, unknown> } {
  const defaults: Record<string, unknown> = {};
  switch (tool.name) {
    case 'build_metadata':
      defaults.locales =
        item.id === 'locale.draft_translation' && item.field ? [item.field] : manifest.locales;
      defaults.stores = manifest.stores;
      break;
    case 'render_screenshots':
      defaults.stores = manifest.stores;
      if (
        (item.id === 'asset.locale.missing' || item.id === 'asset.locale.skipped') &&
        item.field
      ) {
        defaults.locales = [item.field];
      }
      break;
    case 'render_feature_graphic':
      if (item.field) {
        defaults.locale = item.field;
      }
      break;
    case 'verify':
      defaults.packetId = manifest.id;
      if (manifest.stores.length > 0) {
        defaults.stores = manifest.stores;
      }
      break;
    case 'seal_packet':
      defaults.stores = manifest.stores;
      defaults.locales = manifest.locales;
      defaults.confirmCopy = true;
      defaults.confirmPrivacy = true;
      defaults.requiresLogin = manifest.requiresLogin;
      break;
  }
  return { name: tool.name, args: { ...defaults, ...(tool.args ?? {}) } };
}

function snippetFor(
  item: Finding,
  manifest: PacketManifest,
): { snippet: NonNullable<ActionItem['snippet']> } | Record<string, never> {
  const hintsRaw = manifest.project.storeHints;
  const hints =
    hintsRaw && typeof hintsRaw === 'object' && !Array.isArray(hintsRaw)
      ? (hintsRaw as Record<string, unknown>)
      : {};
  const hint = (key: string): string | undefined =>
    typeof hints[key] === 'string' && (hints[key] as string).trim()
      ? (hints[key] as string)
      : undefined;
  const json = (value: unknown): string => JSON.stringify(value, null, 2);
  const make = (
    label: string,
    value: unknown,
  ): { snippet: NonNullable<ActionItem['snippet']> } => ({
    snippet: { label, text: json(value) },
  });
  if (
    item.id === 'apple.privacy_policy_url.missing' ||
    item.id === 'google.privacy_policy_url.missing'
  ) {
    return make('agentship.project.json', {
      privacyPolicyUrl: hint('privacyPolicyUrl') ?? 'https://YOUR-SITE/privacy',
    });
  }
  if (item.id === 'apple.support_url.missing') {
    return make('agentship.project.json', {
      supportUrl: hint('supportUrl') ?? 'https://YOUR-SITE/support',
    });
  }
  if (item.id === 'metadata.required.missing' && item.field === 'copyright') {
    return make('agentship.project.json', { copyright: hint('copyright') ?? '2026 Your Name' });
  }
  if (item.id === 'project.identity.ios') {
    return make('app.json', { expo: { ios: { bundleId: 'com.example.app' } } });
  }
  if (item.id === 'project.identity.android') {
    return make('app.json', { expo: { android: { package: 'com.example.app' } } });
  }
  if (item.id === 'design.splash.missing') {
    return make('app.json', {
      expo: { splash: { image: './assets/splash.png', backgroundColor: '#FFFFFF' } },
    });
  }
  if (item.id === 'locale.defaulted') {
    return make('agentship.project.json', { locales: ['en-US'] });
  }
  if (item.id === 'apple.ipad.support_unknown') {
    return make('app.json', { expo: { ios: { supportsTablet: true } } });
  }
  if (item.id === 'asset.play_icon') {
    return make('agentship.project.json', {
      playIcon: hint('playIcon') ?? 'assets/play-icon.png',
    });
  }
  return {};
}

function permissionItem(manifest: PacketManifest): Omit<ActionItem, 'severity'> | undefined {
  const permissions = readPermissions(manifest).filter(
    (permission) => permission.platform === 'android' && !permission.reasonPresent,
  );
  if (permissions.length === 0) {
    return undefined;
  }
  const removable = permissions
    .map((permission) => permission.key)
    .filter((key) => ANDROID_DEFAULT_PERMISSIONS.has(key));
  const steps = [
    `The Android build requests ${permissions.map((permission) => permission.key.replace('android.permission.', '')).join(', ')}, and the Data safety answers do not mention them.`,
  ];
  if (removable.length > 0) {
    steps.push(
      `${removable.map((key) => key.replace('android.permission.', '')).join(', ')} are added by default by React Native / Expo templates. If the app does not use them, block them: in app.json set expo.android.blockedPermissions to ${JSON.stringify(removable)}, or remove them from AndroidManifest.xml, then rebuild.`,
    );
  }
  steps.push(
    'INTERNET and VIBRATE are normal permissions and collect no user data. For any other permission the app really uses, add a data practice and re-seal.',
  );
  return {
    id: 'privacy.permission.undeclared',
    owner: 'you',
    store: 'google',
    title: 'Trim unused Android permissions or declare them',
    detail: `${permissions.length} Android permissions have no Data safety row.`,
    steps,
    ...(removable.length > 0
      ? {
          snippet: {
            label: 'app.json → expo.android',
            text: JSON.stringify({ blockedPermissions: removable }, null, 2),
          },
        }
      : {}),
  };
}

function fixedItems(manifest: PacketManifest): ActionItem[] {
  const items: ActionItem[] = [];
  const count = (slot: AssetSlot) => manifest.assets.filter((asset) => asset.slot === slot).length;
  const has = (slot: AssetSlot) => count(slot) > 0;
  if (has('play.icon')) {
    items.push(
      fixed('google', 'asset.play_icon', 'Play icon generated', 'A 512×512 32-bit PNG with alpha.'),
    );
  }
  if (has('apple.icon')) {
    items.push(
      fixed(
        'apple',
        'asset.apple_icon',
        'App Store icon generated',
        'A 1024×1024 opaque PNG for the AppIcon asset catalog.',
      ),
    );
  }
  if (has('apple.product_page_header') && has('apple.search_results')) {
    items.push(
      fixed(
        'apple',
        'asset.apple_creative_assets',
        'App Store creative assets generated',
        'A 3840×1646 21:9 product page header and a 3840×2560 3:2 Search results image, with the brand and real UI inside Apple’s safe areas.',
      ),
    );
  }
  if (has('play.feature_graphic')) {
    items.push(
      fixed(
        'google',
        'play.feature_graphic.missing',
        'Play feature graphic rendered',
        'A 1024×500 PNG in the app’s design system.',
      ),
    );
  }
  const shots = (
    ['apple.iphone', 'apple.ipad', 'play.phone', 'play.tablet7', 'play.tablet10'] as const
  )
    .filter(has)
    .map((slot) => `${count(slot)} ${SLOT_NAMES[slot]}`);
  if (shots.length > 0) {
    items.push(
      fixed(
        'both',
        'asset.screenshots',
        'Screenshots rendered for iOS and Android',
        `${shots.join(', ')}, all flattened and at store size.`,
      ),
    );
  }
  return items;
}

const SLOT_NAMES: Record<AssetSlot, string> = {
  'apple.iphone': 'iPhone',
  'apple.ipad': 'iPad',
  'apple.icon': 'App Store icon',
  'apple.product_page_header': 'product page header',
  'apple.search_results': 'search results',
  'play.phone': 'Android phone',
  'play.tablet7': 'Android 7" tablet',
  'play.tablet10': 'Android 10" tablet',
  'play.feature_graphic': 'feature graphic',
  'play.icon': 'Play icon',
};

function fixed(store: ActionItem['store'], id: string, title: string, detail: string): ActionItem {
  return { id, owner: 'fixed', severity: 'info', store, title, detail, steps: [] };
}

function projectItems(manifest: PacketManifest): ActionItem[] {
  const items: ActionItem[] = [];
  const ascAppId = readAscAppId(manifest);
  if (manifest.stores.includes('apple') && ascAppId !== undefined && !/^\d+$/.test(ascAppId)) {
    items.push({
      id: 'project.asc_app_id.placeholder',
      owner: 'you',
      severity: 'warning',
      store: 'apple',
      title: 'Replace the placeholder App Store Connect app id in eas.json',
      detail: `eas.json submit settings use "${ascAppId}", which is not an App Store Connect app id. eas submit fails until it is replaced.`,
      steps: [
        'Create the app record in App Store Connect (My Apps, then +, then New App) with the same bundle id, if it does not exist yet.',
        'Open the app, then App Information, and copy the numeric Apple ID.',
        'Paste it as submit.production.ios.ascAppId in eas.json.',
      ],
    });
  }
  return items;
}

const SHORT_FIELDS: Record<Store, Array<{ key: string; label: string }>> = {
  apple: [
    { key: 'name', label: 'Name' },
    { key: 'subtitle', label: 'Subtitle' },
    { key: 'promotionalText', label: 'Promotional text' },
  ],
  google: [
    { key: 'title', label: 'Name' },
    { key: 'shortDescription', label: 'Short description' },
  ],
};

const LONG_FIELDS: Record<Store, string> = { apple: 'description', google: 'fullDescription' };

const KEYWORD_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'app',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

/**
 * Copy defects preflight does not block on but that cost conversions: a short field cut
 * mid-word out of the description, and keyword bytes spent on the app name or stop words.
 */
function listingQualityItems(manifest: PacketManifest): ActionItem[] {
  const items: ActionItem[] = [];
  const appName = String(
    (manifest.project.identity as { displayName?: unknown } | undefined)?.displayName ?? '',
  ).toLowerCase();
  for (const store of manifest.stores) {
    for (const [locale, fields] of Object.entries(manifest.metadata[store] ?? {})) {
      const long = (fields[LONG_FIELDS[store]] ?? '').trim();
      for (const field of SHORT_FIELDS[store]) {
        const value = (fields[field.key] ?? '').trim();
        if (!value || !long || long.length <= value.length || !long.startsWith(value)) {
          continue;
        }
        const next = long.charAt(value.length);
        if (!/[\p{L}\p{N}]/u.test(next)) {
          continue;
        }
        items.push({
          id: `listing.truncated.${store}.${field.key}`,
          owner: 'agent',
          severity: 'warning',
          store,
          title: `Rewrite the ${storeLabel(store)} ${field.label.toLowerCase()}: it is cut off mid-word`,
          detail: `${locale}: “${value}” is the start of the description, cut inside a word. Shoppers read it as a broken listing.`,
          steps: [
            `Write a standalone ${field.label.toLowerCase()} that states one benefit, within the store limit.`,
            'Your agent redrafts it with build_metadata; confirm the new copy, then re-seal.',
          ],
          tool: {
            name: 'build_metadata',
            args: { locales: manifest.locales, stores: manifest.stores },
          },
        });
      }
      if (store === 'apple' && fields.keywords) {
        const terms = fields.keywords
          .split(',')
          .map((term) => term.trim())
          .filter(Boolean);
        const wasted = terms.filter(
          (term) => KEYWORD_STOP_WORDS.has(term.toLowerCase()) || term.toLowerCase() === appName,
        );
        if (wasted.length > 0) {
          const kept = terms.filter((term) => !wasted.includes(term));
          const freed =
            Buffer.byteLength(fields.keywords, 'utf8') - Buffer.byteLength(kept.join(','), 'utf8');
          items.push({
            id: 'listing.keywords.wasted',
            owner: 'agent',
            severity: 'warning',
            store: 'apple',
            title: 'Spend App Store keyword bytes on search terms',
            detail: `${locale}: ${wasted.map((term) => `“${term}”`).join(', ')} use ${freed} of the 100 bytes. Apple already indexes the app name, and stop words match nothing.`,
            steps: [
              'Drop those terms and fill the freed bytes with words people type when they look for an app like this one: the job it does, its category and its synonyms.',
              'Your agent redrafts the keywords with build_metadata; confirm them, then re-seal.',
            ],
            tool: {
              name: 'build_metadata',
              args: { locales: manifest.locales, stores: manifest.stores },
            },
            snippet: { label: 'Keywords without the wasted terms', text: kept.join(',') },
          });
        }
      }
    }
  }
  return items;
}

function storeLabel(store: Store): string {
  return store === 'apple' ? 'App Store' : 'Google Play';
}

function accessItems(manifest: PacketManifest, statuses: CredentialStatus[]): ActionItem[] {
  return statuses
    .filter((status) => manifest.stores.includes(status.store) && status.state !== 'configured')
    .map((status) => ({
      id: `store_access.${status.store}`,
      owner: 'you' as const,
      severity: 'info' as const,
      store: status.store,
      title:
        status.store === 'apple'
          ? 'Optional: add an App Store Connect API key to automate submission'
          : 'Optional: add a Google Play service account to automate submission',
      detail:
        status.state === 'invalid'
          ? `The configured key is not usable: ${status.problems.join(' ')}`
          : 'Without it, every console step on this page stays manual. See Store API access for the steps.',
      steps: [],
      tool: { name: 'configure_store_credentials' },
    }));
}

function dedupe(items: ActionItem[]): ActionItem[] {
  const seen = new Set<string>();
  const order: Record<ActionOwner, number> = { you: 0, agent: 1, fixed: 2 };
  const kept = items.filter((item) => {
    const key = `${item.owner}:${item.id}:${item.store}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  // A fix the tool already made wins over the same finding raised before it.
  const fixedIds = new Set(kept.filter((item) => item.owner === 'fixed').map((item) => item.id));
  return kept
    .filter(
      (item) => item.owner === 'fixed' || item.severity === 'blocker' || !fixedIds.has(item.id),
    )
    .sort((left, right) => order[left.owner] - order[right.owner]);
}

function storeOf(id: string): ActionItem['store'] {
  if (id.startsWith('apple.')) {
    return 'apple';
  }
  if (id.startsWith('google.') || id.startsWith('play.') || id.startsWith('asset.play')) {
    return 'google';
  }
  return 'project';
}

function readPermissions(
  manifest: PacketManifest,
): Array<{ platform: string; key: string; reasonPresent: boolean }> {
  const value = manifest.project.permissions;
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      platform: String(item.platform ?? ''),
      key: String(item.key ?? ''),
      reasonPresent: item.reasonPresent === true,
    }));
}

function readAscAppId(manifest: PacketManifest): string | undefined {
  const identity = manifest.project.identity as { ios?: { ascAppId?: unknown } } | undefined;
  const value = identity?.ios?.ascAppId;
  return typeof value === 'string' ? value : undefined;
}

export function actionCounts(items: ActionItem[]): Record<ActionOwner, number> {
  return {
    fixed: items.filter((item) => item.owner === 'fixed').length,
    agent: items.filter((item) => item.owner === 'agent').length,
    you: items.filter((item) => item.owner === 'you').length,
  };
}
