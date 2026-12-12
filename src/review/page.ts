import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type Asset,
  type AssetSlot,
  assertNever,
  blockers,
  type Finding,
  type PacketManifest,
  type Severity,
  type Store,
} from '../domain.js';
import { packetDir } from '../home.js';
import { checklistStepsFor } from '../policy/checklist.js';
import { playCsvIsImportable } from '../privacy/project.js';
import { loadSnapshot } from '../snapshot.js';
import {
  type CredentialGuide,
  type CredentialStatus,
  credentialGuides,
  credentialStatus,
} from '../stores/credentials.js';
import { type ActionItem, type ActionOwner, actionCounts, actionPlan } from './actions.js';
import { packetContentHash } from './decision.js';
import { agentshipLogo } from './logo.js';
import { writeZip } from './zip.js';

type ListingSpec = { label: string; keys: string[]; limit?: number; bytes?: boolean };

const APPLE_FIELDS: ListingSpec[] = [
  { label: 'Name', keys: ['name'], limit: 30 },
  { label: 'Subtitle', keys: ['subtitle'], limit: 30 },
  { label: 'Full description', keys: ['description'], limit: 4000 },
  { label: 'Keywords', keys: ['keywords'], limit: 100, bytes: true },
  {
    label: 'Categories',
    keys: ['category', 'categories', 'primaryCategory', 'secondaryCategory'],
  },
  { label: 'Support URL', keys: ['supportUrl'] },
  { label: 'Marketing URL', keys: ['marketingUrl'] },
  { label: 'Privacy policy URL', keys: ['privacyPolicyUrl'] },
  { label: 'Copyright', keys: ['copyright'] },
  { label: 'Promotional text', keys: ['promotionalText'], limit: 170 },
  { label: "What's new", keys: ['whatsNew'], limit: 4000 },
];

const GOOGLE_FIELDS: ListingSpec[] = [
  { label: 'Name', keys: ['title'], limit: 30 },
  { label: 'Short description', keys: ['shortDescription'], limit: 80 },
  { label: 'Full description', keys: ['fullDescription'], limit: 4000 },
  { label: 'Keywords', keys: ['keywords'] },
  { label: 'Categories', keys: ['category', 'categories'] },
  { label: 'Privacy policy URL', keys: ['privacyPolicyUrl'] },
];

const CONSOLE_LINKS: Record<Store, Array<{ label: string; url: string }>> = {
  apple: [
    { label: 'App Store Connect', url: 'https://appstoreconnect.apple.com/' },
    {
      label: 'Integrations · API keys',
      url: 'https://appstoreconnect.apple.com/access/integrations/api',
    },
  ],
  google: [
    { label: 'Google Cloud Console', url: 'https://console.cloud.google.com/' },
    { label: 'Play Console', url: 'https://play.google.com/console' },
  ],
};

type UnverifiedRow = {
  id: string;
  claim: string;
  until: string;
  doNot: string;
};

type PracticeView = {
  dataTypeId: string;
  status: 'verified' | 'unverified' | 'unmapped';
  apple: string;
  google: string;
  collected: boolean;
  shared: boolean;
  linkedToUser: boolean;
  usedForTracking: boolean;
  optional: boolean;
  ephemeral: boolean;
  purposes: string[];
  note: string;
};

export type ReviewPageOptions = {
  /** Credential states to show. Defaults to the live state of the local AgentShip home. */
  credentials?: CredentialStatus[];
};

/** Counter for unique element ids inside one render. */
type Ids = { next: (prefix: string) => string };

function idFactory(): Ids {
  let count = 0;
  return {
    next: (prefix) => {
      count += 1;
      return `${prefix}-${count}`;
    },
  };
}

export function writeReviewPage(manifest: PacketManifest): { path: string; url: string } {
  const dir = packetDir(manifest.id);
  writeStoreBundles(manifest, dir);
  const file = path.join(dir, 'review.html');
  writeFileSync(file, renderReviewPage(manifest, dir));
  return { path: file, url: pathToFileURL(file).href };
}

/** One ZIP per store so “Download all” works even where file:// ignores the download attribute. */
function writeStoreBundles(manifest: PacketManifest, dir: string): void {
  for (const store of manifest.stores) {
    const entries = downloadEntries(manifest, store, dir);
    if (entries.length === 0) {
      continue;
    }
    mkdirSync(path.join(dir, 'downloads'), { recursive: true });
    writeZip(path.join(dir, bundlePath(manifest, store)), entries);
  }
}

function downloadEntries(
  manifest: PacketManifest,
  store: Store,
  dir: string,
): Array<{ name: string; path: string }> {
  const names = downloadNames(manifest);
  const entries: Array<{ name: string; path: string }> = [];
  for (const asset of manifest.assets) {
    if (!slotsFor(store).includes(asset.slot)) {
      continue;
    }
    const relative = safeRelative(asset.path);
    const file = relative ? path.resolve(dir, relative) : undefined;
    if (!file || !existsSync(file)) {
      continue;
    }
    entries.push({
      name: `${slotFolder(asset.slot)}/${names.get(asset) ?? path.basename(file)}`,
      path: file,
    });
  }
  return entries;
}

function bundlePath(manifest: PacketManifest, store: Store): string {
  const app = slug(readIdentity(manifest.project).name) || 'app';
  return `downloads/${app}-${store === 'apple' ? 'app-store' : 'google-play'}-assets.zip`;
}

