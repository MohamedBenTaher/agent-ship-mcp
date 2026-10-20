import { existsSync, writeFileSync } from 'node:fs';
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
import { packetContentHash } from './decision.js';

// Images are packet-relative paths, not base64. review.html sits beside assets/,
// so a file:// open still shows them and the page stays small. The page cannot
// write an approval; record_review_decision does that.

const APPLE_FIELDS: Array<{ label: string; keys: string[] }> = [
  { label: 'Name', keys: ['name'] },
  { label: 'Subtitle', keys: ['subtitle'] },
  { label: 'Full description', keys: ['description'] },
  { label: 'Keywords', keys: ['keywords'] },
  {
    label: 'Categories',
    keys: ['category', 'categories', 'primaryCategory', 'secondaryCategory'],
  },
  { label: 'Support URL', keys: ['supportUrl'] },
  { label: 'Marketing URL', keys: ['marketingUrl'] },
  { label: 'Privacy policy URL', keys: ['privacyPolicyUrl'] },
  { label: 'Copyright', keys: ['copyright'] },
  { label: 'Promotional text', keys: ['promotionalText'] },
  { label: "What's new", keys: ['whatsNew'] },
];

const GOOGLE_FIELDS: Array<{ label: string; keys: string[] }> = [
  { label: 'Name', keys: ['title'] },
  { label: 'Short description', keys: ['shortDescription'] },
  { label: 'Full description', keys: ['fullDescription'] },
  { label: 'Keywords', keys: ['keywords'] },
  { label: 'Categories', keys: ['category', 'categories'] },
  { label: 'Privacy policy URL', keys: ['privacyPolicyUrl'] },
];

type ListingSpec = { label: string; keys: string[] };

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

export function writeReviewPage(manifest: PacketManifest): { path: string; url: string } {
  const dir = packetDir(manifest.id);
  const file = path.join(dir, 'review.html');
  writeFileSync(file, renderReviewPage(manifest, dir));
  return { path: file, url: pathToFileURL(file).href };
}

export function renderReviewPage(manifest: PacketManifest, packetDirectory: string): string {
  const submittable = isSubmittable(manifest);
  const hash = packetContentHash(manifest);
  const identity = readIdentity(manifest.project);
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
    renderHeader(manifest, identity, hash, submittable),
    '<main class="wrap">',
    renderRisks(manifest),
    renderIdentity(manifest, identity, hash),
    renderListing(manifest, packetDirectory),
    renderPrivacy(manifest),
    renderHumanSteps(manifest),
    renderApproval(manifest, hash),
    '</main>',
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
): string {
  const verdict = submittable ? 'SEALED. APPROVAL REQUIRED.' : 'NOT SUBMITTABLE';
  const build = identity.build ? ` · build ${identity.build}` : '';
  return [
    `<header class="top ${submittable ? 'ok' : 'bad'}">`,
    '<div class="top-inner">',
    `<p class="verdict">${escapeHtml(verdict)}</p>`,
    `<p class="identity-line">${escapeHtml(identity.name)} · ${escapeHtml(identity.version || 'version not in packet')}${escapeHtml(build)}</p>`,
    `<p class="hash-line"><span>Packet</span> <code>${escapeHtml(manifest.id)}</code></p>`,
    `<p class="hash-line"><span>Content hash</span> <code id="packet-hash">${escapeHtml(hash)}</code></p>`,
    '<nav>',
    '<a href="#risks">Risks</a>',
    '<a href="#packet">Packet</a>',
    '<a href="#listing">Listing</a>',
    '<a href="#privacy">Privacy</a>',
    '<a href="#human-steps">Human steps</a>',
    '<a href="#approval">Approval</a>',
    '</nav>',
    '</div>',
    '</header>',
  ].join('\n');
}

function renderRisks(manifest: PacketManifest): string {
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
  parts.push('<h3>Blockers</h3>');
  parts.push(findingCards(blocking, 'No blockers are on this packet.'));
  parts.push('<h3>Warnings</h3>');
  parts.push(findingCards(warnings, 'No warnings are on this packet.'));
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
    'Nothing will be sent to a store until these are resolved and the packet is sealed again.',
  );
  return reasons.join(' ');
}

