import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Asset, PacketManifest } from '../src/domain.js';
import { packetContentHash } from '../src/review/decision.js';
import { renderReviewPage } from '../src/review/page.js';

describe('review page structure', () => {
  it('groups listing, screenshots, risks, checklist, privacy, and the approval hash', async () => {
    const manifest = sampleManifest();
    const dir = await mkdtemp(path.join(tmpdir(), 'review-page-'));
    try {
      mkdirSync(path.join(dir, 'assets'));
      for (const asset of manifest.assets) {
        writeFileSync(path.join(dir, asset.path), 'png');
      }
      assertStructure(renderReviewPage(manifest, dir), manifest);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function assertStructure(html: string, manifest: PacketManifest): void {
  const hash = packetContentHash(manifest);

  assert.ok(html.indexOf('id="listing"') < html.indexOf('id="risks"'));
  assert.ok(html.indexOf('id="risks"') < html.indexOf('id="human-steps"'));
  assert.ok(html.indexOf('id="human-steps"') < html.indexOf('id="privacy"'));
  assert.ok(html.indexOf('id="privacy"') < html.indexOf('id="approval"'));
  assert.ok(html.indexOf('<h3>Blockers</h3>') < html.indexOf('<h3>Warnings</h3>'));
  assert.match(html, /<h1>Harbor<\/h1>/);
  assert.match(html, /<h2>Manual console checklist<\/h2>/);
  assert.match(html, /id="packet-hash"/);
  assert.match(html, new RegExp(`id="packet-hash">${hash}</code>`));
  assert.match(html, /Hash being approved/);
  assert.equal(/<(script|link|img)\b[^>]*\b(?:src|href)\s*=\s*["']https?:/i.test(html), false);

  for (const store of ['apple', 'google'] as const) {
    for (const locale of ['en-US', 'ja']) {
      const block = localeBlock(html, store, locale);
      assert.match(block, /<h5>Listing text<\/h5>/);
      assert.match(block, /<h5>Screenshots<\/h5>/);
      assert.match(block, new RegExp(`src="assets/${store}-${locale}.png"`));
      const other = locale === 'en-US' ? 'ja' : 'en-US';
      assert.equal(block.includes(`assets/${store}-${other}.png`), false);
    }
  }

  const blockers = html.slice(html.indexOf('<h3>Blockers</h3>'), html.indexOf('<h3>Warnings</h3>'));
  const warnings = html.slice(html.indexOf('<h3>Warnings</h3>'), html.indexOf('id="human-steps"'));
  assert.match(blockers, /packet\.confirm\.missing/);
  assert.equal(blockers.includes('apple.screenshot_class.conflict'), false);
  assert.match(warnings, /apple\.screenshot_class\.conflict/);
  assert.equal(warnings.includes('packet.confirm.missing'), false);
}

function localeBlock(html: string, store: string, locale: string): string {
  const storeAt = html.indexOf(`data-store="${store}"`);
  assert.ok(storeAt >= 0);
  const nextStore = html.indexOf('data-store="', storeAt + 1);
  const storeHtml = html.slice(storeAt, nextStore === -1 ? undefined : nextStore);
  const localeAt = storeHtml.indexOf(`data-locale="${locale}"`);
  assert.ok(localeAt >= 0);
  const nextLocale = storeHtml.indexOf('data-locale="', localeAt + 1);
  return storeHtml.slice(localeAt, nextLocale === -1 ? undefined : nextLocale);
}

function sampleManifest(): PacketManifest {
  return {
    id: 'packet-id',
    schemaVersion: 'agentship.packet.v1',
    revision: 1,
    createdAt: '2026-10-20T00:00:00.000Z',
    snapshotVersion: '2026-10-18.1',
    toolVersion: '0.1.0',
    renderer: { sharp: '0', satori: '0', resvg: '0' },
    project: {
      identity: { displayName: 'Harbor', version: '1.4.0', buildNumber: '12' },
    },
    stores: ['apple', 'google'],
    locales: ['en-US', 'ja'],
    tokensHash: 'tokens',
    metadata: {
      apple: {
        'en-US': { name: 'Harbor', description: 'English listing' },
        ja: { name: 'Harbor JA', description: 'Japanese listing' },
      },
      google: {
        'en-US': { title: 'Harbor', shortDescription: 'English short' },
        ja: { title: 'Harbor JA', shortDescription: 'Japanese short' },
      },
    },
    assets: [
      shot('apple.iphone', 'en-US', 'assets/apple-en-US.png'),
      shot('apple.iphone', 'ja', 'assets/apple-ja.png'),
      shot('play.phone', 'en-US', 'assets/google-en-US.png'),
      shot('play.phone', 'ja', 'assets/google-ja.png'),
    ],
    consoleChecklist: [
      { id: 'policy.age_rating', store: 'apple', detail: 'Age rating is not posted.' },
    ],
    privacy: {
      practices: [
        {
          dataTypeId: 'email',
          collected: true,
          shared: false,
          linkedToUser: true,
          usedForTracking: false,
          optional: false,
          ephemeral: false,
          purposes: ['app_functionality'],
        },
      ],
      appleSheet: { status: 'checklist', writeEndpoint: 'none' },
      playCsv: '',
      confirmed: true,
      filing: 'checklist',
    },
    preflight: [
      {
        id: 'packet.confirm.missing',
        severity: 'blocker',
        store: 'both',
        stage: 'metadata',
        message: 'Copy is not confirmed.',
        fix: 'Confirm the drafts.',
      },
      {
        id: 'apple.screenshot_class.conflict',
        severity: 'warning',
        store: 'apple',
        stage: 'assets',
        message: 'Class conflict.',
        fix: 'Confirm the required class against a real App Store Connect draft.',
      },
    ],
    acknowledgedWarningIds: [],
    requiresLogin: false,
    submittable: false,
    stage: 'draft',
  };
}

function shot(slot: Asset['slot'], locale: string, path: string): Asset {
  return {
    slot,
    locale,
    path,
    sha256: 'abc',
    width: 100,
    height: 200,
    format: 'png',
    hasAlpha: false,
    captureIds: ['list'],
  };
}