export function renderReviewPage(
  manifest: PacketManifest,
  packetDirectory: string,
  options: ReviewPageOptions = {},
): string {
  const submittable = isSubmittable(manifest);
  const hash = packetContentHash(manifest);
  const identity = readIdentity(manifest.project);
  const statuses = options.credentials ?? manifest.stores.map((store) => credentialStatus(store));
  const plan = actionPlan(manifest, statuses);
  const ids = idFactory();
  const parts = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(pageTitle(identity.name, submittable))}</title>`,
    `<style>${CSS}</style>`,
    '</head>',
    `<body class="${submittable ? 'sealed' : 'blocked'}">`,
    '<a class="skip" href="#listing">Skip to listing</a>',
    renderHeader(manifest, identity, hash, submittable, packetDirectory),
    renderNav(),
    '<main class="wrap">',
    renderSummary(manifest, plan, statuses),
    renderActions(plan, ids),
    renderListing(manifest, packetDirectory, ids),
    renderRisks(manifest, ids),
    renderHumanSteps(manifest),
    renderStoreAccess(manifest, statuses, ids),
    renderPrivacy(manifest, packetDirectory, ids),
    renderApproval(manifest, identity, hash),
    '</main>',
    renderFooter(manifest),
    LIGHTBOX,
    '<div id="toast" class="toast" role="status" aria-live="polite"></div>',
    '<script>',
    SCRIPT,
    '</script>',
    '</body>',
    '</html>',
    '',
  ];
  return parts.join('\n');
}

function pageTitle(name: string, submittable: boolean): string {
  const state = submittable ? 'approval required' : 'NOT SUBMITTABLE';
  return `Review ${name} — ${state}`;
}

function renderHeader(
  manifest: PacketManifest,
  identity: Identity,
  hash: string,
  submittable: boolean,
  packetDirectory: string,
): string {
  const verdict = submittable ? 'SEALED. APPROVAL REQUIRED.' : 'NOT SUBMITTABLE';
  const version = identity.version || 'version not in packet';
  const build = identity.build ? ` · build <code>${escapeHtml(identity.build)}</code>` : '';
  const icon = appIcon(manifest, packetDirectory);
  return [
    `<header class="top ${submittable ? 'ok' : 'bad'}">`,
    '<div class="top-inner">',
    '<div class="brandbar">',
    agentshipLogo(30, 'top'),
    '<span class="brand-name">AgentShip</span><span class="mcp">MCP</span>',
    '<span class="brand-sub">Store review packet</span>',
    '</div>',
    '<div class="hero">',
    icon
      ? `<img class="app-icon" src="${escapeHtml(icon)}" alt="${escapeHtml(identity.name)} icon">`
      : '',
    '<div class="hero-text">',
    `<p class="verdict">${escapeHtml(verdict)}</p>`,
    `<h1>${escapeHtml(identity.name)}</h1>`,
    `<p class="identity-line">${escapeHtml(version)}${build} · revision ${manifest.revision}</p>`,
    '</div>',
    '</div>',
    '<p class="hash-line"><span>Hash being approved</span> ',
    `<code id="header-hash">${escapeHtml(hash)}</code> ${copyButton('#header-hash', 'Copy hash')}</p>`,
    '</div>',
    '</header>',
  ].join('\n');
}

function renderNav(): string {
  const links: Array<[string, string]> = [
    ['actions', 'Action plan'],
    ['listing', 'Listing'],
    ['risks', 'Risks'],
    ['human-steps', 'Checklist'],
    ['store-access', 'Store access'],
    ['privacy', 'Privacy'],
    ['approval', 'Approval'],
  ];
  return [
    '<nav class="sections" aria-label="On this page"><div class="nav-inner">',
    ...links.map(([id, label]) => `<a href="#${id}">${escapeHtml(label)}</a>`),
    '</div></nav>',
  ].join('\n');
}

function appIcon(manifest: PacketManifest, packetDirectory: string): string | undefined {
  const asset =
    manifest.assets.find((item) => item.slot === 'apple.icon') ??
    manifest.assets.find((item) => item.slot === 'play.icon');
  const relative = asset ? safeRelative(asset.path) : undefined;
  return relative && existsSync(path.resolve(packetDirectory, relative)) ? relative : undefined;
}

function renderSummary(
  manifest: PacketManifest,
  plan: ActionItem[],
  statuses: CredentialStatus[],
): string {
  const counts = actionCounts(plan);
  const blocking = blockers(manifest.preflight).length;
  const apple = manifest.assets.filter((asset) => slotsFor('apple').includes(asset.slot)).length;
  const google = manifest.assets.filter((asset) => slotsFor('google').includes(asset.slot)).length;
  const configured = statuses.filter((status) => status.state === 'configured').length;
  const tiles: Array<{ value: string; label: string; tone: string; href: string }> = [
    {
      value: String(blocking),
      label: blocking === 1 ? 'blocker' : 'blockers',
      tone: blocking > 0 ? 'bad' : 'good',
      href: '#risks',
    },
    {
      value: String(counts.you),
      label: 'need you',
      tone: counts.you > 0 ? 'warn' : 'good',
      href: '#actions',
    },
    { value: String(counts.fixed), label: 'done for you', tone: 'good', href: '#actions' },
    {
      value: `${apple} · ${google}`,
      label: 'iOS · Android assets',
      tone: 'neutral',
      href: '#listing',
    },
    {
      value: `${configured}/${statuses.length}`,
      label: 'store APIs connected',
      tone: configured === statuses.length ? 'good' : 'neutral',
      href: '#store-access',
    },
  ];
  return [
    '<section class="summary" aria-label="Summary">',
    ...tiles.map(
      (tile) =>
        `<a class="tile ${tile.tone}" href="${tile.href}"><span class="tile-value">${escapeHtml(tile.value)}</span><span class="tile-label">${escapeHtml(tile.label)}</span></a>`,
    ),
    '</section>',
  ].join('\n');
}

function renderActions(plan: ActionItem[], ids: Ids): string {
  const groups: Array<{ owner: ActionOwner; title: string; lead: string }> = [
    {
      owner: 'you',
      title: 'Needs you',
      lead: 'Decisions, console forms and files only you have. Each has the steps.',
    },
    {
      owner: 'agent',
      title: 'Your agent can do this',
      lead: 'Ask your agent to run the tool call shown. Copy it if you drive the tools yourself.',
    },
    {
      owner: 'fixed',
      title: 'Done for you',
      lead: 'Handled while generating this packet.',
    },
  ];
  const parts = [
    '<section id="actions">',
    '<h2>Action plan</h2>',
    '<p class="lead">Everything between this packet and a live listing, grouped by who does it.</p>',
  ];
  for (const group of groups) {
    const items = plan.filter((item) => item.owner === group.owner);
    parts.push(`<div class="action-group ${group.owner}">`);
    parts.push(
      `<h3 class="group-title">${escapeHtml(group.title)} <span class="count-pill">${items.length}</span></h3>`,
    );
    parts.push(`<p class="meta">${escapeHtml(group.lead)}</p>`);
    if (items.length === 0) {
      parts.push('<p class="empty">Nothing here.</p>');
    }
    for (const item of items) {
      parts.push(actionCard(item, ids));
    }
    parts.push('</div>');
  }
  parts.push('</section>');
  return parts.join('\n');
}

function actionCard(item: ActionItem, ids: Ids): string {
  const tag =
    item.severity === 'blocker'
      ? '<span class="tag blocker">blocker</span>'
      : item.severity === 'warning'
        ? '<span class="tag warning">warning</span>'
        : '';
  const parts = [
    `<article class="action ${item.owner}" data-action="${escapeHtml(item.id)}">`,
    `<div class="action-head"><span class="check" aria-hidden="true"></span><p class="action-title">${escapeHtml(item.title)}</p>${tag}<span class="store-tag">${escapeHtml(storeTag(item.store))}</span></div>`,
    `<p class="action-detail">${escapeHtml(item.detail)}</p>`,
  ];
  if (item.steps.length > 0) {
    parts.push(
      `<ol class="steps">${item.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`,
    );
  }
  if (item.snippet) {
    const id = ids.next('snippet');
    parts.push(
      `<p class="meta snippet-label">${escapeHtml(item.snippet.label)}</p><div class="codeline"><pre id="${id}">${escapeHtml(item.snippet.text)}</pre>${copyButton(`#${id}`, 'Copy')}</div>`,
    );
  }
  if (item.tool) {
    const id = ids.next('tool');
    const call = JSON.stringify({ tool: item.tool.name, arguments: item.tool.args ?? {} });
    parts.push(
      `<div class="codeline"><code id="${id}">${escapeHtml(call)}</code>${copyButton(`#${id}`, 'Copy')}</div>`,
    );
  }
  parts.push(`<p class="meta mono">${escapeHtml(item.id)}</p>`);
  parts.push('</article>');
  return parts.join('\n');
}

function storeTag(store: ActionItem['store']): string {
  switch (store) {
    case 'apple':
      return 'App Store';
    case 'google':
      return 'Google Play';
    case 'both':
      return 'Both stores';
    case 'project':
      return 'Project';
    default:
      return assertNever(store, 'storeTag');
  }
}

function renderRisks(manifest: PacketManifest, ids: Ids): string {
  const blocking = blockers(manifest.preflight);
  const warnings = manifest.preflight.filter((item) => item.severity === 'warning');
  const parts = ['<section id="risks">', '<h2>Risks</h2>'];
  if (isSubmittable(manifest)) {
    parts.push(
      '<p class="lead">No blockers are on this packet. A dry-run does not need approval. A confirmed submit does, and only for the content hash in the header. If that hash changes, the approval is void.</p>',
    );
  } else {
    parts.push('<p class="verdict-block">NOT SUBMITTABLE</p>');
    parts.push(`<p class="lead">${escapeHtml(blockedReason(manifest, blocking))}</p>`);
  }
  parts.push(`<h3>Blockers</h3>`);
  parts.push(findingCards(blocking, 'No blockers are on this packet.', ids));
  parts.push('<h3>Warnings</h3>');
  parts.push(findingCards(warnings, 'No warnings are on this packet.', ids));
  parts.push(acknowledgedNote(manifest));
  parts.push('<h3>Risks to confirm</h3>');
  parts.push(privacyRisks(manifest));
  parts.push(snapshotRisks(manifest));
  parts.push('</section>');
  return parts.join('\n');
}

function blockedReason(manifest: PacketManifest, blocking: Finding[]): string {
  const reasons: string[] = [];
  if (manifest.stage !== 'sealed') {
    reasons.push(`Stage is ${manifest.stage}.`);
  }
  if (!manifest.submittable) {
    reasons.push('The packet is marked not submittable.');
  }
  if (blocking.length > 0) {
    const noun = blocking.length === 1 ? 'blocker' : 'blockers';
    reasons.push(`${blocking.length} ${noun}: ${blocking.map((item) => item.id).join(', ')}.`);
  }
  reasons.push(
    'Nothing will be sent to a store until these are resolved and the packet is sealed again. The action plan above says who resolves each one.',
  );
  return reasons.join(' ');
}

function findingCards(items: Finding[], empty: string, ids: Ids): string {
  if (items.length === 0) {
    return `<p class="empty">${escapeHtml(empty)}</p>`;
  }
  return items.map((item) => findingCard(item, ids)).join('\n');
}

function findingCard(item: Finding, ids: Ids): string {
  const id = ids.next('finding');
  return [
    `<article class="card ${severityClass(item.severity)}">`,
    `<p class="card-title"><code id="${id}">${escapeHtml(item.id)}</code> ${copyButton(`#${id}`, 'Copy id')} <span class="meta">${escapeHtml(item.severity)} · ${escapeHtml(item.store)}</span></p>`,
    `<p>${escapeHtml(item.message)}</p>`,
    `<p class="fix"><strong>Fix.</strong> ${escapeHtml(item.fix)}</p>`,
    '</article>',
  ].join('\n');
}

function acknowledgedNote(manifest: PacketManifest): string {
  if (manifest.acknowledgedWarningIds.length === 0) {
    return '';
  }
  return [
    '<h3>Acknowledged warnings</h3>',
    '<p>These warning ids were acknowledged at seal and are not repeated in the finding list above. Acknowledgement does not remove a blocker. The action plan keeps any step they still need.</p>',
    '<ul class="chips">',
    ...manifest.acknowledgedWarningIds.map((id) => `<li><code>${escapeHtml(id)}</code></li>`),
    '</ul>',
  ].join('\n');
}

function privacyRisks(manifest: PacketManifest): string {
  const rows = practiceViews(manifest).filter((item) => item.status !== 'verified');
  const parts = ['<h4>Unverified privacy rows on this packet</h4>'];
  if (rows.length === 0) {
    parts.push('<p>No unverified or unmapped privacy rows are on this packet.</p>');
    return parts.join('\n');
  }
  parts.push(
    '<p>These rows would be part of the privacy filing and are not verified. Treat them as risks to confirm.</p>',
  );
  for (const row of rows) {
    parts.push(
      [
        '<article class="card confirm">',
        `<p class="card-title"><code>${escapeHtml(row.dataTypeId)}</code> ${statusBadge(row.status)}</p>`,
        `<p>Apple: ${escapeHtml(row.apple)}. Google Play: ${escapeHtml(row.google)}.</p>`,
        `<p class="fix"><strong>Fix.</strong> ${escapeHtml(row.note || 'Re-read both privacy pages before treating this row as verified, or remove the practice.')}</p>`,
        '</article>',
      ].join('\n'),
    );
  }
  return parts.join('\n');
}

function snapshotRisks(manifest: PacketManifest): string {
  const rows = unverifiedRows().filter((row) => unverifiedApplies(row.id, manifest.stores));
  const parts = [
    '<details class="fold">',
    `<summary><h4>Unverified snapshot rows <span class="count-pill">${rows.length}</span></h4></summary>`,
    '<p>These snapshot entries are tagged unverified. They are risks to confirm before approving. This tool does not treat them as settled store rules.</p>',
  ];
  for (const row of rows) {
    parts.push(
      [
        '<article class="card confirm">',
        `<p class="card-title"><code>${escapeHtml(row.id)}</code> <span class="meta">unverified snapshot row</span></p>`,
        `<p>${escapeHtml(row.claim || 'No claim text is stored on this row.')}</p>`,
        `<p class="fix"><strong>Do not.</strong> ${escapeHtml(row.doNot || 'Do not enforce this row.')}</p>`,
        `<p class="meta">Clears when: ${escapeHtml(row.until || 'the source is re-read and the snapshot is updated.')}</p>`,
        '</article>',
      ].join('\n'),
    );
  }
  parts.push('</details>');
  return parts.join('\n');
}

function renderListing(manifest: PacketManifest, packetDirectory: string, ids: Ids): string {
  return [
    '<section id="listing">',
    '<h2>Listing</h2>',
    '<p>Read each store, then each locale. The table is the text that would be sent; every field has a copy button and a character count against the store limit. Under it is every image for that locale: click one to zoom, or download it. A row that says “Not in this packet” will not be sent.</p>',
    whatsNewNote(manifest),
    renderStore(manifest, 'apple', packetDirectory, ids),
    renderStore(manifest, 'google', packetDirectory, ids),
    '</section>',
  ].join('\n');
}

function whatsNewNote(manifest: PacketManifest): string {
  if (!manifest.stores.includes('apple')) {
    return '';
  }
  const locales = manifest.metadata.apple ?? {};
  const included = Object.values(locales).some((fields) => Boolean(fields.whatsNew?.trim()));
  if (included) {
    return '<p class="meta">What\'s new is included because a changelog was supplied.</p>';
  }
  return '<p class="meta">What\'s new is omitted on the first Apple version. Pass a changelog to build_metadata to include it on an update.</p>';
}

function renderStore(
  manifest: PacketManifest,
  store: Store,
  packetDirectory: string,
  ids: Ids,
): string {
  const title = storeName(store);
  const parts = [
    `<section class="store" data-store="${store}" id="store-${store}">`,
    `<div class="store-head"><h3>${escapeHtml(title)}</h3>${storeBundleLink(manifest, store, packetDirectory)}</div>`,
  ];
  if (!manifest.stores.includes(store)) {
    parts.push(
      `<p class="missing">${escapeHtml(title)} is not a target of this packet. Nothing will be submitted to that store.</p>`,
    );
    parts.push('</section>');
    return parts.join('\n');
  }
  const locales = storeLocales(manifest, store);
  const specs = fieldSpecs(store);
  const names = downloadNames(manifest);
  for (const locale of locales) {
    const fields = manifest.metadata[store]?.[locale] ?? {};
    const tableId = ids.next(`listing-${store}`);
    parts.push(`<section class="locale" data-locale="${escapeHtml(locale)}">`);
    parts.push(`<h4>${escapeHtml(locale)}</h4>`);
    parts.push(
      `<div class="sub-head"><h5>Listing text</h5><button type="button" class="btn ghost" data-copy-table="#${tableId}">Copy all fields</button></div>`,
    );
    parts.push(fieldTable(fields, specs, tableId, ids));
    parts.push('<h5>Screenshots</h5>');
    parts.push(assetStrip(manifest, store, locale, packetDirectory, names, ids));
    parts.push('</section>');
  }
  parts.push('</section>');
  return parts.join('\n');
}

function storeBundleLink(manifest: PacketManifest, store: Store, packetDirectory: string): string {
  if (!manifest.stores.includes(store)) {
    return '';
  }
  const bundle = bundlePath(manifest, store);
  if (!existsSync(path.join(packetDirectory, bundle))) {
    return '';
  }
  return `<a class="btn primary" href="${escapeHtml(bundle)}" download>Download all ${store === 'apple' ? 'iOS' : 'Android'} assets (.zip)</a>`;
}

function fieldTable(
  fields: Record<string, string>,
  specs: ListingSpec[],
  tableId: string,
  ids: Ids,
): string {
  const used = new Set<string>();
  const rows: string[] = [];
  for (const spec of specs) {
    const present = spec.keys.filter((key) => Object.hasOwn(fields, key));
    for (const key of present) {
      used.add(key);
    }
    if (present.length === 0) {
      rows.push(fieldRow(spec.label, 'Not in this packet', true, ids));
      continue;
    }
    const value = present
      .map((key) => {
        const text = fields[key] ?? '';
        return present.length > 1 ? `${key}: ${text || '(empty)'}` : text || '(empty)';
      })
      .join('\n');
    const empty = present.every((key) => (fields[key] ?? '').trim() === '');
    const raw = present.length === 1 ? (fields[present[0] ?? ''] ?? '') : value;
    rows.push(fieldRow(spec.label, value, empty, ids, empty ? undefined : counter(raw, spec)));
  }
  for (const [key, value] of Object.entries(fields)) {
    if (!used.has(key)) {
      rows.push(fieldRow(key, value || '(empty)', value.trim() === '', ids));
    }
  }
  return `<table class="fields" id="${tableId}">${rows.join('')}</table>`;
}

function counter(value: string, spec: ListingSpec): string | undefined {
  if (!spec.limit) {
    return undefined;
  }
  const used = spec.bytes ? Buffer.byteLength(value, 'utf8') : [...value].length;
  const over = used > spec.limit;
  const unit = spec.bytes ? ' bytes' : '';
  return `<span class="counter ${over ? 'over' : ''}">${used}/${spec.limit}${unit}</span>`;
}

function fieldRow(
  label: string,
  value: string,
  missing: boolean,
  ids: Ids,
  count?: string,
): string {
  const cell = missing ? 'missing' : 'value';
  if (missing) {
    return `<tr><th scope="row">${escapeHtml(label)}</th><td class="${cell}">${escapeHtml(value)}</td></tr>`;
  }
  const id = ids.next('field');
  return `<tr data-label="${escapeHtml(label)}"><th scope="row">${escapeHtml(label)}${count ? `<br>${count}` : ''}</th><td class="${cell}"><div class="field"><div class="field-text" id="${id}">${escapeHtml(value)}</div>${copyButton(`#${id}`, 'Copy')}</div></td></tr>`;
}

function assetStrip(
  manifest: PacketManifest,
  store: Store,
  locale: string,
  packetDirectory: string,
  names: Map<Asset, string>,
  ids: Ids,
): string {
  const assets = manifest.assets.filter(
    (asset) => asset.locale === locale && slotsFor(store).includes(asset.slot),
  );
  if (assets.length === 0) {
    return '<p class="missing">No screenshots for this locale.</p>';
  }
  const parts: string[] = [];
  for (const slot of slotsFor(store)) {
    const group = assets.filter((asset) => asset.slot === slot);
    if (group.length === 0) {
      continue;
    }
    const first = group[0];
    parts.push(
      `<div class="slot-group"><h6>${escapeHtml(slotLabel(slot))} <span class="meta">${group.length} · ${first?.width}×${first?.height}</span></h6>`,
    );
    if (slot === 'apple.product_page_header' || slot === 'apple.search_results') {
      const variants = [...new Set(group.map((asset) => asset.variant).filter(Boolean))];
      if (variants.length > 1) {
        const picked = manifest.creativePicks?.[`${slot}:${locale}`];
        const lines = variants
          .map((variant) => {
            const id = ids.next('pick');
            const call = JSON.stringify({
              tool: 'record_creative_pick',
              arguments: { slot, locale, variant },
            });
            return `<div class="codeline"><code id="${id}">${escapeHtml(call)}</code>${copyButton(`#${id}`, `Pick variant ${String(variant).toUpperCase()}`)}</div>`;
          })
          .join('');
        parts.push(
          `<p class="meta">Two art directions were rendered. Pick one with your agent, then re-seal${picked ? ` — currently picked: <strong>${escapeHtml(picked.toUpperCase())}</strong>` : ''}:</p>${lines}`,
        );
      }
    }
    parts.push(
      `<div class="strip ${figureClass(slot)}-strip">${group
        .map((asset) =>
          assetFigure(
            asset,
            packetDirectory,
            `${store}-${locale}`,
            names.get(asset) ?? '',
            asset.variant
              ? manifest.creativePicks?.[`${asset.slot}:${asset.locale}`] === asset.variant
              : false,
          ),
        )
        .join('')}</div></div>`,
    );
  }
  return parts.join('');
}

function assetFigure(
  asset: Asset,
  packetDirectory: string,
  gallery: string,
  downloadName: string,
  picked = false,
): string {
  const relative = safeRelative(asset.path);
  const file = relative ? path.resolve(packetDirectory, relative) : undefined;
  const present = Boolean(file && existsSync(file));
  const label = `${slotLabel(asset.slot)}, ${asset.locale}, ${asset.width}×${asset.height}`;
  const alpha = asset.hasAlpha ? 'alpha' : 'no alpha';
  const actions =
    relative && present
      ? `<div class="fig-actions"><button type="button" class="btn ghost small" data-zoom="${escapeHtml(relative)}">Zoom</button><a class="btn ghost small" href="${escapeHtml(relative)}" download="${escapeHtml(downloadName)}">Download</a></div>`
      : '';
  const caption = [
    `<figcaption>`,
    `<div class="fig-title">${escapeHtml(slotLabel(asset.slot))} · ${escapeHtml(asset.locale)}</div>`,
    asset.variant
      ? `<div class="meta"><span class="badge variant">Variant ${asset.variant.toUpperCase()}${asset.variantLabel ? ` · ${escapeHtml(asset.variantLabel)}` : ''}</span>${picked ? ' <span class="badge verified">Picked</span>' : ''}</div>`
      : '',
    `<div class="meta">${asset.width}×${asset.height} · ${escapeHtml(asset.format)} · ${alpha}</div>`,
    asset.captionSharedFrom
      ? `<div class="meta">Caption shared from ${escapeHtml(asset.captionSharedFrom)}</div>`
      : '',
    actions,
    `<details class="fig-more"><summary>File details</summary><div class="meta mono">sha256 ${escapeHtml(asset.sha256)}</div>${relative ? `<div class="meta mono">${escapeHtml(relative)}</div>` : ''}</details>`,
    `</figcaption>`,
  ].join('');
  const media =
    relative && present
      ? `<button type="button" class="thumb" data-zoom="${escapeHtml(relative)}" data-gallery="${escapeHtml(gallery)}" data-download="${escapeHtml(downloadName)}" data-caption="${escapeHtml(label)}" aria-label="Zoom ${escapeHtml(label)}"><img src="${escapeHtml(relative)}" alt="${escapeHtml(label)}" loading="lazy"></button>`
      : `<p class="missing">${escapeHtml(relative ? `File missing: ${relative}` : 'Asset path is not inside the packet.')}</p>`;
  return `<figure class="${figureClass(asset.slot)}">${media}${caption}</figure>`;
}

/** Friendly file names: app-slot-locale-n.png, numbered within slot and locale. */
function downloadNames(manifest: PacketManifest): Map<Asset, string> {
  const app = slug(readIdentity(manifest.project).name) || 'app';
  const counts = new Map<string, number>();
  const names = new Map<Asset, string>();
  for (const asset of manifest.assets) {
    const key = `${asset.slot}:${asset.locale}`;
    const index = (counts.get(key) ?? 0) + 1;
    counts.set(key, index);
    const single = asset.slot === 'play.icon' || asset.slot === 'apple.icon';
    const extension = asset.format === 'jpeg' ? 'jpg' : 'png';
    names.set(
      asset,
      `${app}-${slotFolder(asset.slot)}-${slug(asset.locale)}${single ? '' : `-${index}`}${asset.variant ? `-variant-${asset.variant}` : ''}.${extension}`,
    );
  }
  return names;
}

function renderStoreAccess(
  manifest: PacketManifest,
  statuses: CredentialStatus[],
  ids: Ids,
): string {
  const guides = credentialGuides().filter((guide) => manifest.stores.includes(guide.store));
  const parts = [
    '<section id="store-access">',
    '<h2>Store API access <span class="tag optional">optional</span></h2>',
    '<p class="lead">With an API key per store, your agent can upload this packet and submit it for you. Without one, the packet is still complete and the console steps stay manual. Keys stay on your machine: AgentShip keeps the key file path, never the key, and never writes it into a packet.</p>',
    '<div class="split">',
  ];
  for (const guide of guides) {
    const status = statuses.find((item) => item.store === guide.store);
    parts.push(accessCard(guide, status, ids));
  }
  parts.push('</div>', '</section>');
  return parts.join('\n');
}

function accessCard(
  guide: CredentialGuide,
  status: CredentialStatus | undefined,
  ids: Ids,
): string {
  const state = status?.state ?? 'missing';
  const pill =
    state === 'configured'
      ? `<span class="pill good">Connected${status?.identity ? ` · ${escapeHtml(status.identity)}` : ''}${status?.source ? ` · ${status.source}` : ''}</span>`
      : state === 'invalid'
        ? '<span class="pill bad">Key not usable</span>'
        : '<span class="pill neutral">Not connected</span>';
  const toolId = ids.next('access-tool');
  const envId = ids.next('access-env');
  const env = Object.entries(guide.provide.env)
    .map(([key, value]) => `export ${key}="${value}"`)
    .join('\n');
  const parts = [
    `<article class="access access-${state}" data-access="${guide.store}">`,
    `<div class="access-head"><h3>${escapeHtml(storeName(guide.store))} · ${escapeHtml(guide.title)}</h3>${pill}</div>`,
  ];
  if (state === 'invalid' && status) {
    parts.push(
      `<ul class="problems">${status.problems.map((problem) => `<li>${escapeHtml(problem)}</li>`).join('')}</ul>`,
    );
  }
  parts.push(
    `<p class="meta">Unlocks: ${escapeHtml(guide.unlocks.join('; '))}.</p>`,
    `<p class="links">${CONSOLE_LINKS[guide.store].map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(link.label)} ↗</a>`).join(' ')}</p>`,
    `<details class="fold" ${state === 'configured' ? '' : 'open'}><summary>How to generate it</summary>`,
    `<ol class="steps">${guide.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`,
    '<p class="meta">Then tell your agent, or call the tool yourself:</p>',
    `<div class="codeline"><code id="${toolId}">${escapeHtml(JSON.stringify({ tool: 'configure_store_credentials', arguments: guide.provide.tool }))}</code>${copyButton(`#${toolId}`, 'Copy')}</div>`,
    '<p class="meta">Or set environment variables (they take precedence):</p>',
    `<div class="codeline"><pre id="${envId}">${escapeHtml(env)}</pre>${copyButton(`#${envId}`, 'Copy')}</div>`,
    `<ul class="notes">${guide.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`,
    '</details>',
    '</article>',
  );
  return parts.join('\n');
}