function findingCards(items: Finding[], empty: string): string {
  if (items.length === 0) {
    return `<p>${escapeHtml(empty)}</p>`;
  }
  return items.map(findingCard).join('\n');
}

function findingCard(item: Finding): string {
  return [
    `<article class="card ${severityClass(item.severity)}">`,
    `<p class="card-title"><code>${escapeHtml(item.id)}</code> <span class="meta">${escapeHtml(item.severity)} · ${escapeHtml(item.store)}</span></p>`,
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
    '<p>These warning ids were acknowledged at seal and are not repeated in the finding list above. Acknowledgement does not remove a blocker.</p>',
    '<ul>',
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
    '<h4>Unverified snapshot rows</h4>',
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
  return parts.join('\n');
}

function renderIdentity(manifest: PacketManifest, identity: Identity, hash: string): string {
  const same = hash === manifest.id;
  const hashNote = same
    ? 'For this unmodified packet, the content hash equals the packet id. Approval is bound to this value.'
    : 'The content hash does not equal the packet id. The stored manifest changed after seal. Approval is bound to the content hash, not the id.';
  const rows: Array<[string, string]> = [
    ['App', identity.name],
    ['Version', identity.version || 'not in packet'],
    ['Build', identity.build || 'not in packet'],
    ['Packet id', manifest.id],
    ['Content hash', hash],
    ['Saved', manifest.createdAt],
    ['Stage', manifest.stage],
    ['Submittable', manifest.submittable ? 'yes' : 'no'],
    ['Snapshot', manifest.snapshotVersion],
    ['Stores', manifest.stores.join(', ') || 'none'],
    ['Revision', String(manifest.revision)],
  ];
  if (manifest.parentId) {
    rows.push(['Parent packet', manifest.parentId]);
  }
  return [
    '<section id="packet">',
    '<h2>Packet</h2>',
    '<p>This is the exact packet an approval would cover. The content hash is the SHA-256 of the canonical manifest with the id and the saved timestamp removed.</p>',
    '<dl class="facts">',
    ...rows.map(
      ([label, value]) =>
        `<div><dt>${escapeHtml(label)}</dt><dd><code>${escapeHtml(value)}</code></dd></div>`,
    ),
    '</dl>',
    `<p class="lead">${escapeHtml(hashNote)}</p>`,
    '</section>',
  ].join('\n');
}

function renderListing(manifest: PacketManifest, packetDirectory: string): string {
  return [
    '<section id="listing">',
    '<h2>Listing</h2>',
    '<p>Fields are the sealed packet values. A row that says “Not in this packet” will not be sent. Images are the files beside this page, grouped by store, device, and locale. Dimensions are the stored pixel size.</p>',
    whatsNewNote(manifest),
    '<div class="switch" role="tablist">',
    '<button type="button" data-store-tab="apple" aria-selected="false">App Store</button>',
    '<button type="button" data-store-tab="google" aria-selected="false">Google Play</button>',
    '<button type="button" data-store-tab="both" aria-selected="true">Side by side</button>',
    '</div>',
    '<div id="store-panels" class="panels both" data-default-store="both">',
    renderStore(manifest, 'apple', packetDirectory),
    renderStore(manifest, 'google', packetDirectory),
    '</div>',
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

function renderStore(manifest: PacketManifest, store: Store, packetDirectory: string): string {
  const title = storeName(store);
  const parts = [
    `<section class="store" data-store-panel="${store}" id="store-${store}">`,
    `<h3>${escapeHtml(title)}</h3>`,
  ];
  if (!manifest.stores.includes(store)) {
    parts.push(
      `<p class="missing">${escapeHtml(title)} is not a target of this packet. Nothing will be submitted to that store.</p>`,
    );
    parts.push('</section>');
    return parts.join('\n');
  }
  const locales = listingLocales(manifest, store);
  const specs = fieldSpecs(store);
  if (locales.length === 0) {
    parts.push('<h4>Listing fields</h4>');
    parts.push(fieldTable({}, specs));
  } else {
    for (const locale of locales) {
      const fields = manifest.metadata[store]?.[locale] ?? {};
      parts.push(`<h4>${escapeHtml(locale)}</h4>`);
      parts.push(fieldTable(fields, specs));
    }
  }
  parts.push('<h4>Screenshots and assets</h4>');
  parts.push(assetGroups(manifest, store, packetDirectory));
  parts.push('</section>');
  return parts.join('\n');
}

function fieldTable(fields: Record<string, string>, specs: ListingSpec[]): string {
  const used = new Set<string>();
  const rows: string[] = [];
  for (const spec of specs) {
    const present = spec.keys.filter((key) => Object.hasOwn(fields, key));
    for (const key of present) {
      used.add(key);
    }
    if (present.length === 0) {
      rows.push(fieldRow(spec.label, 'Not in this packet', true));
      continue;
    }
    const value = present
      .map((key) => {
        const text = fields[key] ?? '';
        return present.length > 1 ? `${key}: ${text || '(empty)'}` : text || '(empty)';
      })
      .join('\n');
    const empty = present.every((key) => (fields[key] ?? '').trim() === '');
    rows.push(fieldRow(spec.label, value, empty));
  }
  for (const [key, value] of Object.entries(fields)) {
    if (!used.has(key)) {
      rows.push(fieldRow(key, value || '(empty)', value.trim() === ''));
    }
  }
  return `<table>${rows.join('')}</table>`;
}

function fieldRow(label: string, value: string, missing: boolean): string {
  const cell = missing ? 'missing' : 'value';
  return `<tr><th>${escapeHtml(label)}</th><td class="${cell}">${escapeHtml(value)}</td></tr>`;
}

function assetGroups(manifest: PacketManifest, store: Store, packetDirectory: string): string {
  const parts: string[] = [];
  for (const slot of slotsFor(store)) {
    const assets = manifest.assets.filter((asset) => asset.slot === slot);
    parts.push(`<h5>${escapeHtml(slotLabel(slot))}</h5>`);
    if (assets.length === 0) {
      parts.push('<p class="missing">None in this packet.</p>');
      continue;
    }
    const locales = [...new Set(assets.map((asset) => asset.locale))];
    for (const locale of locales) {
      parts.push(`<p class="meta">${escapeHtml(locale)}</p>`);
      parts.push('<div class="grid">');
      for (const asset of assets.filter((item) => item.locale === locale)) {
        parts.push(assetFigure(asset, packetDirectory));
      }
      parts.push('</div>');
    }
  }
  return parts.join('\n');
}

function assetFigure(asset: Asset, packetDirectory: string): string {
  const relative = safeRelative(asset.path);
  const file = relative ? path.resolve(packetDirectory, relative) : undefined;
  const present = Boolean(file && existsSync(file));
  const label = `${slotLabel(asset.slot)}, ${asset.locale}, ${asset.width}×${asset.height}`;
  const alpha = asset.hasAlpha ? 'alpha' : 'no alpha';
  const caption = [
    `<figcaption>`,
    `<div>${escapeHtml(slotLabel(asset.slot))} · ${escapeHtml(asset.locale)}</div>`,
    `<div class="meta">${asset.width}×${asset.height} · ${escapeHtml(asset.format)} · ${alpha}</div>`,
    asset.captionSharedFrom
      ? `<div class="meta">Caption shared from ${escapeHtml(asset.captionSharedFrom)}</div>`
      : '',
    `<div class="meta">sha256 ${escapeHtml(asset.sha256)}</div>`,
    relative ? `<div class="meta">${escapeHtml(relative)}</div>` : '',
    `</figcaption>`,
  ].join('');
  const media =
    relative && present
      ? `<img src="${escapeHtml(relative)}" alt="${escapeHtml(label)}">`
      : `<p class="missing">${escapeHtml(relative ? `File missing: ${relative}` : 'Asset path is not inside the packet.')}</p>`;
  return `<figure class="${figureClass(asset.slot)}">${media}${caption}</figure>`;
}

function renderPrivacy(manifest: PacketManifest): string {
  const views = practiceViews(manifest);
  const sheet = manifest.privacy.appleSheet;
  const status = typeof sheet.status === 'string' ? sheet.status : 'unknown';
  const writeEndpoint = typeof sheet.writeEndpoint === 'string' ? sheet.writeEndpoint : 'unknown';
  const parts = [
    '<section id="privacy">',
    '<h2>Privacy</h2>',
    `<p>Privacy confirmed at seal: <strong>${manifest.privacy.confirmed ? 'yes' : 'no'}</strong>. Filing mode: ${escapeHtml(manifest.privacy.filing)}. Apple sheet status: ${escapeHtml(status)}. Apple write endpoint: ${escapeHtml(writeEndpoint)}. An unverified row is a warning to confirm, not a verified answer.</p>`,
    '<div class="split">',
    '<div>',
    '<h3>Apple Privacy Labels</h3>',
    `<p class="meta">${escapeHtml(applePrivacyNote(manifest))}</p>`,
    privacyTable(views, 'apple'),
    '</div>',
    '<div>',
    '<h3>Play Data Safety</h3>',
    '<p class="meta">Play answers are the mapped practice plus the CSV. Unverified rows are not a Play import.</p>',
    privacyTable(views, 'google'),
    '</div>',
    '</div>',
    '<details>',
    '<summary>Play Data safety CSV on this packet</summary>',
    `<pre>${escapeHtml(manifest.privacy.playCsv || '(empty)')}</pre>`,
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
  return `<table class="privacy">${head}${body}</table>`;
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
    '<h2>Human steps</h2>',
    '<p>These are console actions this tool will not perform. Finish them before approving the packet.</p>',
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
      `<p class="meta">Review contact sent to App Store Connect: ${escapeHtml(manifest.review.name)}, ${escapeHtml(manifest.review.email)}, ${escapeHtml(manifest.review.phone)}. The demo password is not in this list.</p>`,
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

function renderApproval(manifest: PacketManifest, hash: string): string {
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
  return [
    '<section id="approval">',
    '<h2>Approval</h2>',
    '<p class="lead">This page cannot record the decision. It is a local file opened from file://, and that origin cannot write into the packet store. Call the MCP tool <code>record_review_decision</code> with the values below.</p>',
    '<p>Approval counts only for this content hash. Any change to the packet content changes the hash and voids the approval. A decision recorded for a different hash does not allow submit.</p>',
    '<h3>Approve this hash</h3>',
    `<textarea id="approval-payload" readonly>${escapeHtml(payload)}</textarea>`,
    '<p><button type="button" id="copy-approval">Copy approval payload</button> <span id="copy-note" class="meta">Clipboard access is often blocked from file://. The payload stays selectable.</span></p>',
    '<h3>Reject this hash</h3>',
    `<pre>${escapeHtml(rejected)}</pre>`,
    '</section>',
  ].join('\n');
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

function listingLocales(manifest: PacketManifest, store: Store): string[] {
  const names = Object.keys(manifest.metadata[store] ?? {});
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
      return ['apple.iphone', 'apple.ipad'];
    case 'google':
      return ['play.phone', 'play.feature_graphic', 'play.icon'];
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
    case 'play.phone':
      return 'Phone screenshot';
    case 'play.feature_graphic':
      return 'Feature graphic';
    case 'play.icon':
      return 'Icon';
    default:
      return assertNever(slot, 'slotLabel');
  }
}

function figureClass(slot: AssetSlot): string {
  switch (slot) {
    case 'play.feature_graphic':
      return 'feature';
    case 'play.icon':
      return 'icon';
    case 'apple.iphone':
    case 'apple.ipad':
    case 'play.phone':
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

const CSS = `
:root { color-scheme: light; }
[hidden] { display: none !important; }
body { margin: 0; background: #f3f0e8; color: #1c1915; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 8px 20px 72px; }
.top { position: sticky; top: 0; z-index: 5; background: #1c1915; color: #f6f3ec; border-bottom: 4px solid #c4552a; }
.top.bad { background: #6e1d16; border-bottom-color: #f0c1b8; }
.top-inner { max-width: 1120px; margin: 0 auto; padding: 12px 20px 10px; }
.verdict { margin: 0; font-size: 1.15rem; font-weight: 750; letter-spacing: 0.03em; }
.identity-line, .hash-line { margin: 4px 0; }
.hash-line code, .facts code, textarea, pre { word-break: break-all; }
nav a { color: inherit; margin-right: 16px; }
section { margin-top: 28px; }
h2 { margin: 0 0 8px; font-size: 1.4rem; }
h3 { margin: 18px 0 8px; }
h4, h5 { margin: 14px 0 6px; }
.lead { font-size: 1.05rem; }
.verdict-block { display: inline-block; margin: 0 0 8px; padding: 8px 12px; background: #6e1d16; color: #fff; font-weight: 750; letter-spacing: 0.04em; }
.card { background: #fff; border: 1px solid #ddd6c8; border-left: 6px solid #8a8175; padding: 10px 12px; margin: 8px 0; }
.card.blocker { border-left-color: #9d2c20; background: #fdeceb; }
.card.warning { border-left-color: #a15c07; background: #fff6e8; }
.card.confirm { border-left-color: #8a5a00; background: #fff8ee; }
.card p { margin: 4px 0; }
.fix { margin-top: 6px; }
.meta { color: #5c564c; font-size: 0.88rem; }
.missing { color: #8a3b12; font-weight: 650; }
table { width: 100%; border-collapse: collapse; background: #fff; margin: 8px 0 16px; }
th, td { text-align: left; vertical-align: top; border-bottom: 1px solid #e4ddd0; padding: 8px 10px; }
th { width: 13rem; color: #4e493f; font-weight: 650; }
td { white-space: pre-wrap; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px 16px; background: #fff; border: 1px solid #ddd6c8; padding: 12px; }
.facts div { margin: 0; }
.facts dt { color: #5c564c; font-size: 0.82rem; }
.facts dd { margin: 0; }
.switch { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.switch button, #copy-approval { border: 1px solid #1c1915; background: #fff; color: #1c1915; padding: 6px 12px; font: inherit; cursor: pointer; }
.switch button[aria-selected="true"] { background: #1c1915; color: #f6f3ec; }
.panels.both, .split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
.store { min-width: 0; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
figure { margin: 0 0 12px; background: #fff; border: 1px solid #ddd6c8; padding: 8px; }
figure img { width: 100%; height: 280px; object-fit: contain; background: #ece7dc; }
figure.feature img { height: 140px; }
figure.icon img { height: 180px; object-fit: contain; }
textarea, pre { width: 100%; box-sizing: border-box; background: #fff; border: 1px solid #ddd6c8; padding: 10px; font: 0.9rem/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
textarea { min-height: 9rem; }
.badge { display: inline-block; padding: 0 6px; font-size: 0.75rem; font-weight: 750; }
.badge.verified { background: #e5f2e6; color: #1d6b32; }
.badge.unverified { background: #fde7c7; color: #8a3b12; }
.badge.unmapped { background: #f8d0d0; color: #7a1f1f; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; }
@media (max-width: 860px) {
  .panels.both, .split { grid-template-columns: 1fr; }
  th { width: 8rem; }
}
`.trim();

const SCRIPT = `
(() => {
  const root = document.getElementById('store-panels');
  const buttons = document.querySelectorAll('[data-store-tab]');
  function apply(mode) {
    if (!root) return;
    const both = mode === 'both';
    root.classList.toggle('both', both);
    for (const panel of root.querySelectorAll('[data-store-panel]')) {
      const name = panel.getAttribute('data-store-panel');
      panel.hidden = !both && name !== mode;
    }
    for (const button of buttons) {
      const selected = button.getAttribute('data-store-tab') === mode;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
  }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      apply(button.getAttribute('data-store-tab') || 'both');
    });
  }
  apply((root && root.getAttribute('data-default-store')) || 'both');
  const copy = document.getElementById('copy-approval');
  const payload = document.getElementById('approval-payload');
  const note = document.getElementById('copy-note');
  if (copy && payload) {
    copy.addEventListener('click', async () => {
      const text = payload.value;
      try {
        await navigator.clipboard.writeText(text);
        if (note) note.textContent = 'Copied. Pass these values to record_review_decision. A different hash does not count.';
      } catch {
        payload.focus();
        payload.select();
        if (note) note.textContent = 'The browser blocked clipboard access from file://. The payload is selected; copy it manually.';
      }
    });
  }
})();
`.trim();
