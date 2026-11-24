import { createPrivateKey } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Store } from '../domain.js';
import { agentshipHome } from '../home.js';

/**
 * Store API credentials are optional. Without them the packet is still complete and the
 * console steps are manual. Only key file paths and public identifiers are stored here,
 * never key contents, and nothing from this file is written into a packet.
 */
export type AppleCredentials = { keyId: string; issuerId: string; keyPath: string };
export type GoogleCredentials = { serviceAccountPath: string };

type CredentialFile = { apple?: AppleCredentials; google?: GoogleCredentials };

export type CredentialState = 'configured' | 'missing' | 'invalid';

export type CredentialStatus = {
  store: Store;
  state: CredentialState;
  source?: 'env' | 'file';
  /** Public identifier only: the Apple key id or the service account email. */
  identity?: string;
  problems: string[];
};

export type CredentialGuide = {
  store: Store;
  title: string;
  unlocks: string[];
  steps: string[];
  provide: { tool: Record<string, unknown>; env: Record<string, string> };
  notes: string[];
};

const APPLE_ENV = {
  keyId: 'AGENTSHIP_APPLE_KEY_ID',
  issuerId: 'AGENTSHIP_APPLE_ISSUER_ID',
  keyPath: 'AGENTSHIP_APPLE_KEY_PATH',
} as const;
const GOOGLE_ENV = 'AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH';

export function credentialsFile(): string {
  return path.join(agentshipHome(), 'credentials.json');
}

function readFileCredentials(): CredentialFile {
  const file = credentialsFile();
  if (!existsSync(file)) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as CredentialFile) : {};
  } catch {
    return {};
  }
}

function writeFileCredentials(next: CredentialFile): void {
  const file = credentialsFile();
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // POSIX modes are ignored on some platforms. The file is still inside the 0700 home.
  }
}

function envApple(): AppleCredentials | undefined {
  const keyId = process.env[APPLE_ENV.keyId];
  const issuerId = process.env[APPLE_ENV.issuerId];
  const keyPath = process.env[APPLE_ENV.keyPath];
  return keyId && issuerId && keyPath ? { keyId, issuerId, keyPath } : undefined;
}

function envGoogle(): GoogleCredentials | undefined {
  const serviceAccountPath = process.env[GOOGLE_ENV];
  return serviceAccountPath ? { serviceAccountPath } : undefined;
}

/** Environment variables win over the stored file so CI can inject its own keys. */
export function resolveAppleCredentials(): { creds?: AppleCredentials; source?: 'env' | 'file' } {
  const env = envApple();
  if (env) {
    return { creds: env, source: 'env' };
  }
  const stored = readFileCredentials().apple;
  return stored ? { creds: stored, source: 'file' } : {};
}

export function resolveGoogleCredentials(): {
  creds?: GoogleCredentials;
  source?: 'env' | 'file';
} {
  const env = envGoogle();
  if (env) {
    return { creds: env, source: 'env' };
  }
  const stored = readFileCredentials().google;
  return stored ? { creds: stored, source: 'file' } : {};
}

export function validateApple(creds: AppleCredentials): string[] {
  const problems: string[] = [];
  if (!/^[A-Z0-9]{10}$/.test(creds.keyId)) {
    problems.push('Key ID should be the 10-character id shown in the Keys table.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(creds.issuerId)) {
    problems.push('Issuer ID should be the UUID shown above the Keys table.');
  }
  if (!existsSync(creds.keyPath)) {
    problems.push(`The .p8 key file was not found at ${creds.keyPath}.`);
    return problems;
  }
  try {
    const key = createPrivateKey(readFileSync(creds.keyPath, 'utf8'));
    if (key.asymmetricKeyType !== 'ec') {
      problems.push('The key file is not an EC private key. Download the .p8 again.');
    }
  } catch {
    problems.push('The key file is not a readable .p8 private key.');
  }
  return problems;
}

export function validateGoogle(creds: GoogleCredentials): {
  problems: string[];
  identity?: string;
} {
  if (!existsSync(creds.serviceAccountPath)) {
    return { problems: [`The service account JSON was not found at ${creds.serviceAccountPath}.`] };
  }
  let record: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(readFileSync(creds.serviceAccountPath, 'utf8'));
    record = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return { problems: ['The service account file is not valid JSON.'] };
  }
  const problems: string[] = [];
  if (record.type !== 'service_account') {
    problems.push('The JSON is not a service account key (type should be "service_account").');
  }
  const email = typeof record.client_email === 'string' ? record.client_email : undefined;
  if (!email) {
    problems.push('The JSON has no client_email.');
  }
  const privateKey = typeof record.private_key === 'string' ? record.private_key : undefined;
  if (!privateKey) {
    problems.push('The JSON has no private_key.');
  } else {
    try {
      createPrivateKey(privateKey);
    } catch {
      problems.push('The private_key in the JSON could not be read.');
    }
  }
  return { problems, ...(email ? { identity: email } : {}) };
}