function renderPrivacy(manifest: PacketManifest, packetDirectory: string, ids: Ids): string {
  const views = practiceViews(manifest);
  const sheet = manifest.privacy.appleSheet;
  const status = typeof sheet.status === 'string' ? sheet.status : 'unknown';
  const writeEndpoint = typeof sheet.writeEndpoint === 'string' ? sheet.writeEndpoint : 'unknown';
  const csvId = ids.next('csv');
  const csvFile = existsSync(path.join(packetDirectory, 'play-data-safety.csv'))
    ? ' <a class="btn ghost small" href="play-data-safety.csv" download>Download CSV</a>'
    : '';
  const parts = [
    '<section id="privacy">',
    '<h2>Privacy</h2>',
    `<p>Privacy confirmed at seal: <strong>${manifest.privacy.confirmed ? 'yes' : 'no'}</strong>. Filing mode: ${escapeHtml(manifest.privacy.filing)}. Apple sheet status: ${escapeHtml(status)}. Apple write endpoint: ${escapeHtml(writeEndpoint)}. An unverified row is a warning to confirm, not a verified answer.</p>`,
    '<div class="split">',
    '<div class="panel">',
    '<h3>Apple Privacy Labels</h3>',
    `<p class="meta">${escapeHtml(applePrivacyNote(manifest))}</p>`,
    privacyTable(views, 'apple'),
    '</div>',
    '<div class="panel">',
    '<h3>Play Data Safety</h3>',
    '<p class="meta">Play answers are the mapped practice plus the CSV. Unverified rows are not a Play import.</p>',
    privacyTable(views, 'google'),
    '</div>',
    '</div>',
    '<details class="fold">',
    `<summary>Play Data safety CSV on this packet</summary>`,
    `<div class="sub-head"><span class="meta">Paste into Play Console or import the file.</span><span>${copyButton(`#${csvId}`, 'Copy CSV')}${csvFile}</span></div>`,
    `<pre id="${csvId}">${escapeHtml(manifest.privacy.playCsv || '(empty)')}</pre>`,
    '</details>',
    '</section>',
  ];
  return parts.join('\n');
}

