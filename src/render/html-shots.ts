import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { DesignTokens } from '../domain.js';
import { type AppCategory, appCategory, categoryStyle } from './category.js';
import { contrast, readableOn } from './story.js';

export type HtmlBackendInput = {
  tokens: DesignTokens;
  capturePath?: string;
  headline: string;
  subhead: string;
  width: number;
  height: number;
  feature: boolean;
  scene?: number;
  brandName?: string;
  category?: AppCategory;
  output: string;
};

/** Find a Chromium/Chrome binary without assuming a Playwright browser download. */
export function findChromium(): string | undefined {
  const env =
    process.env.AGENTSHIP_CHROMIUM_PATH ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const candidates: string[] = [];
  if (env) candidates.push(env);
  const cache = path.join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse()) {
      candidates.push(
        path.join(
          cache,
          entry,
          'chrome-mac-arm64',
          'Google Chrome for Testing.app',
          'Contents',
          'MacOS',
          'Google Chrome for Testing',
        ),
        path.join(
          cache,
          entry,
          'chrome-mac',
          'Google Chrome for Testing.app',
          'Contents',
          'MacOS',
          'Google Chrome for Testing',
        ),
        path.join(cache, entry, 'chrome-linux', 'chrome'),
      );
    }
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  );
  return candidates.find((candidate) => existsSync(candidate));
}

export function htmlBackendAvailable(): boolean {
  return Boolean(findChromium());
}

