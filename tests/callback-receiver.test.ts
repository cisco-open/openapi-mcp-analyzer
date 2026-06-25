// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Unit tests for CallbackReceiver
 * 
 * Run: npx tsx --test tests/callback-receiver.test.ts
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CallbackReceiver } from '../src/callback-receiver.js';

// Minimal mock for LintJobResult
function makeMockResult(jobId: string): any {
  return {
    jobId,
    status: 'completed',
    documentId: 'doc-123',
    rulesetName: 'test-ruleset',
    rulesetVersion: 'latest',
    summary: { totalIssues: 0, errors: 0, warnings: 0, info: 0, hints: 0 },
    results: [],
    totalExecutionTime: 100,
    timestamp: new Date().toISOString(),
  };
}

describe('CallbackReceiver', () => {
  let receiver: CallbackReceiver;

  beforeEach(() => {
    receiver = new CallbackReceiver();
  });

  afterEach(() => {
    receiver.cancelAll();
  });

  it('resolves awaitCallback when handleCallback arrives', async () => {
    const jobId = 'job-001';
    const result = makeMockResult(jobId);

    // Register listener, then deliver callback shortly after
    const promise = receiver.awaitCallback(jobId, 5000);
    
    // Simulate Spectify calling back after a short delay
    setTimeout(() => receiver.handleCallback(jobId, result), 10);

    const received = await promise;
    assert.equal(received.jobId, jobId);
    assert.equal(received.status, 'completed');
  });

  it('rejects on timeout if no callback arrives', async () => {
    const jobId = 'job-timeout';

    await assert.rejects(
      receiver.awaitCallback(jobId, 50),
      (err: Error) => {
        assert.match(err.message, /Callback timeout.*job-timeout/);
        return true;
      }
    );

    // Pending count should be 0 after timeout
    assert.equal(receiver.pendingCount, 0);
  });

  it('handles early callback (buffering for race condition)', async () => {
    const jobId = 'job-early';
    const result = makeMockResult(jobId);

    // Callback arrives BEFORE awaitCallback
    const handled = receiver.handleCallback(jobId, result);
    assert.equal(handled, true);

    // Now register the listener — should resolve immediately from buffer
    const received = await receiver.awaitCallback(jobId, 5000);
    assert.equal(received.jobId, jobId);
    assert.equal(received.status, 'completed');
  });

  it('supports multiple concurrent jobs', async () => {
    const jobs = ['job-a', 'job-b', 'job-c'];
    const promises = jobs.map(id => receiver.awaitCallback(id, 5000));

    assert.equal(receiver.pendingCount, 3);

    // Deliver in reverse order
    for (const id of jobs.reverse()) {
      receiver.handleCallback(id, makeMockResult(id));
    }

    const results = await Promise.all(promises);
    assert.equal(results[0].jobId, 'job-a');
    assert.equal(results[1].jobId, 'job-b');
    assert.equal(results[2].jobId, 'job-c');
    assert.equal(receiver.pendingCount, 0);
  });

  it('hasPending returns correct state', () => {
    const jobId = 'job-pending';
    
    assert.equal(receiver.hasPending(jobId), false);
    
    // Start awaiting (don't await the promise)
    const promise = receiver.awaitCallback(jobId, 5000);
    assert.equal(receiver.hasPending(jobId), true);

    // Resolve it
    receiver.handleCallback(jobId, makeMockResult(jobId));
    assert.equal(receiver.hasPending(jobId), false);

    // Consume the promise
    return promise;
  });

  it('cancelAll rejects all pending jobs', async () => {
    const promises = [
      receiver.awaitCallback('job-1', 60000),
      receiver.awaitCallback('job-2', 60000),
    ];

    assert.equal(receiver.pendingCount, 2);

    receiver.cancelAll();

    assert.equal(receiver.pendingCount, 0);

    for (const p of promises) {
      await assert.rejects(p, (err: Error) => {
        assert.match(err.message, /shutdown/);
        return true;
      });
    }
  });

  it('handleCallback returns true for buffered early callbacks', () => {
    // First callback should be buffered
    const result1 = receiver.handleCallback('unknown-job', makeMockResult('unknown-job'));
    assert.equal(result1, true); // buffered, not rejected
  });
});
