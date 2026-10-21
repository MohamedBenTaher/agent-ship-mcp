import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { detectProject, runPreflight } from '../src/pipeline.js';
import { referencedIosUsageKeys } from '../src/project/ios-usage.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('iOS purpose-string scan', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('does not treat a package name as a purpose-string need', async () => {
    const root = await tempDir(dirs);
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        dependencies: {
          'expo-camera': '16.0.0',
          'expo-location': '17.0.0',
          'react-native': '0.76.0',
        },
      }),
    );
    assert.deepEqual(referencedIosUsageKeys(root), []);
  });

  it('reads camera, photo, and location needs from app source', async () => {
    const root = await tempDir(dirs);
    mkdirSync(path.join(root, 'src'), { recursive: true });
    mkdirSync(path.join(root, 'lib'), { recursive: true });
    writeFileSync(
      path.join(root, 'src', 'scan.ts'),
      [
        "import { CameraView } from 'expo-camera';",
        "import * as ImagePicker from 'expo-image-picker';",
        'export async function scan() {',
        '  await ImagePicker.launchImageLibraryAsync();',
        '  return CameraView;',
        '}',
      ].join('\n'),
    );
    writeFileSync(
      path.join(root, 'lib', 'where.dart'),
      "import 'package:geolocator/geolocator.dart';\nfinal position = Geolocator.getCurrentPosition();\n",
    );
    const keys = referencedIosUsageKeys(root);
    assert.ok(keys.includes('NSCameraUsageDescription'));
    assert.ok(keys.includes('NSPhotoLibraryUsageDescription'));
    assert.ok(keys.includes('NSLocationWhenInUseUsageDescription'));
    assert.equal(keys.includes('NSMicrophoneUsageDescription'), false);
  });

  it('does not follow a symlink to code that uses a protected API', async () => {
    const root = await tempDir(dirs);
    const outside = await tempDir(dirs);
    writeFileSync(path.join(outside, 'secret.ts'), "import { CameraView } from 'expo-camera';\n");
    symlinkSync(path.join(outside, 'secret.ts'), path.join(root, 'linked.ts'));
    assert.deepEqual(referencedIosUsageKeys(root), []);
  });

  it('blocks preflight when app code references a purpose string the plist does not have', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    mkdirSync(path.join(root, 'src'), { recursive: true });
    writeFileSync(
      path.join(root, 'src', 'people.ts'),
      "import * as Contacts from 'expo-contacts';\nexport const load = () => Contacts.getContactsAsync();\n",
    );
    await detectProject(root);
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
    });
    const missing = result.findings.find(
      (item) =>
        item.id === 'apple.permission_reason.missing' &&
        item.field === 'NSContactsUsageDescription',
    );
    assert.equal(missing?.severity, 'blocker');
    assert.match(missing?.message ?? '', /App code references NSContactsUsageDescription/);
  });
});

async function tempDir(dirs: string[]): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'agentship-usage-'));
  dirs.push(root);
  return root;
}
