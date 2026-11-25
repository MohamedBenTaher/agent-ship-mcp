import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const here = path.dirname(fileURLToPath(import.meta.url));

export type SnapshotStatus = 'verified' | 'conflict' | 'unverified' | 'choice';

export type PrivacyMapStatus = 'verified' | 'unverified';

export type PrivacyEndpoint = {
  category: string;
  label: string;
  question_id?: string;
  category_question_id?: string;
};

export type PrivacyMapRow = {
  id: string;
  status: PrivacyMapStatus;
  apple?: PrivacyEndpoint;
  google?: PrivacyEndpoint;
  note?: string;
};

export type PlayCsvSample = {
  columns: string[];
  requirements: {
    multiple_choice: string;
    single_choice: string;
    maybe_required: string;
  };
  usage: {
    collection_and_sharing: string;
    only_collected: string;
    only_shared: string;
    ephemeral: string;
    user_control: string;
    control_optional: string;
    control_required: string;
    collection_purpose: string;
    sharing_purpose: string;
  };
  purposes: Record<string, string>;
};

export type DataTypeMap = {
  sources: string[];
  rows: PrivacyMapRow[];
  apple_types: string[];
  google_types: string[];
  play_sample: PlayCsvSample;
};

export type StoreLocaleList = {
  status: SnapshotStatus;
  source?: string;
  note?: string;
  tags: string[];
};

export type UnverifiedLocaleRow = {
  id: string;
  store: 'apple' | 'google';
  status: 'unverified';
  note?: string;
  tags: string[];
};

export type Snapshot = {
  snapshot_version: string;
  fetched_on: string;
  apple: {
    screenshots: {
      formats: string[];
      alpha_allowed: boolean;
      min_count_per_device_size: number;
      max_count_per_device_size: number;
      required_device_sizes: Array<{
        id: string;
        accepted_px: { portrait: number[][]; landscape: number[][] };
      }>;
      creative_assets: {
        note?: string;
        product_page_header: {
          aspect: string;
          px: [number, number];
          safe_area: { x: number; y: number; width: number; height: number };
          formats: string[];
        };
        search_results: {
          aspect: string;
          min_px: [number, number];
          max_px: [number, number];
          px: [number, number];
          safe_area: { x: number; y: number; width: number; height: number };
          formats: string[];
        };
      };
    };
    metadata: {
      name: { min_chars: number; max_chars: number };
      subtitle: { max_chars: number };
      promotional_text: { max_chars: number };
      description: { max_chars: number };
      keywords: { max_bytes: number; each_term_min_chars: number };
      whats_new: { max_chars: number };
      support_url: { required: boolean };
      privacy_policy_url: { required: boolean };
      copyright: { required: boolean };
      review_notes: { max_bytes: number };
      review_contact: { required: boolean };
    };
    version_states: { items: string[] };
    privacy_purposes: { items: string[] };
  };
  google_play: {
    icon: { px: number[]; max_bytes: number; required: boolean };
    feature_graphic: { px: number[]; required_to_publish: boolean };
    phone_screenshots: {
      min_count_to_publish: number;
      max_count_per_device_type: number;
      min_side_px: number;
      max_side_px: number;
      max_aspect_long_over_short: number;
    };
    metadata: {
      title: { max_chars: number };
      short_description: { max_chars: number; required: boolean };
      full_description: { max_chars: number };
    };
    purposes: { items: string[] };
    data_safety: {
      write_api: { method: string; path: string };
    };
  };
  store_locales?: {
    apple: StoreLocaleList;
    google: StoreLocaleList;
    unverified_rows?: UnverifiedLocaleRow[];
  };
  implementation_choices: {
    apple_iphone_screenshot_px: [number, number];
    apple_ipad_screenshot_px: [number, number];
    play_phone_screenshot_px: [number, number];
    play_tablet7_screenshot_px: [number, number];
    play_tablet10_screenshot_px: [number, number];
    play_phone_screenshot_count_target: number;
    apple_app_store_icon_px: [number, number];
    apple_product_page_header_px: [number, number];
    apple_search_results_px: [number, number];
  };
  conflicts: Record<string, { v1_rule?: string }>;
  unverified: Array<{ id: string; do_not?: string }>;
  data_type_map?: DataTypeMap;
  store_projection?: {
    rows: StoreProjectionRow[];
  };
};

export type StoreProjectionWrite = 'api' | 'checklist' | 'none';
export type StoreProjectionArea = 'asset' | 'metadata' | 'review';

export type StoreProjectionRow = {
  id: string;
  area: StoreProjectionArea;
  field: string;
  apple: string;
  google: string;
  write: StoreProjectionWrite;
};

let cached: Snapshot | undefined;

export function snapshotPath(): string {
  return path.resolve(here, '../docs/requirements/snapshot.yaml');
}

export function loadSnapshot(): Snapshot {
  if (cached) {
    return cached;
  }
  const raw = parse(readFileSync(snapshotPath(), 'utf8')) as Snapshot;
  if (!raw.snapshot_version || !raw.apple || !raw.google_play) {
    throw new Error(`Snapshot at ${snapshotPath()} is missing required sections`);
  }
  cached = raw;
  return raw;
}

export function resetSnapshotCache(): void {
  cached = undefined;
}

export function unverifiedIds(snapshot: Snapshot): Set<string> {
  return new Set(snapshot.unverified.map((item) => item.id));
}

export function pair(value: number[] | undefined, label: string): [number, number] {
  const width = value?.[0];
  const height = value?.[1];
  if (width === undefined || height === undefined) {
    throw new Error(`Snapshot is missing a pixel pair for ${label}`);
  }
  return [width, height];
}
