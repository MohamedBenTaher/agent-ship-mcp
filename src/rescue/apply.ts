import { writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  type Asset,
  type AssetSlot,
  type DataPractice,
  type MetadataDraft,
  type PacketManifest,
  type Store,
  sha256,
} from '../domain.js';
import { fieldMaxBytes, fieldMaxChars, fitKeywords } from '../metadata/limits.js';
import { loadSnapshot, pair } from '../snapshot.js';
import { metadataFieldMentioned, type TranslationAction } from '../translate/translate.js';

export type RescueEdits = {
  drafts: MetadataDraft[];
  assets: Asset[];
  practices: DataPractice[];
  locales: string[];
};

export async function applyRescueEdits(input: {
  store: Store;
  rawText: string;
  actions: TranslationAction[];
  drafts: MetadataDraft[];
  assets: Asset[];
  practices: DataPractice[];
  locales: string[];
}): Promise<RescueEdits> {
  let drafts = input.drafts.map((draft) => ({
    ...draft,
    fields: { ...draft.fields },
    groundedIn: [...draft.groundedIn],
  }));
  let assets = input.assets.map((asset) => ({ ...asset, captureIds: [...asset.captureIds] }));
  let practices = input.practices.map((practice) => ({
    ...practice,
    purposes: [...practice.purposes],
  }));
  let locales = [...input.locales];
  for (const action of input.actions) {
    if (!action.resubmit || action.target === 'build' || action.target === 'human') {
      continue;
    }
    if (action.target === 'metadata') {
      const applied = applyMetadataAction({
        store: input.store,
        rawText: input.rawText,
        action,
        drafts,
        locales,
      });
      drafts = applied.drafts;
      locales = applied.locales;
    } else if (action.target === 'asset') {
      assets = await applyAssetAction(assets, input.store);
    } else if (action.target === 'privacy') {
      practices = applyPrivacyAction(practices, action);
    } else {
      const unreachable: never = action.target;
      throw new Error(`rescue apply: unexpected target ${String(unreachable)}`);
    }
  }
  return { drafts, assets, practices, locales };
}

export function draftsFromManifest(
  manifest: PacketManifest,
  stored: MetadataDraft[],
): MetadataDraft[] {
  const drafts: MetadataDraft[] = [];
  for (const store of manifest.stores) {
    const locales = manifest.metadata[store] ?? {};
    for (const [locale, fields] of Object.entries(locales)) {
      const match = stored.find((draft) => draft.store === store && draft.locale === locale);
      drafts.push({
        store,
        locale,
        fields: { ...fields },
        groundedIn: match?.groundedIn.length ? [...match.groundedIn] : ['rescue'],
      });
    }
  }
  if (drafts.length > 0) {
    return drafts;
  }
  return stored.map((draft) => ({
    ...draft,
    fields: { ...draft.fields },
    groundedIn: [...draft.groundedIn],
  }));
}

function applyMetadataAction(input: {
  store: Store;
  rawText: string;
  action: TranslationAction;
  drafts: MetadataDraft[];
  locales: string[];
}): { drafts: MetadataDraft[]; locales: string[] } {
  const field =
    input.action.field ?? metadataFieldMentioned(`${input.rawText}\n${input.action.instruction}`);
  if (!field) {
    return { drafts: input.drafts, locales: input.locales };
  }
  if (field === 'locale') {
    return dropRejectedLocale(input.drafts, input.locales, input.rawText);
  }
  const drafts = input.drafts.map((draft) => {
    if (draft.store !== input.store) {
      return draft;
    }
    const key = canonicalField(input.store, field, draft.fields);
    const current = draft.fields[key];
    if (current === undefined || current.trim() === '') {
      return draft;
    }
    const next = editField(input.store, key, current);
    if (next === current) {
      return draft;
    }
    return { ...draft, fields: { ...draft.fields, [key]: next } };
  });
  return { drafts, locales: input.locales };
}

function canonicalField(store: Store, field: string, fields: Record<string, string>): string {
  if (store === 'google' && field === 'description') {
    return fields.fullDescription !== undefined ? 'fullDescription' : 'description';
  }
  if (store === 'apple' && field === 'fullDescription') {
    return 'description';
  }
  if (store === 'google' && field === 'name') {
    return 'title';
  }
  if (store === 'apple' && field === 'title') {
    return 'name';
  }
  if (store === 'google' && field === 'subtitle') {
    return 'shortDescription';
  }
  if (store === 'apple' && field === 'shortDescription') {
    return 'subtitle';
  }
  return field;
}

function editField(store: Store, field: string, value: string): string {
  const snapshot = loadSnapshot();
  if (field === 'keywords') {
    const maxBytes = fieldMaxBytes(snapshot, store, field);
    const dropped = dropLastTerm(value);
    if (maxBytes && Buffer.byteLength(dropped, 'utf8') > maxBytes && store === 'apple') {
      return fitKeywords(dropped, maxBytes, snapshot.apple.metadata.keywords.each_term_min_chars);
    }
    return dropped;
  }
  return shortenCopy(value, fieldMaxChars(snapshot, store, field));
}