function privacyTable(views: PracticeView[], store: Store): string {
  if (views.length === 0) {
    return '<p>No privacy practices are on this packet. Nothing will be filed for this store.</p>';
  }
  const head =
    store === 'apple'
      ? '<tr><th>Data type</th><th>Status</th><th>Apple label</th><th>Collected</th><th>Linked to user</th><th>Tracking</th><th>Purposes</th></tr>'
      : '<tr><th>Data type</th><th>Status</th><th>Play label</th><th>Collected</th><th>Shared</th><th>Optional</th><th>Ephemeral</th><th>Purposes</th></tr>';
  const body = views
    .map((view) => (store === 'apple' ? applePrivacyRow(view) : googlePrivacyRow(view)))
    .join('');
  return `<div class="scroll"><table class="privacy">${head}${body}</table></div>`;
}

function applePrivacyRow(view: PracticeView): string {
  return `<tr><td><code>${escapeHtml(view.dataTypeId)}</code></td><td>${statusBadge(view.status)}</td><td>${escapeHtml(view.apple)}</td><td>${yesNo(view.collected)}</td><td>${yesNo(view.linkedToUser)}</td><td>${yesNo(view.usedForTracking)}</td><td>${escapeHtml(view.purposes.join(', ') || 'none')}</td></tr>`;
}

