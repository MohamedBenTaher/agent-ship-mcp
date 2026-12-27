import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { isMainModule } from '../src/dogfood/cli.js';

describe('dogfood cli', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('recognises the entry through an npm bin symlink', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agentship-cli-'));
    dirs.push(dir);
    const real = path.join(dir, 'cli.js');
    const link = path.join(dir, 'agentship-dogfood');
    writeFileSync(real, '// entry\n');
    symlinkSync(real, link);
    assert.equal(isMainModule(link, pathToFileURL(real).href), true);
    assert.equal(isMainModule(real, pathToFileURL(real).href), true);
    assert.equal(isMainModule(undefined, pathToFileURL(real).href), false);
  });
});
