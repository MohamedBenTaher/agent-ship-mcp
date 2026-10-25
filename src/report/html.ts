import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { DogfoodReport } from '../dogfood/run.js';
import type { DataPractice, Finding, MetadataDraft } from '../domain.js';

export type ReportPacketStatus = {
  store: string;
  state: string;
  source: string;
  at?: string;
};

export type ReportExtras = {
  toolVersion?: string;
  metadataDrafts?: MetadataDraft[];
  practices?: DataPractice[];
  privacyPolicyPath?: string;
  packet?: {
    id: string;
    hash: string;
    stores: string[];
    locales: string[];
    review?: string;
    statuses?: ReportPacketStatus[];
  };
};

const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #f6f7f9; color: #1a1d21; padding: 24px; }
.wrap { max-width: 1080px; margin: 0 auto; }
h1 { margin: 0 0 4px; }
.sub { color: #5b6470; }
h2 { margin-top: 32px; border-bottom: 1px solid #dfe3e8; padding-bottom: 6px; }
table { border-collapse: collapse; width: 100%; background: #fff; border: 1px solid #e3e6ea; border-radius: 8px; overflow: hidden; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #edf0f3; vertical-align: top; }
th { background: #eef1f4; }
.badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.badge.done { background: #dcfce7; color: #166534; }
.badge.pending { background: #fef3c7; color: #92400e; }
.badge.block { background: #fee2e2; color: #991b1b; }
.badge.warn { background: #fff7ed; color: #9a3412; }
.sev-blocker { color: #b91c1c; font-weight: 600; }
.sev-warning { color: #b45309; font-weight: 600; }
pre { background: #0f172a; color: #e2e8f0; padding: 14px; border-radius: 8px; overflow: auto; }
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 14px; }
.gallery figure { margin: 0; background: #fff; border: 1px solid #e3e6ea; border-radius: 8px; padding: 10px; }
.gallery img { width: 100%; height: auto; border-radius: 4px; display: block; }
.gallery figcaption { font-size: 12px; color: #5b6470; margin-top: 6px; word-break: break-all; }
ul.steps li { margin: 6px 0; }
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function thumbDataUri(file: string): Promise<string | undefined> {
  try {
    const resized = await sharp(readFileSync(file))
      .resize({ width: 400, height: 400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 72 })
      .toBuffer();
    return `data:image/jpeg;base64,${resized.toString('base64')}`;
  } catch {
    return undefined;
  }
}

function statusBadge(done: boolean, pending = 'pending'): string {
  return done
    ? '<span class="badge done">done</span>'
    : `<span class="badge pending">${escapeHtml(pending)}</span>`;
}

export async function renderReportHtml(
  report: DogfoodReport,
  extras: ReportExtras = {},
): Promise<string> {
  const blockers = report.findings.filter((item) => item.severity === 'blocker').length;
  const warnings = report.findings.filter((item) => item.severity === 'warning').length;
  const hasMetadata = (extras.metadataDrafts?.length ?? 0) > 0;
  const hasPractices = (extras.practices?.length ?? 0) > 0;
  const hasPacket = Boolean(extras.packet);

  const parts: string[] = [];
  parts.push(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>${escapeHtml(report.displayName ?? 'AgentShipMCP')} · submission report</title>`,
    `<style>${CSS}</style></head><body><div class="wrap">`,
    `<h1>${escapeHtml(report.displayName ?? 'AgentShipMCP')} — submission report</h1>`,
    `<div class="sub">Generated ${escapeHtml(report.generatedAt)} · snapshot ${escapeHtml(report.snapshotVersion)}${extras.toolVersion ? ` · tools ${escapeHtml(extras.toolVersion)}` : ''}</div>`,
  );

  parts.push(
    '<h2>Project</h2>',
    '<table><tbody>',
    `<tr><th>App</th><td>${escapeHtml(report.appPath)}</td></tr>`,
    `<tr><th>Framework</th><td>${escapeHtml(report.framework ?? 'not detected')}</td></tr>`,
    `<tr><th>Version</th><td>${escapeHtml(report.version ?? '—')}</td></tr>`,
    `<tr><th>Bundle id</th><td>${escapeHtml(report.bundleId ?? '—')}</td></tr>`,
    `<tr><th>Application id</th><td>${escapeHtml(report.applicationId ?? '—')}</td></tr>`,
    `<tr><th>Stores</th><td>${escapeHtml(report.stores.join(', '))}</td></tr>`,
    `<tr><th>Locales</th><td>${escapeHtml(report.locales.join(', '))}</td></tr>`,
    `<tr><th>State home</th><td>${escapeHtml(report.home)}</td></tr>`,
    '</tbody></table>',
  );

  const steps: Array<[string, string]> = [
    ['detect_project', statusBadge(Boolean(report.framework))],
    [
      'extract_design',
      statusBadge(
        Boolean(report.framework),
        report.findings.some((item) => item.id === 'design.tokens.inferred')
          ? 'inferred tokens'
          : 'pending',
      ),
    ],
    [
      'capture_screenshots',
      statusBadge(
        Boolean(report.capturesSource) || report.renderedAssets.length > 0,
        'no captures',
      ),
    ],
    [
      'render_screenshots / render_feature_graphic',
      statusBadge(report.renderedAssets.length > 0, 'not rendered'),
    ],
    ['build_metadata', statusBadge(hasMetadata, 'no drafts')],
    ['map_store_differences', statusBadge(hasPractices, 'no practices')],
    ['generate_privacy_policy', statusBadge(Boolean(extras.privacyPolicyPath), 'not drafted')],
    ['seal_packet', statusBadge(hasPacket, 'not sealed')],
    [
      'open_review / record_review_decision',
      statusBadge(hasPacket && Boolean(extras.packet?.review), 'not reviewed'),
    ],
    ['submit', statusBadge(Boolean(extras.packet?.statuses?.length), 'not submitted')],
  ];
  parts.push(
    '<h2>Pipeline</h2>',
    '<table><thead><tr><th>Step</th><th>Status</th></tr></thead><tbody>',
    ...steps.map(([name, badge]) => `<tr><td>${escapeHtml(name)}</td><td>${badge}</td></tr>`),
    '</tbody></table>',
  );

  parts.push(
    '<h2>Summary</h2>',
    `<p><span class="badge block">${blockers} blockers</span> <span class="badge warn">${warnings} warnings</span></p>`,
  );

  parts.push('<h2>Findings</h2>');
  const groups: Array<[string, Finding[]]> = [
    ['Store facts to supply', report.groups.inputs],
    ['Project fixes', report.groups.project],
    ['Screenshots', report.groups.screenshots],
    ['Privacy', report.groups.privacy],
    ['Warnings', report.groups.warnings],
  ];
  for (const [label, items] of groups) {
    if (items.length === 0) {
      continue;
    }
    parts.push(
      `<h3>${escapeHtml(label)}</h3>`,
      '<table><thead><tr><th>Severity</th><th>Id</th><th>Field</th><th>Store</th><th>Fix</th></tr></thead><tbody>',
      ...items.map(
        (item) =>
          `<tr><td class="sev-${item.severity}">${escapeHtml(item.severity)}</td><td>${escapeHtml(item.id)}</td><td>${escapeHtml(item.field ?? '—')}</td><td>${escapeHtml(item.store)}</td><td>${escapeHtml(item.fix)}</td></tr>`,
      ),
      '</tbody></table>',
    );
  }

  if (Object.keys(report.hints).length > 0) {
    parts.push(
      '<h2>Store facts to supply</h2>',
      '<pre>',
      escapeHtml(JSON.stringify(report.hints, null, 2)),
      '</pre>',
    );
  }

  if (report.renderedAssets.length > 0) {
    parts.push('<h2>Rendered assets</h2>', '<div class="gallery">');
    for (const asset of report.renderedAssets) {
      const data = await thumbDataUri(asset.path);
      const image = data
        ? `<img src="${data}" alt="${escapeHtml(asset.slot)}">`
        : `<p>${escapeHtml(asset.slot)}</p>`;
      parts.push(
        `<figure>${image}<figcaption>${escapeHtml(asset.slot)} · ${asset.width}×${asset.height}<br>${escapeHtml(path.basename(asset.path))}</figcaption></figure>`,
      );
    }
    parts.push('</div>');
  }

  if (hasMetadata) {
    parts.push(
      '<h2>Metadata drafts</h2>',
      '<table><thead><tr><th>Store</th><th>Locale</th><th>Fields</th></tr></thead><tbody>',
    );
    for (const draft of extras.metadataDrafts ?? []) {
      const fields = Object.entries(draft.fields)
        .map(([key, value]) => `<strong>${escapeHtml(key)}:</strong> ${escapeHtml(value)}`)
        .join('<br>');
      parts.push(
        `<tr><td>${escapeHtml(draft.store)}</td><td>${escapeHtml(draft.locale)}</td><td>${fields || '—'}</td></tr>`,
      );
    }
    parts.push('</tbody></table>');
  }

  if (hasPractices) {
    parts.push(
      '<h2>Privacy practices</h2>',
      '<table><thead><tr><th>Data type</th><th>Collected</th><th>Shared</th><th>Linked</th><th>Tracking</th></tr></thead><tbody>',
    );
    for (const practice of extras.practices ?? []) {
      parts.push(
        `<tr><td>${escapeHtml(practice.dataTypeId)}</td><td>${practice.collected ? 'yes' : 'no'}</td><td>${practice.shared ? 'yes' : 'no'}</td><td>${practice.linkedToUser ? 'yes' : 'no'}</td><td>${practice.usedForTracking ? 'yes' : 'no'}</td></tr>`,
      );
    }
    parts.push('</tbody></table>');
  }

  if (extras.privacyPolicyPath) {
    parts.push(
      `<h2>Privacy policy</h2><p>Draft written to <code>${escapeHtml(extras.privacyPolicyPath)}</code>.</p>`,
    );
  }

  if (hasPacket) {
    const packet = extras.packet!;
    parts.push(
      '<h2>Packet</h2>',
      '<table><tbody>',
      `<tr><th>Id</th><td>${escapeHtml(packet.id)}</td></tr>`,
      `<tr><th>Hash</th><td>${escapeHtml(packet.hash)}</td></tr>`,
      `<tr><th>Stores</th><td>${escapeHtml(packet.stores.join(', '))}</td></tr>`,
      `<tr><th>Locales</th><td>${escapeHtml(packet.locales.join(', '))}</td></tr>`,
      `<tr><th>Review</th><td>${escapeHtml(packet.review ?? 'not recorded')}</td></tr>`,
      '</tbody></table>',
    );
    if (packet.statuses?.length) {
      parts.push(
        '<table><thead><tr><th>Store</th><th>State</th><th>Source</th><th>At</th></tr></thead><tbody>',
      );
      for (const status of packet.statuses) {
        parts.push(
          `<tr><td>${escapeHtml(status.store)}</td><td>${escapeHtml(status.state)}</td><td>${escapeHtml(status.source)}</td><td>${escapeHtml(status.at ?? '—')}</td></tr>`,
        );
      }
      parts.push('</tbody></table>');
    }
  }

  parts.push('<h2>Next steps</h2>', '<ul class="steps">');
  for (const step of report.nextSteps) {
    parts.push(`<li>${escapeHtml(step)}</li>`);
  }
  parts.push('</ul>', '</div></body></html>');

  return parts.join('\n');
}