function googlePrivacyRow(view: PracticeView): string {
  return `<tr><td><code>${escapeHtml(view.dataTypeId)}</code></td><td>${statusBadge(view.status)}</td><td>${escapeHtml(view.google)}</td><td>${yesNo(view.collected)}</td><td>${yesNo(view.shared)}</td><td>${yesNo(view.optional)}</td><td>${yesNo(view.ephemeral)}</td><td>${escapeHtml(view.purposes.join(', ') || 'none')}</td></tr>`;
}

function renderHumanSteps(manifest: PacketManifest): string {
  const steps = humanSteps(manifest);
  const parts = [
    '<section id="human-steps">',
    '<h2>Manual console checklist</h2>',
    '<p>Finish these in the store console before approving. This tool does not post them.</p>',
  ];
  if (steps.length === 0) {
    parts.push('<p>No extra console steps are on this packet.</p>');
  } else {
    for (const step of steps) {
      parts.push(
        [
          '<article class="card confirm">',
          `<p class="card-title"><code>${escapeHtml(step.title)}</code></p>`,
          `<p>${escapeHtml(step.detail)}</p>`,
          '</article>',
        ].join('\n'),
      );
    }
  }
  if (manifest.review?.name) {
    parts.push(
      `<p class="meta">Review contact sent to App Store Connect: <span id="review-contact">${escapeHtml(manifest.review.name)}, ${escapeHtml(manifest.review.email)}, ${escapeHtml(manifest.review.phone)}</span> ${copyButton('#review-contact', 'Copy')}. The demo password is not in this list.</p>`,
    );
  }
  parts.push('</section>');
  return parts.join('\n');
}

function applePrivacyNote(manifest: PacketManifest): string {
  const attestation = manifest.privacy.appleAttestation;
  if (attestation?.entered) {
    return `The Apple privacy nutrition label is an attestation recorded at ${attestation.at}. The tool did not read the label back and did not write the label.`;
  }
  return 'Apple answers stay a checklist until a write endpoint is verified. The labels below are the mapped sheet, not an API confirmation.';
}

function humanSteps(manifest: PacketManifest): Array<{ title: string; detail: string }> {
  const steps: Array<{ title: string; detail: string }> = [];
  if (manifest.stores.includes('apple')) {
    const attestation = manifest.privacy.appleAttestation;
    steps.push(
      attestation?.entered
        ? {
            title: 'privacy.answers.checklist',
            detail: `The Apple privacy nutrition label is an attestation recorded at ${attestation.at}. The tool did not read the label back and did not write the label. Seal this packet only after you have checked that wording.`,
          }
        : {
            title: 'privacy.answers.checklist',
            detail:
              'Enter the Apple privacy nutrition label in App Store Connect, then seal again with privacyAnswersEntered. This tool does not write the label.',
          },
    );
  }
  if (manifest.stores.includes('google') && !playCsvIsImportable(manifest.privacy.playCsv)) {
    steps.push({
      title: 'privacy.data_safety',
      detail:
        'Play Data safety is unfinished. The listing can still be committed. Submit stays unfinished until you file the form in Play Console and pass playDataSafetyFiled, or until the packet CSV is marked importable and posted.',
    });
  }
  for (const item of manifest.preflight.filter(
    (entry) => entry.id === 'locale.draft_translation',
  )) {
    steps.push({
      title: item.id,
      detail: `${item.message} ${item.fix}`,
    });
  }
  for (const item of checklistStepsFor(manifest.consoleChecklist, 'apple')) {
    steps.push(item);
  }
  for (const item of checklistStepsFor(manifest.consoleChecklist, 'google')) {
    if (!steps.some((step) => step.title === item.title)) {
      steps.push(item);
    }
  }
  if (
    manifest.stores.includes('apple') &&
    (manifest.requiresLogin || manifest.review?.demoUsername)
  ) {
    const username = manifest.review?.demoUsername;
    steps.push({
      title: 'review.demo_password.paste',
      detail: username
        ? `Paste the demo password for ${username} in App Store Connect. The packet stores it as [redacted] and does not send it.`
        : 'Paste the demo password in App Store Connect. The packet stores it as [redacted] and does not send it.',
    });
  }
  return steps;
}

function renderApproval(manifest: PacketManifest, identity: Identity, hash: string): string {
  const same = hash === manifest.id;
  const hashNote = same
    ? 'For this unmodified packet, the content hash equals the packet id. Approval is bound to this value.'
    : 'The content hash does not equal the packet id. The stored manifest changed after seal. Approval is bound to the content hash, not the id.';
  const payload = JSON.stringify(
    { packetId: manifest.id, decision: 'approved', packetHash: hash },
    null,
    2,
  );
  const rejected = JSON.stringify(
    { packetId: manifest.id, decision: 'rejected', packetHash: hash },
    null,
    2,
  );
  const rows: Array<[string, string]> = [
    ['App', identity.name],
    ['Version', identity.version || 'not in packet'],
    ['Build', identity.build || 'not in packet'],
    ['Packet id', manifest.id],
    ['Stage', manifest.stage],
    ['Submittable', manifest.submittable ? 'yes' : 'no'],
    ['Stores', manifest.stores.join(', ') || 'none'],
  ];
  return [
    '<section id="approval">',
    '<h2>Approval</h2>',
    '<p class="lead">This page cannot record the decision. It is a local file opened from file://, and that origin cannot write into the packet store. Call the MCP tool <code>record_review_decision</code> with the hash below, or tell your agent “approve”.</p>',
    `<p class="approve-hash">Hash being approved <code id="packet-hash">${escapeHtml(hash)}</code> ${copyButton('#packet-hash', 'Copy hash')}</p>`,
    `<p>${escapeHtml(hashNote)}</p>`,
    '<dl class="facts">',
    ...rows.map(
      ([label, value]) =>
        `<div><dt>${escapeHtml(label)}</dt><dd><code>${escapeHtml(value)}</code></dd></div>`,
    ),
    '</dl>',
    '<div class="split">',
    '<div class="panel">',
    '<h3>Approve this hash</h3>',
    `<textarea id="approval-payload" readonly>${escapeHtml(payload)}</textarea>`,
    '<p><button type="button" class="btn primary" id="copy-approval" data-copy="#approval-payload">Copy approval payload</button> <span id="copy-note" class="meta">The payload stays selectable if the browser blocks the clipboard.</span></p>',
    '</div>',
    '<div class="panel">',
    '<h3>Reject this hash</h3>',
    `<pre id="reject-payload">${escapeHtml(rejected)}</pre>`,
    `<p>${copyButton('#reject-payload', 'Copy rejection payload')}</p>`,
    '</div>',
    '</div>',
    '</section>',
  ].join('\n');
}