function dataUri(bytes: Buffer, mime: string): string {
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function mimeOf(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.ttf') return 'font/ttf';
  if (ext === '.otf') return 'font/otf';
  if (ext === '.woff') return 'font/woff';
  if (ext === '.woff2') return 'font/woff2';
  return 'image/png';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function headlineHtml(value: string): string {
  const parts = value.split('*');
  return parts
    .map((part, index) =>
      index % 2 === 1 && part.trim().length > 0
        ? `<span class="hl">${escapeHtml(part)}</span>`
        : escapeHtml(part),
    )
    .join('');
}

function motifHtml(motif: string): string {
  switch (motif) {
    case 'ledger':
      return '<div class="motif ledger"><i></i><i></i><i></i><i></i></div>';
    case 'route':
      return '<div class="motif route"><b></b><b></b><b></b><b></b></div>';
    case 'cards':
      return '<div class="motif cards"><i></i><i></i></div>';
    case 'pulse':
      return '<div class="motif pulse"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
    case 'steam':
      return '<div class="motif steam"><i></i><i></i><i></i></div>';
    case 'grid':
      return '<div class="motif grid">' + '<i></i>'.repeat(6) + '</div>';
    case 'spark':
      return '<div class="motif spark"><b></b><b></b><b></b></div>';
    default:
      return '<div class="motif arc"></div>';
  }
}

export async function renderHtmlFramed(input: HtmlBackendInput): Promise<{
  path: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  findings: [];
}> {
  let chromium: typeof import('playwright-core').chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new Error(
      'HTML screenshot backend needs playwright-core. Install it and a Chromium/Chrome binary (or set AGENTSHIP_CHROMIUM_PATH). The default vector backend needs neither.',
    );
  }
  const executablePath = findChromium();
  if (!executablePath) {
    throw new Error(
      'HTML screenshot backend found no Chromium/Chrome binary. Set AGENTSHIP_CHROMIUM_PATH or install Chrome/Chromium (npx playwright install chromium). The default vector backend needs neither.',
    );
  }
  const category = input.category ?? appCategory(`${input.brandName ?? ''}`);
  const style = categoryStyle(category, input.tokens);
  const sceneText = readableOn(style.from, [
    input.tokens.color.text,
    input.tokens.color.surface,
    '#111111',
  ]);
  const highlight =
    contrast(input.tokens.color.accent, style.from) >= 1.25
      ? input.tokens.color.accent
      : input.tokens.color.primary;
  const highlightText = readableOn(highlight, [sceneText, '#111111', '#FFFFFF']);
  const fontCss = input.tokens.font.files
    .map(
      (file) =>
        `@font-face{font-family:"${input.tokens.font.family}";src:url("${dataUri(readFileSync(file.path), mimeOf(file.path))}");font-weight:${file.weight};font-style:normal;font-display:block}`,
    )
    .join('\n');
  const imageSrc = input.capturePath
    ? dataUri(readFileSync(input.capturePath), mimeOf(input.capturePath))
    : undefined;
  const logoSrc = input.tokens.logo
    ? dataUri(readFileSync(input.tokens.logo.path), mimeOf(input.tokens.logo.path))
    : undefined;
  const background = input.tokens.backgroundOverride
    ? `url("${dataUri(readFileSync(input.tokens.backgroundOverride.path), mimeOf(input.tokens.backgroundOverride.path))}") center/cover no-repeat`
    : `linear-gradient(135deg, ${style.from} 0%, ${style.to} 100%)`;
  const landscape = input.feature || input.width > input.height;
  let deviceWidth = 0;
  let deviceHeight = 0;
  if (imageSrc && input.capturePath) {
    const meta = await sharp(input.capturePath).metadata();
    const sw = meta.width ?? 9;
    const sh = meta.height ?? 19.5;
    const maxH = landscape
      ? input.height * 0.84
      : input.height * (input.width / input.height > 0.7 ? 0.62 : 0.66);
    const maxW = landscape ? input.width * 0.36 : input.width * 0.78;
    const scale = Math.min(maxW / sw, maxH / sh);
    deviceWidth = Math.round(sw * scale);
    deviceHeight = Math.round(sh * scale);
  }
  const brandRow = [
    logoSrc ? `<img class="logo" src="${logoSrc}" alt="">` : '',
    input.brandName ? `<span class="brand-name">${escapeHtml(input.brandName)}</span>` : '',
  ].join('');
  const copy = `
    <div class="copy">
      ${brandRow ? `<div class="brand">${brandRow}</div>` : ''}
      <div class="accent-bar"></div>
      <h1>${headlineHtml(input.headline)}</h1>
      ${input.subhead ? `<p class="sub">${escapeHtml(input.subhead)}</p>` : ''}
    </div>`;
  const hero = (input.scene ?? 0) === 0;
  const chips =
    hero && category === 'finance'
      ? '<div class="chip chip-a"><i></i>Settled</div><div class="chip chip-b"><i></i>Split in seconds</div>'
      : hero && category === 'travel'
        ? '<div class="chip chip-a"><i></i>Trip ledger</div>'
        : hero && category === 'productivity'
          ? '<div class="chip chip-a"><i></i>In order</div>'
          : '';
  const device =
    imageSrc && deviceWidth > 0
      ? `<div class="device-wrap"><div class="device-stage" style="width:${deviceWidth}px;height:${deviceHeight}px"><div class="device" style="width:100%;height:100%"><img src="${imageSrc}" alt=""></div>${chips}</div></div>`
      : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss}
*{box-sizing:border-box}
html,body{margin:0;width:${input.width}px;height:${input.height}px;overflow:hidden}
body{font-family:"${input.tokens.font.family}",Inter,system-ui,sans-serif}
.canvas{position:relative;width:${input.width}px;height:${input.height}px;overflow:hidden;background:${background};color:${sceneText};display:flex;flex-direction:${landscape ? 'row' : 'column'};align-items:${landscape ? 'center' : 'stretch'};justify-content:${landscape ? 'space-between' : 'flex-start'};padding:${landscape ? '8% 7%' : '7% 7% 0'};gap:${landscape ? '4%' : '0'}}
.copy{position:relative;z-index:2;display:flex;flex-direction:column;align-items:${landscape ? 'flex-start' : 'flex-start'};max-width:${landscape ? '56%' : '100%'}}
.brand{display:flex;align-items:center;gap:${Math.round(input.width * (landscape ? 0.012 : 0.018))}px;margin-bottom:${Math.round(input.width * 0.035)}px}
.logo{width:${Math.round(input.width * (landscape ? 0.038 : 0.07))}px;height:${Math.round(input.width * (landscape ? 0.038 : 0.07))}px;border-radius:24%;object-fit:cover;background:#fff}
.brand-name{font-size:${Math.round(input.width * (landscape ? 0.026 : 0.045))}px;font-weight:800;letter-spacing:-.03em;color:${sceneText}}
.accent-bar{width:${Math.round(input.width * 0.065)}px;height:${Math.max(6, Math.round(input.width * 0.009))}px;border-radius:999px;background:${highlight};margin-bottom:${Math.round(input.width * 0.022)}px}
h1{font-size:${Math.round(input.width * (landscape ? 0.062 : input.width / input.height > 0.7 ? 0.075 : 0.105))}px;line-height:1.02;letter-spacing:-.035em;font-weight:800;margin:0;max-width:${landscape ? '100%' : '96%'};text-wrap:balance;color:${sceneText}}
.hl{background:${highlight};color:${highlightText};border-radius:.18em;padding:0 .12em;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.sub{font-size:${Math.round(input.width * (landscape ? 0.025 : 0.038))}px;line-height:1.3;font-weight:500;color:${sceneText};opacity:.82;margin:${Math.round(input.width * 0.022)}px 0 0}
.device-wrap{position:relative;z-index:2;display:flex;justify-content:center;align-items:center;flex:1;margin-top:${landscape ? 0 : Math.round(input.height * 0.045)}px;margin-bottom:${landscape ? 0 : Math.round(input.height * 0.04)}px}
.device-stage{position:relative;flex:none}
.device{position:absolute;inset:0;border-radius:${Math.round(input.width * (landscape ? 0.035 : 0.075))}px;background:#0c0c0d;padding:${Math.max(6, Math.round(input.width * (landscape ? 0.006 : 0.012)))}px;box-shadow:0 ${Math.round(input.width * 0.03)}px ${Math.round(input.width * 0.075)}px rgba(0,0,0,.30),0 0 0 1px rgba(255,255,255,.18)}
.device img{display:block;width:100%;height:100%;object-fit:cover;object-position:top;border-radius:${Math.round(input.width * (landscape ? 0.029 : 0.064))}px}
.chip{position:absolute;z-index:3;display:flex;align-items:center;gap:8px;background:#fff;color:#111;border-radius:999px;padding:${Math.round(input.width * 0.014)}px ${Math.round(input.width * 0.022)}px;font-size:${Math.round(input.width * 0.024)}px;font-weight:700;box-shadow:0 14px 34px rgba(0,0,0,.16);white-space:nowrap}
.chip i{width:8px;height:8px;border-radius:50%;background:${input.tokens.color.primary}}
.chip-a{left:-14%;top:12%;transform:rotate(-4deg)}
.chip-b{right:-12%;bottom:18%;transform:rotate(3deg)}
.motif{position:absolute;inset:0;pointer-events:none;z-index:0}
.motif i,.motif b{position:absolute;display:block}
.motif.arc:after{content:"";position:absolute;right:-12%;top:-18%;width:56%;aspect-ratio:1;border-radius:50%;background:${highlight};opacity:.18}
.motif.ledger i{border-radius:999px;background:${highlight};opacity:.16}
.motif.ledger i:nth-child(1){left:6%;top:76%;width:22%;height:.6%;min-height:4px}
.motif.ledger i:nth-child(2){left:6%;top:80%;width:18%;height:.6%;min-height:4px;opacity:.13}
.motif.ledger i:nth-child(3){left:6%;top:84%;width:14%;height:.6%;min-height:4px;opacity:.10}
.motif.ledger i:nth-child(4){left:6%;top:88%;width:10%;height:.6%;min-height:4px;opacity:.07}
.motif.route b{width:2.4%;aspect-ratio:1;border-radius:50%;background:${highlight};opacity:.5}
.motif.route b:nth-child(1){left:7%;top:14%}
.motif.route b:nth-child(2){left:13%;top:22%;width:1.3%;opacity:.4}
.motif.route b:nth-child(3){left:20%;top:17%;width:1.3%;opacity:.35}
.motif.route b:nth-child(4){left:26%;top:26%;width:2.4%;opacity:.5}
.motif.cards i{width:26%;height:16%;border-radius:24px;background:${highlight};opacity:.2;transform:rotate(-5deg)}
.motif.cards i:nth-child(1){left:4%;top:74%}
.motif.cards i:nth-child(2){left:8%;top:67%;transform:rotate(4deg);opacity:.28}
.motif.pulse i{width:2%;height:.7%;min-height:5px;border-radius:999px;background:${highlight};opacity:.38}
.motif.pulse i:nth-child(1){left:8%;top:82%}
.motif.pulse i:nth-child(2){left:11%;top:80%;transform:rotate(28deg)}
.motif.pulse i:nth-child(3){left:14%;top:84%;transform:rotate(-28deg)}
.motif.pulse i:nth-child(4){left:17%;top:81%;transform:rotate(24deg)}
.motif.pulse i:nth-child(5){left:20%;top:83%;transform:rotate(-24deg)}
.motif.pulse i:nth-child(6){left:23%;top:82%}
.motif.steam i{width:.5%;min-width:4px;height:11%;border-radius:999px;background:${highlight};opacity:.22}
.motif.steam i:nth-child(1){left:8%;top:9%}
.motif.steam i:nth-child(2){left:11%;top:13%;opacity:.17}
.motif.steam i:nth-child(3){left:14%;top:8%;opacity:.14}
.motif.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2%;width:18%;left:5%;top:73%;opacity:.2}
.motif.grid i{position:static;aspect-ratio:1;border-radius:8px;background:${highlight}}
.motif.spark b{border-radius:50%;background:${highlight};opacity:.18}
.motif.spark b:nth-child(1){left:8%;top:12%;width:12%;aspect-ratio:1}
.motif.spark b:nth-child(2){left:16%;top:26%;width:6%;aspect-ratio:1;opacity:.22}
.motif.spark b:nth-child(3){left:6%;top:30%;width:4%;aspect-ratio:1;opacity:.28}
</style></head><body><div class="canvas">${motifHtml(style.motif)}${copy}${device}</div></body></html>`;

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      '--disable-lcd-text',
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: input.width, height: input.height },
      deviceScaleFactor: 1,
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images).map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                img.onload = resolve;
                img.onerror = resolve;
              }),
        ),
      );
    });
    const png = await page.screenshot({ type: 'png' });
    const opaque = await sharp(png)
      .flatten({ background: input.tokens.color.background })
      .removeAlpha()
      .png({ compressionLevel: 9 })
      .toBuffer();
    writeFileSync(input.output, opaque);
    return {
      path: input.output,
      width: input.width,
      height: input.height,
      hasAlpha: false,
      findings: [],
    };
  } finally {
    await browser.close();
  }
}