export function credentialStatus(store: Store): CredentialStatus {
  if (store === 'apple') {
    const { creds, source } = resolveAppleCredentials();
    if (!creds) {
      return { store, state: 'missing', problems: [] };
    }
    const problems = validateApple(creds);
    return {
      store,
      state: problems.length === 0 ? 'configured' : 'invalid',
      source,
      identity: creds.keyId,
      problems,
    };
  }
  const { creds, source } = resolveGoogleCredentials();
  if (!creds) {
    return { store, state: 'missing', problems: [] };
  }
  const checked = validateGoogle(creds);
  return {
    store,
    state: checked.problems.length === 0 ? 'configured' : 'invalid',
    source,
    ...(checked.identity ? { identity: checked.identity } : {}),
    problems: checked.problems,
  };
}

/** Validate, then store. Invalid input is reported and never written. */
export function configureCredentials(input: {
  apple?: AppleCredentials;
  google?: GoogleCredentials;
}): { saved: Store[]; statuses: CredentialStatus[]; file: string } {
  const current = readFileCredentials();
  const next: CredentialFile = { ...current };
  const saved: Store[] = [];
  const statuses: CredentialStatus[] = [];
  if (input.apple) {
    const apple = { ...input.apple, keyPath: path.resolve(expandHome(input.apple.keyPath)) };
    const problems = validateApple(apple);
    if (problems.length === 0) {
      next.apple = apple;
      saved.push('apple');
    }
    statuses.push({
      store: 'apple',
      state: problems.length === 0 ? 'configured' : 'invalid',
      source: 'file',
      identity: apple.keyId,
      problems,
    });
  }
  if (input.google) {
    const google = {
      serviceAccountPath: path.resolve(expandHome(input.google.serviceAccountPath)),
    };
    const checked = validateGoogle(google);
    if (checked.problems.length === 0) {
      next.google = google;
      saved.push('google');
    }
    statuses.push({
      store: 'google',
      state: checked.problems.length === 0 ? 'configured' : 'invalid',
      source: 'file',
      ...(checked.identity ? { identity: checked.identity } : {}),
      problems: checked.problems,
    });
  }
  if (saved.length > 0) {
    writeFileCredentials(next);
  }
  return { saved, statuses, file: credentialsFile() };
}

export function removeCredentials(stores: Store[]): void {
  const next = readFileCredentials();
  for (const store of stores) {
    delete next[store];
  }
  writeFileCredentials(next);
}