function renderFooter(manifest: PacketManifest): string {
  return [
    '<footer class="foot"><div class="foot-inner">',
    agentshipLogo(22, 'foot'),
    `<span>Generated by <strong>AgentShip MCP</strong> ${escapeHtml(manifest.toolVersion)} · snapshot ${escapeHtml(manifest.snapshotVersion)} · revision ${manifest.revision}${manifest.createdAt ? ` · sealed ${escapeHtml(manifest.createdAt)}` : ''}</span>`,
    '</div></footer>',
  ].join('\n');
}

function copyButton(target: string, label: string): string {
  return `<button type="button" class="copy" data-copy="${escapeHtml(target)}" aria-label="${escapeHtml(label)}">${escapeHtml(label)}</button>`;
}

function practiceViews(manifest: PacketManifest): PracticeView[] {
  const snapshotRows = new Map(
    (loadSnapshot().data_type_map?.rows ?? []).map((row) => [row.id, row]),
  );
  return manifest.privacy.practices.map((practice) => {
    const row = snapshotRows.get(practice.dataTypeId);
    const status =
      row?.status === 'verified' || row?.status === 'unverified' ? row.status : 'unmapped';
    return {
      dataTypeId: practice.dataTypeId,
      status,
      apple: endpointText(row?.apple),
      google: endpointText(row?.google),
      collected: practice.collected,
      shared: practice.shared,
      linkedToUser: practice.linkedToUser,
      usedForTracking: practice.usedForTracking,
      optional: practice.optional,
      ephemeral: practice.ephemeral,
      purposes: practice.purposes,
      note: row?.note?.trim() ?? '',
    };
  });
}

function endpointText(value: { category?: string; label?: string } | undefined): string {
  if (!value?.label) {
    return 'missing';
  }
  return value.category ? `${value.category} / ${value.label}` : value.label;
}

function unverifiedRows(): UnverifiedRow[] {
  return loadSnapshot().unverified.map((item) => {
    const row = item as { id: string; claim?: unknown; until?: unknown; do_not?: unknown };
    return {
      id: item.id,
      claim: typeof row.claim === 'string' ? row.claim.trim() : '',
      until: typeof row.until === 'string' ? row.until.trim() : '',
      doNot: typeof row.do_not === 'string' ? row.do_not.trim() : '',
    };
  });
}

function unverifiedApplies(id: string, stores: Store[]): boolean {
  switch (id) {
    case 'apple_marketing_icon':
    case 'apple_create_app_record_api':
    case 'apple_privacy_write_api':
    case 'apple_state_attribute_name':
    case 'guideline_5_1_1_wording':
      return stores.includes('apple');
    case 'play_review_status_field':
    case 'play_character_counter':
      return stores.includes('google');
    case 'privacy_crosswalk_unverified_rows':
      return true;
    default:
      return true;
  }
}

function storeLocales(manifest: PacketManifest, store: Store): string[] {
  const fromAssets = manifest.assets
    .filter((asset) => slotsFor(store).includes(asset.slot))
    .map((asset) => asset.locale);
  const names = [...new Set([...Object.keys(manifest.metadata[store] ?? {}), ...fromAssets])];
  if (names.length > 0) {
    return names;
  }
  return manifest.locales;
}

function fieldSpecs(store: Store): ListingSpec[] {
  switch (store) {
    case 'apple':
      return APPLE_FIELDS;
    case 'google':
      return GOOGLE_FIELDS;
    default:
      return assertNever(store, 'fieldSpecs');
  }
}

function slotsFor(store: Store): AssetSlot[] {
  switch (store) {
    case 'apple':
      return [
        'apple.iphone',
        'apple.ipad',
        'apple.icon',
        'apple.product_page_header',
        'apple.search_results',
      ];
    case 'google':
      return ['play.phone', 'play.tablet7', 'play.tablet10', 'play.feature_graphic', 'play.icon'];
    default:
      return assertNever(store, 'slotsFor');
  }
}

function slotLabel(slot: AssetSlot): string {
  switch (slot) {
    case 'apple.iphone':
      return 'iPhone screenshot';
    case 'apple.ipad':
      return 'iPad screenshot';
    case 'apple.icon':
      return 'App Store icon';
    case 'apple.product_page_header':
      return 'Product page header';
    case 'apple.search_results':
      return 'Search results';
    case 'play.phone':
      return 'Phone screenshot';
    case 'play.tablet7':
      return '7-inch tablet screenshot';
    case 'play.tablet10':
      return '10-inch tablet screenshot';
    case 'play.feature_graphic':
      return 'Feature graphic';
    case 'play.icon':
      return 'Icon';
    default:
      return assertNever(slot, 'slotLabel');
  }
}

function slotFolder(slot: AssetSlot): string {
  switch (slot) {
    case 'apple.iphone':
      return 'iphone';
    case 'apple.ipad':
      return 'ipad';
    case 'apple.icon':
      return 'app-store-icon';
    case 'apple.product_page_header':
      return 'product-page-header';
    case 'apple.search_results':
      return 'search-results';
    case 'play.phone':
      return 'phone';
    case 'play.tablet7':
      return 'tablet-7in';
    case 'play.tablet10':
      return 'tablet-10in';
    case 'play.feature_graphic':
      return 'feature-graphic';
    case 'play.icon':
      return 'play-icon';
    default:
      return assertNever(slot, 'slotFolder');
  }
}

function figureClass(slot: AssetSlot): string {
  switch (slot) {
    case 'play.feature_graphic':
      return 'feature';
    case 'play.icon':
    case 'apple.icon':
    case 'apple.product_page_header':
    case 'apple.search_results':
      return 'feature';
    case 'apple.iphone':
    case 'apple.ipad':
    case 'play.phone':
    case 'play.tablet7':
    case 'play.tablet10':
      return 'shot';
    default:
      return assertNever(slot, 'figureClass');
  }
}

function storeName(store: Store): string {
  switch (store) {
    case 'apple':
      return 'App Store';
    case 'google':
      return 'Google Play';
    default:
      return assertNever(store, 'storeName');
  }
}

function severityClass(severity: Severity): string {
  switch (severity) {
    case 'blocker':
      return 'blocker';
    case 'warning':
      return 'warning';
    default:
      return assertNever(severity, 'severityClass');
  }
}

