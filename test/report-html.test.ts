import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { runDogfood } from '../src/dogfood/run.js';
import { detectProject, runGenerateReport } from '../src/pipeline.js';
import { renderReportHtml } from '../src/report/html.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('HTML report', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('renders the dogfood report as HTML with pipeline status', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const report = await runDogfood({ appPath: root });
    const html = await renderReportHtml(report, {
      metadataDrafts: [
        { store: 'apple', locale: 'en-US', fields: { name: 'Harbor' }, groundedIn: [] },
      ],
    });
    assert.match(html, /<!doctype html>/);
    assert.match(html, /Harbor/);
    assert.match(html, /Pipeline/);
    assert.match(html, /Summary/);
    assert.match(html, /Next steps/);
    assert.match(html, /Metadata drafts/);
  });

  it('writes agentship-report.html from stored work state', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const result = await runGenerateReport({
      projectRoot: root,
      outputPath: 'agentship-report.html',
    });
    const file = path.join(root, 'agentship-report.html');
    assert.ok(existsSync(file));
    assert.match(readFileSync(file, 'utf8'), /submission report/);
    assert.equal(typeof result.summary.blockers, 'number');
    assert.equal(typeof result.summary.warnings, 'number');
  });
});
