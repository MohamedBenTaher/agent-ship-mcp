import assert from 'node:assert/strict';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { defaultProjectRoot, resolveProjectRoot } from '../src/project/root.js';

describe('project root default', () => {
  const previous = process.env.AGENTSHIP_PROJECT_ROOT;

  beforeEach(() => {
    delete process.env.AGENTSHIP_PROJECT_ROOT;
  });

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.AGENTSHIP_PROJECT_ROOT;
    } else {
      process.env.AGENTSHIP_PROJECT_ROOT = previous;
    }
  });

  it('falls back to the process working directory', () => {
    assert.equal(defaultProjectRoot(), process.cwd());
  });

  it('prefers AGENTSHIP_PROJECT_ROOT', () => {
    process.env.AGENTSHIP_PROJECT_ROOT = '/tmp/example-app';
    assert.equal(defaultProjectRoot(), '/tmp/example-app');
  });

  it('resolves an explicit value ahead of the environment', () => {
    process.env.AGENTSHIP_PROJECT_ROOT = '/tmp/env-app';
    assert.equal(resolveProjectRoot('/tmp/explicit-app'), '/tmp/explicit-app');
    assert.equal(resolveProjectRoot('relative-app'), path.resolve('relative-app'));
  });

  it('falls back to the default when the explicit value is empty', () => {
    process.env.AGENTSHIP_PROJECT_ROOT = '/tmp/example-app';
    assert.equal(resolveProjectRoot('  '), '/tmp/example-app');
  });
});