function statusBadge(status: PracticeView['status']): string {
  switch (status) {
    case 'verified':
      return '<span class="badge verified">verified</span>';
    case 'unverified':
      return '<span class="badge unverified">unverified</span>';
    case 'unmapped':
      return '<span class="badge unmapped">unmapped</span>';
    default:
      return assertNever(status, 'statusBadge');
  }
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

function isSubmittable(manifest: PacketManifest): boolean {
  return (
    manifest.stage === 'sealed' && manifest.submittable && blockers(manifest.preflight).length === 0
  );
}

type Identity = { name: string; version: string; build: string };

function readIdentity(project: Record<string, unknown>): Identity {
  const identity = record(project.identity);
  return {
    name: text(identity?.displayName) || 'App',
    version: text(identity?.version),
    build: text(identity?.buildNumber),
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function safeRelative(relative: string): string | undefined {
  if (relative.includes('\\') || path.isAbsolute(relative) || relative.split('/').includes('..')) {
    return undefined;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(relative)) {
    return undefined;
  }
  return relative;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const LIGHTBOX = [
  '<div id="lightbox" class="lightbox" hidden role="dialog" aria-modal="true" aria-label="Image viewer">',
  '<div class="lb-bar">',
  '<span id="lb-caption" class="lb-caption"></span>',
  '<span class="lb-tools">',
  '<button type="button" class="lb-btn" data-lb="prev" aria-label="Previous image">‹</button>',
  '<button type="button" class="lb-btn" data-lb="next" aria-label="Next image">›</button>',
  '<button type="button" class="lb-btn" data-lb="out" aria-label="Zoom out">−</button>',
  '<button type="button" class="lb-btn" data-lb="fit" aria-label="Fit to screen" id="lb-scale">Fit</button>',
  '<button type="button" class="lb-btn" data-lb="in" aria-label="Zoom in">+</button>',
  '<button type="button" class="lb-btn" data-lb="actual" aria-label="Actual size">1:1</button>',
  '<a id="lb-download" class="lb-btn wide" href="#" download>Download</a>',
  '<button type="button" class="lb-btn" data-lb="close" aria-label="Close">✕</button>',
  '</span>',
  '</div>',
  '<div id="lb-stage" class="lb-stage"><img id="lb-img" alt=""></div>',
  '</div>',
].join('\n');

const CSS = `
:root {
  color-scheme: light;
  --bg: #f5f4f0; --panel: #ffffff; --ink: #17140f; --muted: #5d574d; --line: #e6e1d7;
  --brand: #f0592a; --brand-ink: #b8360f; --good: #18794e; --good-bg: #e6f4ec;
  --warn: #8a4b00; --warn-bg: #fff4e0; --bad: #a3271b; --bad-bg: #fdeceb;
  --radius: 14px; --shadow: 0 1px 2px rgba(23,20,15,.06), 0 4px 16px rgba(23,20,15,.05);
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; border-radius: 6px; }
a { color: var(--brand-ink); }
.skip { position: absolute; left: 8px; top: -48px; background: #fff; color: var(--ink); padding: 8px 12px; }
.skip:focus { top: 8px; z-index: 20; }
.wrap { max-width: 1180px; margin: 0 auto; padding: 8px 24px 64px; }
.top { background: radial-gradient(1200px 320px at 85% -40%, rgba(240,89,42,.35), transparent 60%), #15120e; color: #f6f3ec; }
.top.bad { background: radial-gradient(1200px 320px at 85% -40%, rgba(255,120,100,.35), transparent 60%), #5d1610; }
.top-inner { max-width: 1180px; margin: 0 auto; padding: 18px 24px 20px; }
.brandbar { display: flex; align-items: center; gap: 10px; }
.brand-name { font-weight: 750; letter-spacing: -.01em; font-size: 1.02rem; }
.mcp { font: 700 .68rem/1 var(--mono); letter-spacing: .08em; padding: 4px 6px; border-radius: 6px; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.22); }
.brand-sub { margin-left: auto; color: rgba(246,243,236,.7); font-size: .88rem; }
.hero { display: flex; align-items: center; gap: 18px; margin-top: 18px; }
.app-icon { width: 76px; height: 76px; border-radius: 18px; box-shadow: 0 6px 20px rgba(0,0,0,.35); background: #fff; }
.top h1 { margin: 0; font-size: 2rem; letter-spacing: -.02em; line-height: 1.1; }
.verdict { margin: 0 0 4px; font-size: .78rem; font-weight: 800; letter-spacing: .12em; color: #ffb59b; }
.top.bad .verdict { color: #ffd2c9; }
.identity-line { margin: 4px 0 0; color: rgba(246,243,236,.82); }
.identity-line code { color: #fff; }
.hash-line { margin: 16px 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: .86rem; color: rgba(246,243,236,.75); }
.hash-line code { color: #fff; background: rgba(255,255,255,.08); padding: 3px 8px; border-radius: 6px; word-break: break-all; }
.hash-line .copy { color: #fff; border-color: rgba(255,255,255,.3); background: transparent; }
nav.sections { position: sticky; top: 0; z-index: 10; background: rgba(245,244,240,.9); backdrop-filter: saturate(1.4) blur(10px); border-bottom: 1px solid var(--line); }
.nav-inner { max-width: 1180px; margin: 0 auto; padding: 0 24px; display: flex; gap: 4px; overflow-x: auto; }
nav.sections a { color: var(--muted); text-decoration: none; padding: 12px 10px; font-weight: 600; font-size: .9rem; white-space: nowrap; border-bottom: 2px solid transparent; }
nav.sections a:hover { color: var(--ink); border-bottom-color: var(--brand); }
section { margin-top: 36px; scroll-margin-top: 56px; }
h2 { margin: 0 0 8px; font-size: 1.45rem; letter-spacing: -.015em; }
h3 { margin: 20px 0 8px; font-size: 1.08rem; }
h4 { margin: 16px 0 6px; font-size: 1rem; }
h5 { margin: 14px 0 6px; font-size: .78rem; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
h6 { margin: 12px 0 8px; font-size: .9rem; }
.lead { font-size: 1.02rem; color: #2c2822; max-width: 72ch; }
.meta { color: var(--muted); font-size: .85rem; }
.mono { font-family: var(--mono); font-size: .78rem; word-break: break-all; }
.empty { color: var(--muted); font-style: italic; }
.missing { color: #7a3410; font-weight: 600; }
.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 22px; }
.tile { display: flex; flex-direction: column; gap: 2px; padding: 14px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); text-decoration: none; color: var(--ink); }
.tile-value { font-size: 1.6rem; font-weight: 750; letter-spacing: -.02em; }
.tile-label { color: var(--muted); font-size: .85rem; }
.tile.good .tile-value { color: var(--good); }
.tile.warn .tile-value { color: var(--warn); }
.tile.bad .tile-value { color: var(--bad); }
.action-group { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); padding: 6px 18px 14px; margin-top: 14px; }
.action-group.you { border-top: 4px solid var(--brand); }
.action-group.agent { border-top: 4px solid #2563eb; }
.action-group.fixed { border-top: 4px solid var(--good); }
.group-title { display: flex; align-items: center; gap: 8px; }
.count-pill { display: inline-block; min-width: 1.6em; text-align: center; padding: 1px 8px; border-radius: 999px; background: #efece5; font-size: .78rem; font-weight: 700; color: var(--muted); }
.action { border-top: 1px solid var(--line); padding: 12px 0 6px; }
.action-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.action-title { margin: 0; font-weight: 650; flex: 1 1 260px; }
.check { width: 18px; height: 18px; border-radius: 50%; border: 2px solid #c9c2b4; flex: none; }
.action.fixed .check { border-color: var(--good); background: var(--good) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.5l2.5 2.5L12 5.5' fill='none' stroke='white' stroke-width='2'/%3E%3C/svg%3E") center/12px no-repeat; }
.action.agent .check { border-color: #2563eb; }
.action.you .check { border-color: var(--brand); }
.action-detail { margin: 6px 0 4px 28px; color: #3a352d; }
.action .steps, .action .codeline, .action .meta { margin-left: 28px; }
.snippet-label { margin: 8px 0 -4px; }
.steps { margin: 6px 0; padding-left: 22px; }
.steps li { margin: 3px 0; }
.tag, .store-tag, .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: .72rem; font-weight: 700; letter-spacing: .02em; }
.store-tag { background: #f1eee8; color: var(--muted); }
.tag.blocker { background: var(--bad-bg); color: var(--bad); }
.tag.warning { background: var(--warn-bg); color: var(--warn); }
.tag.optional { background: #e8efff; color: #1d4ed8; vertical-align: middle; }
.pill.good { background: var(--good-bg); color: var(--good); }
.pill.bad { background: var(--bad-bg); color: var(--bad); }
.pill.neutral { background: #f1eee8; color: var(--muted); }
.codeline { display: flex; align-items: flex-start; gap: 8px; background: #faf8f4; border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; margin: 8px 0; }
.codeline code, .codeline pre { flex: 1; margin: 0; padding: 0; border: 0; background: none; font: .8rem/1.5 var(--mono); white-space: pre-wrap; word-break: break-all; min-height: 0; }
.verdict-block { display: inline-block; margin: 0 0 8px; padding: 8px 12px; border-radius: 8px; background: var(--bad); color: #fff; font-weight: 750; letter-spacing: .04em; }
.card { background: var(--panel); border: 1px solid var(--line); border-left: 5px solid #8f877a; border-radius: 10px; padding: 10px 14px; margin: 8px 0; }
.card.blocker { border-left-color: var(--bad); background: var(--bad-bg); }
.card.warning { border-left-color: #c77700; background: var(--warn-bg); }
.card.confirm { border-left-color: #b7791f; background: #fffaf0; }
.card p { margin: 4px 0; }
.card-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fix { margin-top: 6px; }
.chips { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chips li { background: var(--panel); border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; }
.store { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); padding: 4px 20px 18px; margin-top: 18px; min-width: 0; }
.store-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.store-head h3 { font-size: 1.25rem; }
.locale { margin-top: 10px; }
.sub-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
table { width: 100%; border-collapse: collapse; background: var(--panel); margin: 6px 0 14px; }
th, td { text-align: left; vertical-align: top; border-bottom: 1px solid #efebe3; padding: 10px 10px; }
th { width: 13rem; color: #2f2a24; font-weight: 650; }
td { white-space: pre-wrap; }
td.missing { color: #9a8f80; font-weight: 500; font-style: italic; }
.field { display: flex; gap: 10px; align-items: flex-start; }
.field-text { flex: 1; min-width: 0; white-space: pre-wrap; word-break: break-word; }
.counter { display: inline-block; margin-top: 4px; font: 600 .72rem/1 var(--mono); color: var(--good); background: var(--good-bg); padding: 3px 6px; border-radius: 6px; }
.counter.over { color: var(--bad); background: var(--bad-bg); }
.scroll { overflow-x: auto; }
.btn, .copy { display: inline-flex; align-items: center; gap: 6px; font: 600 .8rem/1 inherit; padding: 7px 11px; border-radius: 8px; border: 1px solid #d6cfc2; background: #fff; color: var(--ink); cursor: pointer; text-decoration: none; white-space: nowrap; }
.btn:hover, .copy:hover { border-color: var(--ink); }
.btn.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.btn.primary:hover { background: #000; }
.btn.small, .copy { padding: 5px 9px; font-size: .74rem; }
.copy.done { background: var(--good-bg); border-color: var(--good); color: var(--good); }
.slot-group { margin-bottom: 8px; }
.strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 14px; }
.strip.feature-strip { grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
.strip.icon-strip { grid-template-columns: repeat(auto-fill, minmax(150px, 190px)); }
figure { margin: 0; background: #faf8f4; border: 1px solid var(--line); border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.thumb { display: block; padding: 0; border: 0; background: #ece8df; border-radius: 8px; cursor: zoom-in; overflow: hidden; }
.thumb img { display: block; width: 100%; height: 300px; object-fit: contain; transition: transform .18s ease; }
.thumb:hover img { transform: scale(1.03); }
figure.feature .thumb img { height: 160px; }
figure.icon .thumb img { height: 150px; }
.fig-title { font-weight: 650; font-size: .86rem; }
.fig-actions { display: flex; gap: 6px; margin-top: 6px; }
.fig-more summary { cursor: pointer; font-size: .78rem; color: var(--muted); }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 4px 16px 12px; min-width: 0; }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
.access { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); padding: 4px 18px 14px; min-width: 0; }
.access-configured { border-top: 4px solid var(--good); }
.access-missing { border-top: 4px solid #c9c2b4; }
.access-invalid { border-top: 4px solid var(--bad); }
.access-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.links a { margin-right: 12px; font-weight: 600; font-size: .88rem; }
.problems { color: var(--bad); }
.notes { color: var(--muted); font-size: .86rem; padding-left: 18px; }
details.fold > summary { cursor: pointer; font-weight: 650; padding: 6px 0; }
details.fold > summary h4 { display: inline; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px; }
.facts div { margin: 0; }
.facts dt { color: var(--muted); font-size: .82rem; }
.facts dd { margin: 0; }
.facts code, .approve-hash code, textarea, pre { word-break: break-all; }
.approve-hash { font-size: 1.02rem; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
textarea, pre { width: 100%; background: #faf8f4; border: 1px solid var(--line); border-radius: 10px; padding: 10px; font: .82rem/1.45 var(--mono); white-space: pre-wrap; }
textarea { min-height: 8.5rem; resize: vertical; }
.badge { display: inline-block; padding: 1px 7px; border-radius: 6px; font-size: .72rem; font-weight: 750; }
.badge.variant { background: #e8efff; color: #1d4ed8; }
.badge.verified { background: var(--good-bg); color: #14532a; }
.badge.unverified { background: #fde7c7; color: #6b2c0c; }
.badge.unmapped { background: #f8d0d0; color: #6b1515; }
code { font-family: var(--mono); font-size: .9em; }
.foot { border-top: 1px solid var(--line); margin-top: 24px; }
.foot-inner { max-width: 1180px; margin: 0 auto; padding: 18px 24px 28px; display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: .85rem; }
.toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%) translateY(20px); background: var(--ink); color: #fff; padding: 9px 16px; border-radius: 999px; font-size: .86rem; opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; z-index: 40; }
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
.lightbox { position: fixed; inset: 0; z-index: 30; background: rgba(12,10,8,.92); display: flex; flex-direction: column; }
.lightbox[hidden] { display: none; }
.lb-bar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; color: #f2eee6; }
.lb-caption { flex: 1; font-size: .9rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lb-tools { display: flex; gap: 6px; }
.lb-btn { min-width: 38px; height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.08); color: #fff; font: 600 .95rem/1 inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
.lb-btn:hover { background: rgba(255,255,255,.18); }
.lb-btn.wide { padding: 0 14px; font-size: .85rem; }
.lb-stage { flex: 1; overflow: auto; display: grid; place-items: center; cursor: zoom-in; }
.lb-stage.zoomed { place-items: start; cursor: zoom-out; }
.lb-stage img { max-width: 94vw; max-height: calc(100vh - 80px); box-shadow: 0 10px 40px rgba(0,0,0,.5); border-radius: 6px; }
.lb-stage.zoomed img { max-width: none; max-height: none; margin: 16px auto; }
@media (max-width: 860px) {
  .split { grid-template-columns: 1fr; }
  th { width: 8rem; }
  .brand-sub { display: none; }
  .thumb img { height: 240px; }
}
@media print {
  nav.sections, .copy, .btn, .fig-actions, .lightbox, .toast { display: none !important; }
  .top { background: #15120e !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`.trim();

const SCRIPT = `
(() => {
  const toast = document.getElementById('toast');
  let toastTimer;
  function notify(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  }
  function textOf(node) {
    if (!node) return '';
    if ('value' in node && typeof node.value === 'string' && node.tagName !== 'BUTTON') return node.value;
    return node.innerText || node.textContent || '';
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      area.remove();
      return ok;
    }
  }
  function flash(button, ok) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = ok ? 'Copied' : 'Select and copy';
    button.classList.toggle('done', ok);
    setTimeout(() => { button.textContent = label; button.classList.remove('done'); }, 1400);
  }
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy], [data-copy-table]');
    if (!button) return;
    let text = '';
    if (button.dataset.copyTable) {
      const table = document.querySelector(button.dataset.copyTable);
      const rows = table ? [...table.querySelectorAll('tr[data-label]')] : [];
      text = rows.map((row) => row.dataset.label + '\\n' + textOf(row.querySelector('.field-text'))).join('\\n\\n');
    } else {
      text = textOf(document.querySelector(button.dataset.copy));
    }
    const ok = await copyText(text);
    flash(button, ok);
    notify(ok ? 'Copied to clipboard' : 'Clipboard blocked: select the text and copy it');
    if (button.id === 'copy-approval') {
      const note = document.getElementById('copy-note');
      const payload = document.getElementById('approval-payload');
      if (note) note.textContent = ok ? 'Copied. Pass these values to record_review_decision. A different hash does not count.' : 'The browser blocked clipboard access from file://. The payload is selected; copy it manually.';
      if (!ok && payload) { payload.focus(); payload.select(); }
    }
  });

  const box = document.getElementById('lightbox');
  const stage = document.getElementById('lb-stage');
  const image = document.getElementById('lb-img');
  const caption = document.getElementById('lb-caption');
  const download = document.getElementById('lb-download');
  const scaleLabel = document.getElementById('lb-scale');
  let gallery = [];
  let index = 0;
  let scale = 0;
  let opener = null;
  function apply() {
    if (scale === 0) {
      stage.classList.remove('zoomed');
      image.style.width = '';
      scaleLabel.textContent = 'Fit';
    } else {
      stage.classList.add('zoomed');
      image.style.width = Math.round(image.naturalWidth * scale) + 'px';
      scaleLabel.textContent = Math.round(scale * 100) + '%';
    }
  }
  function show(i) {
    index = (i + gallery.length) % gallery.length;
    const item = gallery[index];
    scale = 0;
    image.src = item.dataset.zoom;
    image.alt = item.dataset.caption || '';
    caption.textContent = (item.dataset.caption || '') + (gallery.length > 1 ? '  ·  ' + (index + 1) + ' / ' + gallery.length : '');
    download.href = item.dataset.zoom;
    download.setAttribute('download', item.dataset.download || '');
    apply();
  }
  function open(trigger) {
    const thumb = trigger.classList.contains('thumb') ? trigger : trigger.closest('figure').querySelector('.thumb');
    if (!thumb) return;
    gallery = [...document.querySelectorAll('.thumb[data-gallery="' + thumb.dataset.gallery + '"]')];
    opener = trigger;
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    show(Math.max(0, gallery.indexOf(thumb)));
    box.querySelector('[data-lb="close"]').focus();
  }
  function close() {
    box.hidden = true;
    document.body.style.overflow = '';
    image.removeAttribute('src');
    if (opener) opener.focus();
  }
  function zoom(next) {
    const fit = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight, 1);
    const current = scale === 0 ? fit : scale;
    scale = Math.min(4, Math.max(0.1, next(current)));
    apply();
  }
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-zoom]');
    if (trigger && !box.contains(trigger)) { event.preventDefault(); open(trigger); return; }
    const control = event.target.closest('[data-lb]');
    if (control) {
      const action = control.dataset.lb;
      if (action === 'close') close();
      if (action === 'prev') show(index - 1);
      if (action === 'next') show(index + 1);
      if (action === 'in') zoom((s) => s * 1.25);
      if (action === 'out') zoom((s) => s / 1.25);
      if (action === 'fit') { scale = 0; apply(); }
      if (action === 'actual') { scale = 1; apply(); }
    }
  });
  stage.addEventListener('click', (event) => {
    if (event.target === stage) { close(); return; }
    if (event.target === image) { scale = scale === 0 ? 1 : 0; apply(); }
  });
  stage.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoom((s) => s * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  document.addEventListener('keydown', (event) => {
    if (box.hidden) return;
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
    if (event.key === '+' || event.key === '=') zoom((s) => s * 1.25);
    if (event.key === '-') zoom((s) => s / 1.25);
    if (event.key === '0') { scale = 0; apply(); }
  });
})();
`.trim();
