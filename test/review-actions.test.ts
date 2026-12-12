import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import type { Asset, PacketManifest } from '../src/domain.js';
import { packetDir } from '../src/home.js';
import { ACTION_GUIDANCE, actionPlan } from '../src/review/actions.js';
import { renderReviewPage, writeReviewPage } from '../src/review/page.js';
import { cleanup, useHome } from './helpers.js';

describe('review action plan and page', () => {
  let home = '';

  beforeEach(async () => {
    home = await useHome();
  });

  afterEach(async () => {
    await cleanup(home);
  });

  it('owns every finding: fixed, agent tool call, or steps for you', () => {
    const plan = actionPlan(manifest(), []);
    const byId = new Map(plan.map((item) => [item.id, item]));

    assert.equal(byId.get('asset.play_icon')?.owner, 'fixed');
    assert.equal(byId.get('asset.apple_icon')?.owner, 'fixed');
    assert.match(byId.get('asset.screenshots')?.detail ?? '', /Android 7" tablet/);

    const below = byId.get('asset.play_phone.below_target');
    assert.equal(below?.owner, 'agent');
    assert.equal(below?.tool?.name, 'map_app_screens');

    const permissions = byId.get('privacy.permission.undeclared');
    assert.equal(permissions?.owner, 'you');
    assert.ok(permissions?.steps.some((step) => step.includes('blockedPermissions')));
    assert.ok(permissions?.steps.some((step) => step.includes('SYSTEM_ALERT_WINDOW')));

    const asc = byId.get('project.asc_app_id.placeholder');
    assert.equal(asc?.owner, 'you');
    assert.ok(asc?.steps.some((step) => /Apple ID/.test(step)));

    assert.match(permissions?.snippet?.text ?? '', /"blockedPermissions"/);
    assert.equal(permissions?.snippet?.text.includes('INTERNET'), false);

    const truncated = byId.get('listing.truncated.apple.subtitle');
    assert.equal(truncated?.owner, 'agent');
    assert.equal(truncated?.tool?.name, 'build_metadata');
    assert.equal(byId.has('listing.truncated.apple.name'), false);
    const keywords = byId.get('listing.keywords.wasted');
    assert.equal(keywords?.snippet?.text, 'bill,split,roommates');
    assert.match(keywords?.detail ?? '', /“billy”, “for”/);

    assert.equal(byId.get('policy.content_rating')?.owner, 'you');
    assert.ok((byId.get('policy.content_rating')?.steps.length ?? 0) > 0);
    assert.equal(byId.get('apple.screenshot_class.conflict')?.owner, 'you');
    for (const item of plan) {
      assert.ok(item.title.length > 0, `${item.id} has a title`);
    }
    assert.equal(plan[0]?.owner, 'you');
  });

  it('renders copy buttons, zoom and download, the store bundles, the logo and key steps', async () => {
    const packet = manifest();
    const dir = packetDir(packet.id);
    mkdirSync(path.join(dir, 'assets'), { recursive: true });
    for (const asset of packet.assets) {
      await sharp({
        create: {
          width: 40,
          height: 80,
          channels: asset.hasAlpha ? 4 : 3,
          background: { r: 200, g: 100, b: 50 },
        },
      })
        .png()
        .toFile(path.join(dir, asset.path));
    }
    const review = writeReviewPage(packet);
    const html = readFileSync(review.path, 'utf8');

    assert.match(html, /class="as-logo"/);
    assert.match(html, /AgentShip<\/span><span class="mcp">MCP<\/span>/);
    assert.match(html, /id="actions"/);
    assert.ok(html.indexOf('id="actions"') < html.indexOf('id="listing"'));
    assert.ok(html.indexOf('id="human-steps"') < html.indexOf('id="store-access"'));
    assert.ok(html.indexOf('id="store-access"') < html.indexOf('id="privacy"'));

    const fields = html.match(/class="field-text" id="(field-\d+)"/g) ?? [];
    assert.ok(fields.length >= 6, `copyable fields: ${fields.length}`);
    for (const field of fields) {
      const id = /id="(field-\d+)"/.exec(field)?.[1];
      assert.match(html, new RegExp(`data-copy="#${id}"`));
    }
    assert.match(html, /data-copy-table="#listing-apple-\d+"/);
    assert.match(html, /<span class="counter ">5\/30<\/span>/);
    assert.match(html, /data-copy="#packet-hash"/);
    assert.match(html, /data-copy="#csv-\d+"/);

    for (const asset of packet.assets) {
      assert.match(html, new RegExp(`src="${asset.path}"`));
      assert.match(html, new RegExp(`data-zoom="${asset.path}"`));
      assert.match(html, new RegExp(`href="${asset.path}" download="billy-[a-z0-9-]+\\.png"`));
    }
    assert.match(html, /id="lightbox"/);
    assert.match(html, /data-lb="in"/);
    assert.match(html, /7-inch tablet screenshot/);
    assert.match(html, /App Store icon/);

    for (const [store, bundle] of [
      ['apple', 'downloads/billy-app-store-assets.zip'],
      ['google', 'downloads/billy-google-play-assets.zip'],
    ] as const) {
      assert.match(html, new RegExp(`href="${bundle}" download`));
      const zip = readFileSync(path.join(dir, bundle));
      assert.equal(zip.readUInt32LE(0), 0x04034b50);
      const end = zip.length - 22;
      assert.equal(zip.readUInt32LE(end), 0x06054b50);
      const expected = packet.assets.filter((asset) =>
        store === 'apple' ? asset.slot.startsWith('apple') : asset.slot.startsWith('play'),
      ).length;
      assert.equal(zip.readUInt16LE(end + 10), expected);
      assert.ok(
        zip.includes(
          Buffer.from(
            store === 'apple'
              ? 'iphone/billy-iphone-en-us-1.png'
              : 'tablet-10in/billy-tablet-10in-en-us-1.png',
          ),
        ),
      );
    }

    const access = html.slice(html.indexOf('id="store-access"'), html.indexOf('id="privacy"'));
    assert.match(access, /optional/);
    assert.match(access, /App Store Connect API key/);
    assert.match(access, /Google Play Developer API service account/);
    assert.match(access, /Generate API Key/);
    assert.match(access, /Create new key/);
    assert.match(access, /AGENTSHIP_APPLE_KEY_ID/);
    assert.match(access, /AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH/);
    assert.match(access, /configure_store_credentials/);
    assert.match(access, /Not connected/);

    assert.equal(/<(script|link|img)\b[^>]*\b(?:src|href)\s*=\s*["']https?:/i.test(html), false);
    assert.equal(html.includes('cdn'), false);
    assert.equal(html.includes('NOT SUBMITTABLE'), false);
  });

  it('shows a connected store when credentials are configured', () => {
    const html = renderReviewPage(manifest(), home, {
      credentials: [
        {
          store: 'apple',
          state: 'configured',
          source: 'file',
          identity: 'ABC123DEFG',
          problems: [],
        },
        { store: 'google', state: 'missing', problems: [] },
      ],
    });
    assert.match(html, /Connected · ABC123DEFG · file/);
    assert.match(html, /store_access\.google/);
    assert.equal(html.includes('store_access.apple'), false);
  });
});

function manifest(): PacketManifest {
  const shots: Array<[Asset['slot'], number, number, boolean]> = [
    ['apple.iphone', 1206, 2622, false],
    ['apple.ipad', 2064, 2752, false],
    ['apple.icon', 1024, 1024, false],
    ['play.phone', 1080, 1920, false],
    ['play.tablet7', 1200, 1920, false],
    ['play.tablet10', 1600, 2560, false],
    ['play.feature_graphic', 1024, 500, false],
    ['play.icon', 512, 512, true],
  ];
  return {
    id: 'review-actions-packet',
    schemaVersion: 'agentship.packet.v1',
    revision: 2,
    createdAt: '2026-11-01T00:00:00.000Z',
    snapshotVersion: '2026-10-18.1',
    toolVersion: '0.1.0',
    renderer: { sharp: '0', satori: '0', resvg: '0' },
    project: {
      identity: {
        displayName: 'billy',
        version: '1.0.0',
        buildNumber: '1',
        ios: { bundleId: 'com.example.billy', ascAppId: 'REPLACE_WITH_APP_STORE_CONNECT_APP_ID' },
      },
      permissions: [
        { platform: 'ios', key: 'NSCameraUsageDescription', reasonPresent: true },
        { platform: 'android', key: 'android.permission.INTERNET', reasonPresent: false },
        {
          platform: 'android',
          key: 'android.permission.SYSTEM_ALERT_WINDOW',
          reasonPresent: false,
        },
        {
          platform: 'android',
          key: 'android.permission.READ_EXTERNAL_STORAGE',
          reasonPresent: false,
        },
      ],
    },
    stores: ['apple', 'google'],
    locales: ['en-US'],
    tokensHash: 'tokens',
    metadata: {
      apple: {
        'en-US': {
          name: 'billy',
          subtitle: 'Billy is fun, local-first bill spli',
          description: 'Billy is fun, local-first bill splitting.',
          keywords: 'billy,for,bill,split,roommates',
        },
      },
      google: {
        'en-US': {
          title: 'billy',
          shortDescription: 'Split bills with friends.',
          fullDescription: 'Billy is fun, local-first bill splitting.',
        },
      },
    },
    assets: shots.map(([slot, width, height, hasAlpha]) => ({
      slot,
      locale: 'en-US',
      path: `assets/${slot.replace('.', '-')}-en-US.png`,
      sha256: 'abc',
      width,
      height,
      format: 'png',
      hasAlpha,
      captureIds: [],
    })),
    consoleChecklist: [
      { id: 'policy.content_rating', store: 'google', detail: 'Content rating is not posted.' },
    ],
    privacy: {
      practices: [],
      appleSheet: { status: 'checklist', writeEndpoint: 'unverified' },
      playCsv: 'Question ID,Response ID\n',
      confirmed: true,
      filing: 'checklist',
    },
    preflight: [
      {
        id: 'asset.play_phone.below_target',
        severity: 'warning',
        store: 'google',
        stage: 'assets',
        message: 'Play phone screenshots are 3.',
        fix: 'Add captures.',
      },
    ],
    acknowledgedWarningIds: ['privacy.permission.undeclared', 'apple.screenshot_class.conflict'],
    requiresLogin: false,
    submittable: true,
    stage: 'sealed',
  };
}

describe('blocker guidance coverage', () => {
  const REQUIRED_IDS = [
    'asset.capture.upscale',
    'asset.locale.missing',
    'asset.locale.skipped',
    'capture.command.failed',
    'capture.command.missing',
    'capture.command.output',
    'capture.directory.missing',
    'capture.empty',
    'capture.unreadable',
    'design.splash.missing',
    'locale.defaulted',
    'locale.draft_translation',
    'metadata.locale.unsupported',
    'metadata.play_short.format',
    'metadata.play_title.emoji',
    'privacy.map.incomplete',
    'privacy.map.unverified',
    'privacy.purpose.unmapped',
    'privacy.unmapped',
    'project.framework.ambiguous',
    'project.identity.conflict',
    'project.identity.dynamic_config',
    'project.identity.ios',
    'project.identity.android',
    'project.root.missing',
    'verify.identity.drift',
    'verify.snapshot.drift',
    'verify.state.unknown',
    'verify.store.unreadable',
    'verify.version.drift',
  ];

  it('has actionable guidance for every known blocker id', () => {
    for (const id of REQUIRED_IDS) {
      const guidance = ACTION_GUIDANCE[id];
      assert.ok(guidance, `missing guidance for ${id}`);
      assert.ok(guidance.title.length > 0, `${id} needs a title`);
      assert.ok(
        (guidance.steps?.length ?? 0) > 0 || guidance.tool,
        `${id} needs steps or a delegatable tool`,
      );
    }
  });

  it('injects runnable tool args and config snippets', () => {
    const packet = manifest();
    packet.preflight = [
      {
        id: 'metadata.limit',
        severity: 'blocker',
        store: 'apple',
        stage: 'metadata',
        field: 'description',
        message: 'Too long.',
        fix: 'Shorten it.',
      },
      {
        id: 'apple.privacy_policy_url.missing',
        severity: 'blocker',
        store: 'apple',
        stage: 'preflight',
        message: 'Missing privacy URL.',
        fix: 'Set it.',
      },
      {
        id: 'asset.locale.missing',
        severity: 'warning',
        store: 'apple',
        stage: 'assets',
        field: 'fr-FR',
        message: 'No screenshot for fr-FR.',
        fix: 'Render it.',
      },
    ];
    const plan = actionPlan(packet, []);
    const byId = new Map(plan.map((item) => [item.id, item]));
    assert.deepEqual(byId.get('metadata.limit')?.tool?.args, {
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    assert.deepEqual(byId.get('asset.locale.missing')?.tool?.args, {
      stores: ['apple', 'google'],
      locales: ['fr-FR'],
    });
    assert.match(
      byId.get('apple.privacy_policy_url.missing')?.snippet?.text ?? '',
      /privacyPolicyUrl/,
    );
  });
});

describe('creative variant review page', () => {
  it('badges variants, marks the pick, and offers copyable pick calls', async () => {
    const packet = manifest();
    packet.creativePicks = { 'apple.product_page_header:en-US': 'b' };
    packet.assets.push(
      {
        slot: 'apple.product_page_header',
        locale: 'en-US',
        path: 'assets/apple-product_page_header-en-US-a.png',
        sha256: 'aaa',
        width: 3840,
        height: 1646,
        format: 'png',
        hasAlpha: false,
        captureIds: ['list'],
        variant: 'a',
        variantLabel: 'split · coral',
      },
      {
        slot: 'apple.product_page_header',
        locale: 'en-US',
        path: 'assets/apple-product_page_header-en-US-b.png',
        sha256: 'bbb',
        width: 3840,
        height: 1646,
        format: 'png',
        hasAlpha: false,
        captureIds: ['list'],
        variant: 'b',
        variantLabel: 'stacked · coral',
      },
    );
    const dir = packetDir(packet.id);
    mkdirSync(path.join(dir, 'assets'), { recursive: true });
    for (const asset of packet.assets) {
      writeFileSync(path.join(dir, asset.path), 'png');
    }
    const html = renderReviewPage(packet, dir);
    assert.match(html, /Variant A · split · coral/);
    assert.match(html, /Variant B · stacked · coral/);
    assert.match(html, /badge verified">Picked</);
    assert.match(html, /record_creative_pick/);
    assert.match(html, /Pick variant B/);
    assert.match(html, /download="billy-product-page-header-en-us-\d+-variant-b\.png"/);
  });
});
