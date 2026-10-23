import { loadPacket } from '../db.js';
import type { Finding, Store } from '../domain.js';
import { mapStoreState } from '../monitor/machine.js';
import { loadSnapshot } from '../snapshot.js';
import { storeReader } from '../stores/reader.js';

export type VerifySource = 'packet' | 'snapshot' | 'live';

export type VerificationFinding = Finding & { source: VerifySource };

export type VerificationState = {
  store: Store;
  internal: string;
  raw: string;
  source: string;
  payloadHash: string;
};

export type VerificationClickStep = {
  store: Store;
  title: string;
  detail: string;
  path: string[];
};

export type VerificationReport = {
  packetId: string;
  snapshotVersion: string;
  checkedAt: string;
  stores: Store[];
  reader: 'live' | 'recorded';
  findings: VerificationFinding[];
  clickSteps: VerificationClickStep[];
  payloadHashes: Record<string, string>;
  states: VerificationState[];
};

export async function runVerify(input: {
  packetId: string;
  stores?: Store[];
}): Promise<VerificationReport> {
  const loaded = loadPacket(input.packetId);
  if (!loaded) {
    throw new Error(`No packet ${input.packetId}`);
  }
  const manifest = loaded.manifest;
  const snapshot = loadSnapshot();
  const stores = input.stores ?? manifest.stores;
  const reader = storeReader();
  const findings: VerificationFinding[] = [];
  const payloadHashes: Record<string, string> = {};
  const states: VerificationState[] = [];

  for (const item of manifest.preflight) {
    findings.push({ ...item, source: 'packet' });
  }
  if (snapshot.snapshot_version !== manifest.snapshotVersion) {
    findings.push({
      id: 'verify.snapshot.drift',
      severity: 'warning',
      store: 'project',
      stage: 'submit',
      message: `The packet was sealed against snapshot ${manifest.snapshotVersion}; the current snapshot is ${snapshot.snapshot_version}.`,
      fix: 'Re-run preflight against the current snapshot before submitting this packet.',
      source: 'snapshot',
    });
  }

  const identity = manifest.project.identity as
    | { version?: string; ios?: { bundleId?: string }; android?: { applicationId?: string } }
    | undefined;
  const packedVersion = identity?.version;

  for (const store of stores) {
    const read = await reader.read({
      store,
      bundleId: identity?.ios?.bundleId,
      applicationId: identity?.android?.applicationId,
    });
    if (!read.ok) {
      findings.push({
        id: 'verify.store.unreadable',
        severity: 'warning',
        store,
        stage: 'submit',
        message: `No store state was read: ${read.detail}`,
        fix:
          store === 'apple'
            ? 'Set the App Store Connect credentials and AGENTSHIP_ALLOW_LIVE_READ=1, or record a payload for offline verification.'
            : 'Pre-submission verification does not open a Play edit. Record the state or check the Play Console. Nothing is inferred.',
        source: 'live',
      });
      continue;
    }

    payloadHashes[store] = read.payloadHash;
    const internal = mapStoreState(store, read.raw);
    states.push({
      store,
      internal,
      raw: read.raw,
      source: read.source,
      payloadHash: read.payloadHash,
    });

    const remoteVersion =
      typeof read.payload.version === 'string' ? read.payload.version : undefined;
    if (remoteVersion && packedVersion && remoteVersion !== packedVersion) {
      findings.push({
        id: 'verify.version.drift',
        severity: 'blocker',
        store,
        stage: 'submit',
        field: 'version',
        message: `The packet intends version ${packedVersion}, but the store reports ${remoteVersion}.`,
        fix: 'Seal a packet for the store version, or update the store version before submitting this one.',
        source: 'live',
      });
    }

    const remoteBundle =
      typeof read.payload.bundleId === 'string' ? read.payload.bundleId : undefined;
    if (remoteBundle && identity?.ios?.bundleId && remoteBundle !== identity.ios.bundleId) {
      findings.push({
        id: 'verify.identity.drift',
        severity: 'blocker',
        store,
        stage: 'submit',
        field: 'bundleId',
        message: `The packet targets ${identity.ios.bundleId}, but the store state was read for ${remoteBundle}.`,
        fix: 'Point the packet at the store record being verified.',
        source: 'live',
      });
    }

    if (internal === 'unknown') {
      findings.push({
        id: 'verify.state.unknown',
        severity: 'warning',
        store,
        stage: 'submit',
        message: `The store returned "${read.raw}", which maps to no verified internal status. It is not treated as success.`,
        fix: 'Check the store console. Do not report approval, rejection, or release from this value.',
        source: 'live',
      });
    }
  }

  return {
    packetId: manifest.id,
    snapshotVersion: manifest.snapshotVersion,
    checkedAt: new Date().toISOString(),
    stores,
    reader: reader.mode,
    findings,
    clickSteps: clickStepsFor(stores),
    payloadHashes,
    states,
  };
}

function clickStepsFor(stores: Store[]): VerificationClickStep[] {
  const steps: VerificationClickStep[] = [];
  if (stores.includes('apple')) {
    steps.push(
      {
        store: 'apple',
        title: 'Confirm the App Store Connect app record',
        detail: 'Apple documents creating the record in the website; POST /v1/apps is unverified.',
        path: ['App Store Connect', 'Apps', '+', 'New App'],
      },
      {
        store: 'apple',
        title: 'Enter App Privacy answers',
        detail:
          'No public privacy-details write endpoint is verified. Copy the answers from the packet and attest only after entering them.',
        path: ['App Store Connect', 'Apps', '{app}', 'App Privacy'],
      },
      {
        store: 'apple',
        title: 'Complete agreements and export compliance',
        detail: 'These console questions are not written by the API; answer them per release.',
        path: ['App Store Connect', 'Business', 'Agreements'],
      },
    );
  }
  if (stores.includes('google')) {
    steps.push(
      {
        store: 'google',
        title: 'Confirm the first app bundle exists',
        detail: 'The edits API requires an app with at least one uploaded binary.',
        path: ['Play Console', '{app}', 'Release', 'Production', 'Create new release'],
      },
      {
        store: 'google',
        title: 'Complete app content declarations',
        detail:
          'Content rating and several app-content questions have no verified API write; answer them in the console.',
        path: ['Play Console', '{app}', 'Policy', 'App content'],
      },
      {
        store: 'google',
        title: 'Confirm Data safety matches the packet CSV',
        detail: 'The packet carries play-data-safety.csv; check the console form against it.',
        path: ['Play Console', '{app}', 'Policy', 'App content', 'Data safety'],
      },
    );
  }
  return steps;
}
