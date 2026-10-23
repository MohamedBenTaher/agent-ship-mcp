import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  detectProject,
  runBuildMetadata,
  runMapDifferences,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { stageFixture, writeCapture } from './helpers.js';

export async function sealHarborPacket(
  dirs: string[],
  fixture = 'react-native-basic',
  privacyAnswers: { encryptionInTransit?: boolean; deletionMechanism?: boolean } = {},
): Promise<{
  root: string;
  packetId: string;
  dir: string;
  manifest: NonNullable<Awaited<ReturnType<typeof runSeal>>['manifest']>;
}> {
  const root = await stageFixture(fixture);
  dirs.push(root);
  const captures = await mkdtemp(path.join(tmpdir(), 'agentship-seal-flow-'));
  dirs.push(captures);
  await writeCapture(path.join(captures, 'one.png'), 900, 1600);
  await writeCapture(path.join(captures, 'two.png'), 900, 1600);
  await detectProject(root);
  await runRenderScreenshots({
    projectRoot: root,
    stores: ['apple', 'google'],
    captures: [
      { id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' },
      { id: 'detail', path: path.join(captures, 'two.png'), locale: 'en-US' },
    ],
    captions: [
      {
        captureId: 'list',
        locale: 'en-US',
        headline: 'The shared list',
        subhead: 'What the household needs',
      },
      {
        captureId: 'detail',
        locale: 'en-US',
        headline: 'One item',
        subhead: 'Checked off together',
      },
    ],
  });
  await runRenderFeature({
    projectRoot: root,
    locale: 'en-US',
    headline: 'Harbor',
    subhead: 'A shared shopping list',
  });
  await runBuildMetadata({ projectRoot: root, locales: ['en-US'], stores: ['apple', 'google'] });
  await runMapDifferences({ practices: [], projectRoot: root, ...privacyAnswers });
  const gate = await runPreflight({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
  });
  const sealed = await runSeal({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: false,
    reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
    acknowledgeWarningIds: gate.findings
      .filter((item) => item.severity === 'warning')
      .map((item) => item.id),
  });
  if (!sealed.packetId || !sealed.dir || !sealed.manifest) {
    throw new Error(`seal failed: ${JSON.stringify(sealed.findings)}`);
  }
  return { root, packetId: sealed.packetId, dir: sealed.dir, manifest: sealed.manifest };
}
