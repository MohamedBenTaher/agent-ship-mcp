import { appleCredsFromEnv, playCredsFromEnv } from '../src/stores/clients.js';
import { fetchHttpClient } from '../src/stores/http.js';
import { exchangePlayToken, signAppleJwt, signPlayAssertion } from '../src/stores/jwt.js';

// Manual credential check. Not part of CI and not called by npm test.
// Apple: GET /v1/apps?limit=1 (read).
// Play: open an edit, then delete it. Nothing is committed and no listing is changed.
//
//   npm run smoke:live
//
// Requires AGENTSHIP_APPLE_* and/or AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH.

const http = fetchHttpClient();

async function smokeApple(): Promise<void> {
  const creds = appleCredsFromEnv();
  if (!creds) {
    console.log(
      'apple: skipped (AGENTSHIP_APPLE_KEY_ID, AGENTSHIP_APPLE_ISSUER_ID, AGENTSHIP_APPLE_KEY_PATH)',
    );
    return;
  }
  const token = signAppleJwt(creds);
  const response = await http({
    method: 'GET',
    url: 'https://api.appstoreconnect.apple.com/v1/apps?limit=1',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`apple: GET /v1/apps failed with HTTP ${response.status}`);
  }
  const parsed = JSON.parse(response.body) as { data?: unknown[] };
  const count = Array.isArray(parsed.data) ? parsed.data.length : 0;
  console.log(`apple: GET /v1/apps HTTP ${response.status}, apps in page ${count}`);
}

async function smokePlay(): Promise<void> {
  const creds = playCredsFromEnv();
  if (!creds) {
    console.log('google: skipped (AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH)');
    return;
  }
  const packageName = process.env.AGENTSHIP_PLAY_PACKAGE_NAME;
  if (!packageName) {
    throw new Error('google: set AGENTSHIP_PLAY_PACKAGE_NAME to the application id');
  }
  const secrets: string[] = [];
  const access = await exchangePlayToken(
    signPlayAssertion(creds.serviceAccountPath),
    http,
    secrets,
  );
  const root = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}`;
  const opened = await http({
    method: 'POST',
    url: `${root}/edits`,
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (opened.status < 200 || opened.status >= 300) {
    throw new Error(`google: edits.insert failed with HTTP ${opened.status}`);
  }
  const editId = (JSON.parse(opened.body) as { id?: string }).id;
  if (!editId) {
    throw new Error('google: edits.insert did not return an id');
  }
  const deleted = await http({
    method: 'DELETE',
    url: `${root}/edits/${encodeURIComponent(editId)}`,
    headers: { Authorization: `Bearer ${access}` },
  });
  if (deleted.status < 200 || deleted.status >= 300) {
    throw new Error(`google: edits.delete failed with HTTP ${deleted.status}`);
  }
  console.log(`google: opened edit ${editId} and deleted it, HTTP ${deleted.status}`);
}

const apple = appleCredsFromEnv();
const play = playCredsFromEnv();
if (!apple && !play) {
  console.error('Set Apple and/or Play credential paths before running this script.');
  process.exit(1);
}

try {
  await smokeApple();
  await smokePlay();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'live smoke failed');
  process.exit(1);
}
