import { createHash } from 'node:crypto';

export const STORES = ['apple', 'google'] as const;
export type Store = (typeof STORES)[number];

export const SEVERITIES = ['blocker', 'warning'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_STORES = ['apple', 'google', 'both', 'project'] as const;
export type FindingStore = (typeof FINDING_STORES)[number];

export const STAGES = ['detect', 'design', 'preflight', 'assets', 'metadata', 'submit'] as const;
export type Stage = (typeof STAGES)[number];

export type Finding = {
  id: string;
  severity: Severity;
  store: FindingStore;
  stage: Stage;
  field?: string;
  message: string;
  fix: string;
};

export function finding(input: Finding): Finding {
  return input;
}

export const INTERNAL_STATUSES = [
  'sealed',
  'needs_human',
  'submitting',
  'submitted',
  'in_review',
  'rejected',
  'metadata_rejected',
  'approved',
  'released',
  'failed_retryable',
  'unknown',
  'rescue_draft',
] as const;
export type InternalStatus = (typeof INTERNAL_STATUSES)[number];

export const STATUS_SOURCES = ['live', 'recorded', 'rehearsal', 'local'] as const;
export type StatusSource = (typeof STATUS_SOURCES)[number];

export function isStoreConfirmedSource(source: string): boolean {
  return source === 'live' || source === 'recorded';
}

export function assertNever(value: never, label: string): never {
  throw new Error(`${label}: unexpected value ${JSON.stringify(value)}`);
}

export type DesignTokens = {
  source: 'override' | 'extracted' | 'inferred';
  color: {
    background: string;
    surface: string;
    text: string;
    primary: string;
    secondary: string;
    accent: string;
  };
  font: {
    family: string;
    files: Array<{ weight: number; path: string; sha256: string }>;
    bundledFallback: boolean;
    /** Bundled family, or the project family it replaced when no font file resolved. */
    substitution?: string;
  };
  logo?: { path: string; sha256: string };
  spacing: number;
  radius: number;
  backgroundOverride?: { path: string; sha256: string };
};

export type Permission = {
  platform: 'ios' | 'android';
  key: string;
  reason?: string;
};

export type CaptureProviderConfig = {
  provider: 'directory' | 'command';
  /** Directory to scan for captured images. */
  directory?: string;
  /** Shell command that writes images into $AGENTSHIP_CAPTURE_OUT. */
  command?: string;
  timeoutMs?: number;
  device?: string;
};

export type CustomAssetInput = {
  slot: AssetSlot;
  locale: string;
  path: string;
};

export type StoreHints = {
  privacyPolicyUrl?: string;
  supportUrl?: string;
  marketingUrl?: string;
  copyright?: string;
  playIcon?: string;
  /** Capture provider used by capture_screenshots and dogfood --capture. */
  captures?: CaptureProviderConfig;
  /** Polished assets that replace rendered slots at seal time. */
  customAssets?: CustomAssetInput[];
  /** store -> locale -> field -> value overrides applied before sealing. */
  metadataOverrides?: Record<string, Record<string, Record<string, string>>>;
};

export type Project = {
  framework: 'react-native' | 'flutter';
  root: string;
  identity: {
    displayName: string;
    version: string;
    buildNumber: string;
    ios?: { bundleId: string; supportsIpad: boolean | 'unknown'; ascAppId?: string };
    android?: { applicationId: string };
  };
  platforms: Array<'ios' | 'android'>;
  locales: string[];
  permissions: Permission[];
  design: DesignTokens;
  storeHints: StoreHints;
  sources: string[];
  description?: string;
};

export type AssetSlot =
  | 'apple.iphone'
  | 'apple.ipad'
  /** App Store icon. It ships in the binary's asset catalog; the API does not upload it. */
  | 'apple.icon'
  /** App Store product page header (21:9, PNG) from Apple Creative Assets. */
  | 'apple.product_page_header'
  /** App Store Search results creative (3:2) from Apple Creative Assets. */
  | 'apple.search_results'
  | 'play.phone'
  | 'play.tablet7'
  | 'play.tablet10'
  | 'play.feature_graphic'
  | 'play.icon';

export type Asset = {
  slot: AssetSlot;
  locale: string;
  path: string;
  sha256: string;
  width: number;
  height: number;
  format: 'png' | 'jpeg';
  hasAlpha: boolean;
  captureIds: string[];
  /** Set when the user confirmed this asset reuses another locale's caption. */
  captionSharedFrom?: string;
  /** Creative-asset variant: 'a' is the category preset, 'b' the alternate layout. */
  variant?: 'a' | 'b';
  /** Human label for the variant, e.g. 'split · ledger'. */
  variantLabel?: string;
};

/** A source capture copied into the packet. `path` is relative to the packet directory. */
export type PacketCapture = {
  id: string;
  locale: string;
  path: string;
  sha256: string;
};

export type MetadataDraft = {
  store: Store;
  locale: string;
  fields: Record<string, string>;
  groundedIn: string[];
};

export type InternalPurpose =
  | 'app_functionality'
  | 'analytics'
  | 'personalization'
  | 'third_party_advertising'
  | 'developer_advertising'
  | 'developer_communications'
  | 'fraud_security_compliance'
  | 'account_management'
  | 'other';

export type DataPractice = {
  dataTypeId: string;
  collected: boolean;
  shared: boolean;
  linkedToUser: boolean;
  usedForTracking: boolean;
  optional: boolean;
  ephemeral: boolean;
  /** Processed only on device. Omitted from both collected sets. Kept on the packet. */
  onDeviceOnly?: boolean;
  purposes: InternalPurpose[];
};

export type ReviewContact = {
  name: string;
  email: string;
  phone: string;
  notes?: string;
};

/** Contact and demo username only. The demo password is never stored here. */
export type PacketReview = ReviewContact & {
  demoUsername?: string;
};

/** Questionnaire answers the consoles still own. Stored on the packet and not posted. */
export type PolicyAnswers = {
  ageRating?: Record<string, string>;
  contentRating?: Record<string, string>;
  agreements?: Record<string, string>;
  exportCompliance?: Record<string, string>;
  category?: {
    apple?: string;
    google?: string;
    confirmed?: boolean;
  };
};

export type ConsoleChecklistId =
  | 'policy.age_rating'
  | 'policy.content_rating'
  | 'policy.agreements'
  | 'policy.export_compliance'
  | 'policy.category';

export type ConsoleChecklistItem = {
  id: ConsoleChecklistId;
  store: 'apple' | 'google' | 'both';
  detail: string;
};

export type PacketManifest = {
  id: string;
  schemaVersion: 'agentship.packet.v1';
  parentId?: string;
  revision: number;
  createdAt: string;
  snapshotVersion: string;
  toolVersion: string;
  renderer: { sharp: string; satori: string; resvg: string };
  project: Record<string, unknown>;
  stores: Store[];
  locales: string[];
  tokensHash: string;
  metadata: Record<string, Record<string, Record<string, string>>>;
  assets: Asset[];
  /** Source screenshots, hashed. Absent on packets sealed before captures were stored. */
  captures?: PacketCapture[];
  /** Picked creative variant per slot:locale, e.g. 'apple.product_page_header:en-US' -> 'b'. */
  creativePicks?: Record<string, string>;
  review?: PacketReview;
  policyAnswers?: PolicyAnswers;
  consoleChecklist: ConsoleChecklistItem[];
  privacy: {
    practices: DataPractice[];
    /** Play security answers supplied by the developer; persisted into the CSV. */
    security: { encryptionInTransit?: boolean; deletionMechanism?: boolean };
    appleSheet: Record<string, unknown>;
    playCsv: string;
    confirmed: boolean;
    filing: 'checklist';
    /** Set only after the human says the nutrition label was entered. Not an API read. */
    appleAttestation?: { entered: true; at: string; statement: string };
  };
  preflight: Finding[];
  acknowledgedWarningIds: string[];
  requiresLogin: boolean;
  submittable: boolean;
  stage: 'draft' | 'sealed';
};

export function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function canonicalize(value: unknown): string {
  if (value === undefined) {
    return 'null';
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`;
}

export function hashManifest(manifest: PacketManifest): string {
  const { id: _id, createdAt: _createdAt, ...rest } = manifest;
  return sha256(canonicalize(rest));
}

export function blockers(findings: Finding[]): Finding[] {
  return findings.filter((item) => item.severity === 'blocker');
}

export function unacknowledgedWarnings(findings: Finding[], acknowledged: string[]): Finding[] {
  const ack = new Set(acknowledged);
  return findings.filter((item) => item.severity === 'warning' && !ack.has(item.id));
}
