import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  type Asset,
  type AssetSlot,
  type Finding,
  type FindingStore,
  finding,
  sha256,
} from '../domain.js';
import { findChromium } from './html-shots.js';

export type SlotTarget = { slot: AssetSlot; size: [number, number] };

const KNOWN_PANEL_SLOTS: AssetSlot[] = [
  'apple.iphone',
  'apple.ipad',
  'play.phone',
  'play.tablet7',
  'play.tablet10',
  'apple.product_page_header',
  'apple.search_results',
  'play.feature_graphic',
];

/** Slots that carry creative variants a/b instead of a single image per locale. */
const CREATIVE_SLOTS = new Set<AssetSlot>(['apple.product_page_header', 'apple.search_results']);

type PanelMeta = {
  index: number;
  slot: string | null;
  locale: string | null;
  capture: string | null;
  variant: string | null;
  label: string | null;
  width: number;
  height: number;
};

type SelectedPanel = {
  meta: PanelMeta;
  target: SlotTarget;
  locale: string;
  output: string;
  variant?: 'a' | 'b';
  variantLabel?: string;
};

function findingStoreForSlot(slot: string): FindingStore {
  if (slot.startsWith('apple.')) return 'apple';
  if (slot.startsWith('play.')) return 'google';
  return 'project';
}

/**
 * Render agent-authored HTML panels into store screenshot slots.
 *
 * The HTML file declares `.panel` elements. Each panel carries:
 *   data-slot="apple.iphone"   (required when the request covers several slots)
 *   data-locale="en-US"        (defaults to the project's primary locale)
 *   data-capture="01-home"     (optional; recorded on the asset)
 *   data-variant="a"|"b"       (creative slots only; defaults to a then b in DOM order)
 *   data-label="..."           (creative slots only; human label on the variant)
 *
 * Panels are rendered at their authored CSS size and captured at the device
 * scale needed to hit the real store pixel size. Local relative assets and
 * fonts are allowed; network requests are blocked so rendering stays offline.
 * Missing panels only warn for non-optional slots; optional slots (creative
 * assets, feature graphic) are replaced when present and kept otherwise.
 */
