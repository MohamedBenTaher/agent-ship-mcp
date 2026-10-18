import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canTransition,
  isTerminal,
  launchKitAllowed,
  mapAppleState,
  mapGoogleState,
  transition,
} from '../src/monitor/machine.js';

describe('state machine', () => {
  it('maps verified Apple states and leaves unknown strings unknown', () => {
    assert.equal(mapAppleState('WAITING_FOR_REVIEW'), 'submitted');
    assert.equal(mapAppleState('IN_REVIEW'), 'in_review');
    assert.equal(mapAppleState('REJECTED'), 'rejected');
    assert.equal(mapAppleState('METADATA_REJECTED'), 'metadata_rejected');
    assert.equal(mapAppleState('INVALID_BINARY'), 'rejected');
    assert.equal(mapAppleState('PENDING_DEVELOPER_RELEASE'), 'approved');
    assert.equal(mapAppleState('READY_FOR_SALE'), 'released');
    assert.equal(mapAppleState('DEVELOPER_REJECTED'), 'needs_human');
    assert.equal(mapAppleState('NOT_A_REAL_STATE'), 'unknown');
    assert.equal(mapGoogleState('completed'), 'unknown');
  });

  it('walks the local edges and refuses a jump to released', () => {
    assert.equal(transition('sealed', 'submitting'), 'submitting');
    assert.equal(transition('submitting', 'submitted'), 'submitted');
    assert.equal(transition('submitted', 'in_review'), 'in_review');
    assert.equal(transition('in_review', 'approved'), 'approved');
    assert.equal(transition('approved', 'released'), 'released');
    assert.equal(transition('sealed', 'released'), 'sealed');
    assert.equal(canTransition('rejected', 'rescue_draft'), true);
    assert.equal(isTerminal('released'), true);
    assert.equal(isTerminal('in_review'), false);
    assert.equal(launchKitAllowed('in_review'), false);
    assert.equal(launchKitAllowed('approved'), true);
  });
});