export function credentialGuides(): CredentialGuide[] {
  return [
    {
      store: 'apple',
      title: 'App Store Connect API key',
      unlocks: [
        'Update the version, listing text and screenshots in App Store Connect',
        'Submit the version for review and track review status',
      ],
      steps: [
        'Sign in to App Store Connect (appstoreconnect.apple.com) as the Account Holder or an Admin.',
        'Open Users and Access, then the Integrations tab, then App Store Connect API. The first time, the Account Holder clicks Request Access and accepts the terms.',
        'Under Team Keys, click Generate API Key (+). Name it "AgentShip" and choose the App Manager role, which can edit metadata, upload screenshots and submit for review.',
        'Click Download next to the new key. The AuthKey_XXXXXXXXXX.p8 file downloads only once, so keep it somewhere private such as ~/.appstoreconnect/private_keys/.',
        'Copy the Key ID from the key row and the Issuer ID shown above the keys table.',
        'Give the three values to AgentShip with the configure_store_credentials tool, or set the environment variables below.',
      ],
      provide: {
        tool: {
          apple: {
            keyId: 'ABC123DEFG',
            issuerId: '00000000-0000-0000-0000-000000000000',
            keyPath: '~/.appstoreconnect/private_keys/AuthKey_ABC123DEFG.p8',
          },
        },
        env: {
          [APPLE_ENV.keyId]: 'ABC123DEFG',
          [APPLE_ENV.issuerId]: '00000000-0000-0000-0000-000000000000',
          [APPLE_ENV.keyPath]: '/absolute/path/AuthKey_ABC123DEFG.p8',
        },
      },
      notes: [
        'The app record must already exist in App Store Connect. The API cannot create it.',
        'The build itself still comes from Xcode, EAS or Transporter.',
        'AgentShip stores the key path, not the key, and never writes either into a packet.',
      ],
    },
    {
      store: 'google',
      title: 'Google Play Developer API service account',
      unlocks: [
        'Upload the listing text, screenshots, feature graphic and icon',
        'Post the Data safety answers and commit the release edit',
      ],
      steps: [
        'Open Google Cloud Console (console.cloud.google.com) and create or pick a project for publishing.',
        'In APIs & Services, then Library, search for "Google Play Android Developer API" and click Enable.',
        'In IAM & Admin, then Service Accounts, click Create service account (for example "agentship-publisher"). It needs no Cloud roles.',
        'Open the new service account, go to Keys, click Add key, then Create new key, choose JSON and download the file. Keep it private.',
        'In Play Console (play.google.com/console), open Users and permissions and click Invite new users. Paste the service account email.',
        'Under App permissions, add this app and grant "Manage store presence" and "Release to production, exclude devices, and use Play App Signing" (or "Release apps to testing tracks" for testing only). Send the invite. It can take a few minutes to apply.',
        'Give the JSON file path to AgentShip with the configure_store_credentials tool, or set the environment variable below.',
      ],
      provide: {
        tool: { google: { serviceAccountPath: '~/keys/agentship-publisher.json' } },
        env: { [GOOGLE_ENV]: '/absolute/path/agentship-publisher.json' },
      },
      notes: [
        'The app must already exist in Play Console, and Google requires the first app bundle to be uploaded there by hand.',
        'AgentShip stores the JSON path, not its contents, and never writes either into a packet.',
      ],
    },
  ];
}

/**
 * What the agent should ask the user. Present whenever a targeted store has no working key.
 * The question is optional for the user, but the agent must ask it.
 */
export function storeAccessRequest(stores: Store[]): {
  statuses: CredentialStatus[];
  ask?: string;
  guides: CredentialGuide[];
} {
  const statuses = stores.map((store) => credentialStatus(store));
  const needed = statuses.filter((status) => status.state !== 'configured');
  const guides = credentialGuides().filter((guide) =>
    needed.some((status) => status.store === guide.store),
  );
  if (needed.length === 0) {
    return { statuses, guides };
  }
  const names = needed.map((status) =>
    status.store === 'apple' ? 'App Store Connect' : 'Google Play',
  );
  return {
    statuses,
    guides,
    ask: `Optional: to automate submission, ask the user for their ${names.join(' and ')} API ${needed.length === 1 ? 'key' : 'keys'}. Show the steps in guides for each store. If they provide them, call configure_store_credentials. If they decline, continue: the packet stays complete and the console steps stay manual.`,
  };
}

/** Expand a leading ~ the way a shell would, so pasted paths work. */
export function expandHome(file: string): string {
  if (file === '~' || file.startsWith('~/')) {
    const home = process.env.HOME ?? '';
    return path.join(home, file.slice(1));
  }
  return file;
}