export async function renderHtmlPanels(input: {
  htmlPath: string;
  slots: SlotTarget[];
  locales: string[];
  defaultLocale: string;
  outputDir: string;
  optionalSlots?: AssetSlot[];
}): Promise<{ assets: Asset[]; findings: Finding[] }> {
  if (!existsSync(input.htmlPath)) {
    throw new Error(`Panel HTML not found: ${input.htmlPath}`);
  }
  let chromium: typeof import('playwright-core').chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new Error(
      'Panel HTML rendering needs playwright-core. Install it and a Chrome/Chromium binary (or set AGENTSHIP_CHROMIUM_PATH). The default vector backend needs neither.',
    );
  }
  const executablePath = findChromium();
  if (!executablePath) {
    throw new Error(
      'Panel HTML rendering found no Chromium/Chrome binary. Set AGENTSHIP_CHROMIUM_PATH or install Chrome/Chromium (npx playwright install chromium). The default vector backend needs neither.',
    );
  }
  mkdirSync(input.outputDir, { recursive: true });
  const fileUrl = pathToFileURL(input.htmlPath).href;
  const blocked = new Set<string>();
  const guard = async (context: import('playwright-core').BrowserContext): Promise<void> => {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (/^(https?|wss?):/i.test(url)) {
        blocked.add(url);
        return route.abort();
      }
      return route.continue();
    });
  };
  const settle = async (page: import('playwright-core').Page): Promise<void> => {
    await page.goto(fileUrl, { waitUntil: 'load', timeout: 30_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images).map(async (img) => {
          if (!img.complete) {
            await new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            });
          }
          try {
            await img.decode();
          } catch {
            // Broken images still resolve; the exporter renders what the browser shows.
          }
        }),
      );
      await document.fonts.ready;
    });
  };
  const launchArgs = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--disable-lcd-text',
    '--allow-file-access-from-files',
  ];
  const browser = await chromium.launch({ executablePath, headless: true, args: launchArgs });
  try {
    const measureContext = await browser.newContext({
      viewport: { width: 1600, height: 1200 },
      deviceScaleFactor: 1,
    });
    await guard(measureContext);
    const measurePage = await measureContext.newPage();
    await settle(measurePage);
    const measured = await measurePage.evaluate(() => {
      const root = document.documentElement;
      const body = document.body;
      const panels = Array.from(document.querySelectorAll('.panel'));
      return {
        width: Math.max(root.scrollWidth, body?.scrollWidth ?? 0, 1),
        height: Math.max(root.scrollHeight, body?.scrollHeight ?? 0, 1),
        panels: panels.map((el, index) => {
          const rect = el.getBoundingClientRect();
          return {
            index,
            slot: el.getAttribute('data-slot'),
            locale: el.getAttribute('data-locale'),
            capture: el.getAttribute('data-capture'),
            variant: el.getAttribute('data-variant'),
            label: el.getAttribute('data-label'),
            width: rect.width,
            height: rect.height,
          };
        }),
      };
    });
    await measureContext.close();
    if (measured.panels.length === 0) {
      throw new Error(`No .panel elements found in ${input.htmlPath}.`);
    }

    const findings: Finding[] = [];
    const selected: SelectedPanel[] = [];
    const counts = new Map<string, number>();
    const usedVariants = new Set<string>();
    for (const meta of measured.panels as PanelMeta[]) {
      const label = `Panel ${meta.index + 1}`;
      if (
        !Number.isFinite(meta.width) ||
        !Number.isFinite(meta.height) ||
        meta.width <= 0 ||
        meta.height <= 0
      ) {
        findings.push(
          finding({
            id: 'asset.panel.invalid',
            severity: 'blocker',
            store: 'project',
            stage: 'assets',
            field: 'panelHtmlPath',
            message: `${label} has no visible box (${meta.width}×${meta.height}).`,
            fix: 'Give every .panel an explicit width and height in CSS.',
          }),
        );
        continue;
      }
      let requestedSlot: string | null = meta.slot;
      if (!requestedSlot) {
        if (input.slots.length === 1) {
          requestedSlot = input.slots[0]?.slot ?? 'apple.iphone';
        } else {
          findings.push(
            finding({
              id: 'asset.panel.slot_missing',
              severity: 'blocker',
              store: 'project',
              stage: 'assets',
              field: 'panelHtmlPath',
              message: `${label} has no data-slot and the request covers ${input.slots.length} slots.`,
              fix: `Add data-slot="${input.slots[0]?.slot ?? 'apple.iphone'}" to each .panel.`,
            }),
          );
          continue;
        }
      }
      const target = input.slots.find((item) => item.slot === requestedSlot);
      if (!target) {
        if (!KNOWN_PANEL_SLOTS.includes(requestedSlot as AssetSlot)) {
          findings.push(
            finding({
              id: 'asset.panel.slot_unknown',
              severity: 'warning',
              store: 'project',
              stage: 'assets',
              field: 'panelHtmlPath',
              message: `${label} targets unknown slot "${requestedSlot}".`,
              fix: `Use one of: ${KNOWN_PANEL_SLOTS.join(', ')}.`,
            }),
          );
        }
        continue;
      }
      const locale = meta.locale ?? input.defaultLocale;
      if (!input.locales.includes(locale)) {
        continue;
      }
      const [targetWidth, targetHeight] = target.size;
      const expectedHeight = (meta.height * targetWidth) / meta.width;
      const drift = Math.abs(expectedHeight - targetHeight) / targetHeight;
      if (drift > 0.005) {
        findings.push(
          finding({
            id: 'asset.panel.ratio',
            severity: 'warning',
            store: findingStoreForSlot(target.slot),
            stage: 'assets',
            field: `${target.slot}/${locale}`,
            message: `${label} has aspect ratio ${(meta.width / meta.height).toFixed(4)}; ${target.slot} is ${(targetWidth / targetHeight).toFixed(4)}. Edges are centre-cropped.`,
            fix: `Author the panel at ${targetWidth}×${targetHeight}'s ratio (${(targetWidth / targetHeight).toFixed(4)}) so nothing gets cropped.`,
          }),
        );
      }
      let variant: 'a' | 'b' | undefined;
      let variantLabel: string | undefined;
      if (CREATIVE_SLOTS.has(target.slot)) {
        const variantBase = `${target.slot}|${locale}`;
        const requested = meta.variant === 'a' || meta.variant === 'b' ? meta.variant : undefined;
        const available = (['a', 'b'] as const).find(
          (candidate) => !usedVariants.has(`${variantBase}|${candidate}`),
        );
        if (requested && usedVariants.has(`${variantBase}|${requested}`)) {
          findings.push(
            finding({
              id: 'asset.panel.variant',
              severity: 'warning',
              store: findingStoreForSlot(target.slot),
              stage: 'assets',
              field: `${target.slot}/${locale}`,
              message: `${label} repeats creative variant "${requested}" for ${target.slot}/${locale}.`,
              fix: 'Use data-variant="a" once and data-variant="b" once per creative slot and locale.',
            }),
          );
          continue;
        }
        if (!requested && !available) {
          findings.push(
            finding({
              id: 'asset.panel.variant',
              severity: 'warning',
              store: findingStoreForSlot(target.slot),
              stage: 'assets',
              field: `${target.slot}/${locale}`,
              message: `${label} is a third creative panel for ${target.slot}/${locale}; only variants a and b exist.`,
              fix: 'Keep at most two panels per creative slot and locale, optionally tagged data-variant="a" and data-variant="b".',
            }),
          );
          continue;
        }
        variant = requested ?? available;
        if (variant) {
          usedVariants.add(`${variantBase}|${variant}`);
          variantLabel = meta.label ?? 'html panel';
        }
      }
      const base = `${target.slot.replaceAll('.', '-')}-${locale}`;
      const index = (counts.get(base) ?? 0) + 1;
      counts.set(base, index);
      selected.push({
        meta,
        target,
        locale,
        output: path.join(input.outputDir, `${base}-${index}.png`),
        ...(variant ? { variant, variantLabel } : {}),
      });
    }

    const groups = new Map<string, { dsf: number; panels: SelectedPanel[] }>();
    for (const entry of selected) {
      const dsf = entry.target.size[0] / entry.meta.width;
      const key = `${entry.target.slot}:${entry.meta.width}x${entry.meta.height}`;
      const group = groups.get(key);
      if (group) {
        group.panels.push(entry);
      } else {
        groups.set(key, { dsf, panels: [entry] });
      }
    }

    const assets: Asset[] = [];
    for (const group of groups.values()) {
      const context = await browser.newContext({
        viewport: { width: Math.ceil(measured.width), height: Math.ceil(measured.height) },
        deviceScaleFactor: group.dsf,
      });
      await guard(context);
      const page = await context.newPage();
      await settle(page);
      for (const entry of group.panels) {
        const raw = await page.locator('.panel').nth(entry.meta.index).screenshot({
          type: 'png',
          animations: 'disabled',
        });
        const encoded = await sharp(raw)
          .resize(entry.target.size[0], entry.target.size[1], { fit: 'cover', position: 'centre' })
          .flatten({ background: '#ffffff' })
          .removeAlpha()
          .png({ compressionLevel: 9 })
          .toBuffer();
        writeFileSync(entry.output, encoded);
        assets.push({
          slot: entry.target.slot,
          locale: entry.locale,
          path: entry.output,
          sha256: sha256(encoded),
          width: entry.target.size[0],
          height: entry.target.size[1],
          format: 'png',
          hasAlpha: false,
          captureIds: entry.meta.capture ? [entry.meta.capture] : [],
          ...(entry.variant ? { variant: entry.variant, variantLabel: entry.variantLabel } : {}),
        });
      }
      await context.close();
    }

    if (blocked.size > 0) {
      const urls = [...blocked].slice(0, 5).join(', ');
      findings.push(
        finding({
          id: 'asset.panel.network_blocked',
          severity: 'warning',
          store: 'both',
          stage: 'assets',
          field: 'panelHtmlPath',
          message: `Blocked network request(s) while rendering panels: ${urls}.`,
          fix: 'Make the panel HTML self-contained: use local relative fonts/captures or data URIs. The renderer is offline.',
        }),
      );
    }
    const optional = new Set(input.optionalSlots ?? []);
    for (const target of input.slots) {
      if (optional.has(target.slot)) {
        continue;
      }
      for (const locale of input.locales) {
        if (!assets.some((asset) => asset.slot === target.slot && asset.locale === locale)) {
          findings.push(
            finding({
              id: 'asset.panel.missing',
              severity: 'warning',
              store: findingStoreForSlot(target.slot),
              stage: 'assets',
              field: `${target.slot}/${locale}`,
              message: `No .panel rendered for ${target.slot}/${locale}.`,
              fix: `Add a .panel with data-slot="${target.slot}"${input.locales.length > 1 ? ` data-locale="${locale}"` : ''} to the panel HTML.`,
            }),
          );
        }
      }
    }
    return { assets, findings };
  } finally {
    await browser.close();
  }
}