export function shortenCopy(value: string, maxChars: number | undefined): string {
  const trimmed = value.trim();
  let next = trimmed;
  if (maxChars !== undefined && [...next].length > maxChars) {
    const sliced = [...next].slice(0, maxChars).join('').trim();
    const atWord = sliced.replace(/\s+\S*$/, '').trim();
    next = atWord || sliced;
  }
  if (next === trimmed) {
    const parts = next.split(/(?<=\.)\s+/);
    const head = parts.length > 1 ? parts.slice(0, -1).join(' ').trim() : '';
    if (head) {
      next = head;
    } else {
      const words = next.split(/\s+/);
      if (words.length > 1) {
        next = words.slice(0, -1).join(' ').trim();
      } else if ([...next].length > 2) {
        next = [...next].slice(0, -1).join('').trim();
      }
    }
  }
  if (!next || next === value) {
    return value;
  }
  return next;
}

function dropLastTerm(value: string): string {
  const terms = value
    .split(',')
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
  if (terms.length > 1) {
    return terms.slice(0, -1).join(',');
  }
  const only = terms[0] ?? value.trim();
  if ([...only].length > 2) {
    return [...only].slice(0, -1).join('');
  }
  return value;
}

function dropRejectedLocale(
  drafts: MetadataDraft[],
  locales: string[],
  rawText: string,
): { drafts: MetadataDraft[]; locales: string[] } {
  if (locales.length < 2) {
    return { drafts, locales };
  }
  const tag = rawText.match(/\b[a-z]{2}-[A-Za-z0-9]{2,8}\b/)?.[0];
  if (!tag || !locales.includes(tag)) {
    return { drafts, locales };
  }
  return {
    locales: locales.filter((locale) => locale !== tag),
    drafts: drafts.filter((draft) => draft.locale !== tag),
  };
}

async function applyAssetAction(assets: Asset[], store: Store): Promise<Asset[]> {
  const slots = slotsFor(store);
  const next: Asset[] = [];
  for (const asset of assets) {
    if (!slots.has(asset.slot)) {
      next.push(asset);
      continue;
    }
    next.push(await rewriteAsset(asset));
  }
  return next;
}

function slotsFor(store: Store): Set<AssetSlot> {
  if (store === 'apple') {
    return new Set(['apple.iphone', 'apple.ipad']);
  }
  return new Set(['play.phone', 'play.tablet7', 'play.tablet10', 'play.feature_graphic']);
}

async function rewriteAsset(asset: Asset): Promise<Asset> {
  const size = slotSize(asset.slot);
  if (!size) {
    return asset;
  }
  const wrongSize = asset.width !== size[0] || asset.height !== size[1];
  if (!wrongSize && !asset.hasAlpha) {
    return asset;
  }
  let image = sharp(asset.path).resize(size[0], size[1], { fit: 'fill' });
  if (asset.hasAlpha) {
    image = image.flatten({ background: { r: 255, g: 255, b: 255 } });
  }
  const bytes = await image.png().toBuffer();
  const digest = sha256(bytes);
  const out = path.join(
    path.dirname(asset.path),
    `rescue-${asset.slot.replace('.', '-')}-${safeLocale(asset.locale)}-${digest.slice(0, 8)}.png`,
  );
  writeFileSync(out, bytes);
  const meta = await sharp(bytes).metadata();
  return {
    ...asset,
    path: out,
    sha256: digest,
    width: meta.width ?? size[0],
    height: meta.height ?? size[1],
    hasAlpha: meta.hasAlpha === true,
    format: 'png',
  };
}

function slotSize(slot: AssetSlot): [number, number] | undefined {
  const snapshot = loadSnapshot();
  switch (slot) {
    case 'apple.iphone':
      return pair(snapshot.implementation_choices.apple_iphone_screenshot_px, slot);
    case 'apple.ipad':
      return pair(snapshot.implementation_choices.apple_ipad_screenshot_px, slot);
    case 'play.phone':
      return pair(snapshot.implementation_choices.play_phone_screenshot_px, slot);
    case 'play.tablet7':
      return pair(snapshot.implementation_choices.play_tablet7_screenshot_px, slot);
    case 'play.tablet10':
      return pair(snapshot.implementation_choices.play_tablet10_screenshot_px, slot);
    case 'apple.icon':
      return pair(snapshot.implementation_choices.apple_app_store_icon_px, slot);
    case 'apple.product_page_header':
      return pair(snapshot.implementation_choices.apple_product_page_header_px, slot);
    case 'apple.search_results':
      return pair(snapshot.implementation_choices.apple_search_results_px, slot);
    case 'play.feature_graphic':
      return pair(snapshot.google_play.feature_graphic.px, slot);
    case 'play.icon':
      return pair(snapshot.google_play.icon.px, slot);
    default: {
      const unreachable: never = slot;
      throw new Error(`rescue asset slot ${String(unreachable)}`);
    }
  }
}

function applyPrivacyAction(practices: DataPractice[], action: TranslationAction): DataPractice[] {
  const field = action.field?.trim();
  if (!field) {
    return practices;
  }
  return practices.map((practice) => {
    if (practice.dataTypeId !== field) {
      return practice;
    }
    return { ...practice, optional: !practice.optional };
  });
}

function safeLocale(locale: string): string {
  const cleaned = locale.replace(/[^A-Za-z0-9_-]+/g, '-');
  return cleaned || 'locale';
}
