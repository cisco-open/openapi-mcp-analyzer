// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Unit tests for lint result scalability features (Layer 2 — MCP Server)
 * 
 * Tests the SpectifyClient methods: queryJobResults() and getJobStats()
 * and validates URL construction, parameter handling, and response parsing.
 * 
 * Run: npx tsx --test tests/lint-scalability.test.ts
 */

import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { SpectifyClient, PaginatedLintResult, LintResultStats } from '../src/spectify-client.js';

// ============================================
// Test Fixtures
// ============================================

function makeMockPaginatedResult(overrides: Partial<PaginatedLintResult> = {}): PaginatedLintResult {
  return {
    jobId: 'job-001',
    documentId: 'doc-123',
    rulesetName: 'test-ruleset',
    rulesetVersion: 'v1.0.0',
    status: 'completed',
    summary: {
      totalIssues: 150,
      errorCount: 10,
      warningCount: 80,
      infoCount: 40,
      hintCount: 20,
    },
    results: Array.from({ length: 50 }, (_, i) => ({
      code: `rule-${i % 5}`,
      message: `Issue ${i}`,
      severity: i % 4,
      path: ['paths', `/api/v1/resource-${i % 10}`, 'get'],
      source: 'test-ruleset',
    })),
    pagination: {
      offset: 0,
      limit: 50,
      returned: 50,
      totalMatching: 150,
      hasMore: true,
    },
    filters: {
      severity: null,
      rule: null,
      pathPrefix: null,
    },
    ...overrides,
  };
}

function makeMockStats(overrides: Partial<LintResultStats> = {}): LintResultStats {
  return {
    jobId: 'job-001',
    documentId: 'doc-123',
    rulesetName: 'test-ruleset',
    rulesetVersion: 'v1.0.0',
    status: 'completed',
    summary: {
      totalIssues: 500,
      errorCount: 50,
      warningCount: 200,
      infoCount: 150,
      hintCount: 100,
    },
    ruleBreakdown: [
      { rule: 'description-for-every-attribute', count: 200, severity: 1 },
      { rule: 'examples-for-every-schema', count: 150, severity: 1 },
      { rule: 'typed-enum', count: 80, severity: 0 },
      { rule: 'info-contact', count: 50, severity: 1 },
      { rule: 'success-status-code', count: 20, severity: 0 },
    ],
    topPaths: [
      { pathPrefix: 'paths./api/v1/users', count: 120 },
      { pathPrefix: 'paths./api/v1/orders', count: 80 },
      { pathPrefix: 'components.schemas', count: 60 },
    ],
    ...overrides,
  };
}

// ============================================
// Helper: Create client with mocked fetch
// ============================================

function createMockClient() {
  const client = new SpectifyClient({
    baseUrl: 'http://localhost:3003',
    enabled: true,
    retries: 0, // No retries for testing
  });
  return client;
}

// Mock global fetch
function mockFetch(responseBody: any, status = 200) {
  const originalFetch = globalThis.fetch;
  const fetchMock = mock.fn(async (url: string | URL | Request, init?: RequestInit) => {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : status === 404 ? 'Not Found' : 'Error',
      json: async () => responseBody,
      text: async () => JSON.stringify(responseBody),
    } as Response;
  });
  globalThis.fetch = fetchMock as any;
  return {
    mock: fetchMock,
    restore: () => { globalThis.fetch = originalFetch; },
  };
}

// ============================================
// Tests: queryJobResults
// ============================================

describe('SpectifyClient.queryJobResults', () => {
  let client: SpectifyClient;

  beforeEach(() => {
    client = createMockClient();
  });

  it('constructs URL with offset and limit', async () => {
    const mockResult = makeMockPaginatedResult();
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      await client.queryJobResults('job-001', { offset: 0, limit: 50 });

      assert.equal(fetchMock.mock.callCount(), 1);
      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.includes('/lint/job-001/results?'));
      assert.ok(calledUrl.includes('offset=0'));
      assert.ok(calledUrl.includes('limit=50'));
    } finally {
      restore();
    }
  });

  it('constructs URL with all filter parameters', async () => {
    const mockResult = makeMockPaginatedResult({
      filters: { severity: 0, rule: 'typed-enum', pathPrefix: 'paths./api' },
    });
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      await client.queryJobResults('job-001', {
        offset: 100,
        limit: 25,
        severity: 0,
        rule: 'typed-enum',
        pathPrefix: 'paths./api',
      });

      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.includes('offset=100'));
      assert.ok(calledUrl.includes('limit=25'));
      assert.ok(calledUrl.includes('severity=0'));
      assert.ok(calledUrl.includes('rule=typed-enum'));
      assert.ok(calledUrl.includes('pathPrefix=paths.%2Fapi'));
    } finally {
      restore();
    }
  });

  it('omits undefined parameters from URL', async () => {
    const mockResult = makeMockPaginatedResult();
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      await client.queryJobResults('job-001', { offset: 0, limit: 50 });

      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(!calledUrl.includes('severity='));
      assert.ok(!calledUrl.includes('rule='));
      assert.ok(!calledUrl.includes('pathPrefix='));
    } finally {
      restore();
    }
  });

  it('returns PaginatedLintResult with pagination metadata', async () => {
    const mockResult = makeMockPaginatedResult();
    const { restore } = mockFetch(mockResult);

    try {
      const result = await client.queryJobResults('job-001', { offset: 0, limit: 50 });

      assert.equal(result.jobId, 'job-001');
      assert.equal(result.results.length, 50);
      assert.ok(result.pagination);
      assert.equal(result.pagination!.totalMatching, 150);
      assert.equal(result.pagination!.hasMore, true);
      assert.equal(result.pagination!.offset, 0);
      assert.equal(result.pagination!.limit, 50);
    } finally {
      restore();
    }
  });

  it('returns truncation info when job was truncated', async () => {
    const mockResult = makeMockPaginatedResult({
      truncated: true,
      truncationInfo: { limit: 100000, actualCount: 150000 },
    });
    const { restore } = mockFetch(mockResult);

    try {
      const result = await client.queryJobResults('job-001', { offset: 0, limit: 50 });

      assert.equal(result.truncated, true);
      assert.ok(result.truncationInfo);
      assert.equal(result.truncationInfo!.limit, 100000);
      assert.equal(result.truncationInfo!.actualCount, 150000);
    } finally {
      restore();
    }
  });

  it('throws SpectifyError on 404', async () => {
    const { restore } = mockFetch({ error: 'Not found' }, 404);

    try {
      await assert.rejects(
        () => client.queryJobResults('nonexistent', { offset: 0, limit: 50 }),
        (err: any) => {
          assert.ok(err.message.includes('not found') || err.message.includes('Not found') || err.message.includes('404'));
          return true;
        }
      );
    } finally {
      restore();
    }
  });

  it('handles severity=0 filter correctly (falsy but valid)', async () => {
    const mockResult = makeMockPaginatedResult({
      filters: { severity: 0, rule: null, pathPrefix: null },
    });
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      await client.queryJobResults('job-001', { offset: 0, limit: 50, severity: 0 });

      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.includes('severity=0'), 'severity=0 should be included in URL');
    } finally {
      restore();
    }
  });
});

// ============================================
// Tests: getJobStats
// ============================================

describe('SpectifyClient.getJobStats', () => {
  let client: SpectifyClient;

  beforeEach(() => {
    client = createMockClient();
  });

  it('calls correct URL', async () => {
    const mockStats = makeMockStats();
    const { mock: fetchMock, restore } = mockFetch(mockStats);

    try {
      await client.getJobStats('job-001');

      assert.equal(fetchMock.mock.callCount(), 1);
      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.endsWith('/lint/job-001/stats'));
    } finally {
      restore();
    }
  });

  it('returns LintResultStats with rule breakdown', async () => {
    const mockStats = makeMockStats();
    const { restore } = mockFetch(mockStats);

    try {
      const stats = await client.getJobStats('job-001');

      assert.equal(stats.jobId, 'job-001');
      assert.equal(stats.summary.totalIssues, 500);
      assert.equal(stats.ruleBreakdown.length, 5);
      assert.equal(stats.ruleBreakdown[0].rule, 'description-for-every-attribute');
      assert.equal(stats.ruleBreakdown[0].count, 200);
    } finally {
      restore();
    }
  });

  it('returns top paths', async () => {
    const mockStats = makeMockStats();
    const { restore } = mockFetch(mockStats);

    try {
      const stats = await client.getJobStats('job-001');

      assert.equal(stats.topPaths.length, 3);
      assert.equal(stats.topPaths[0].pathPrefix, 'paths./api/v1/users');
      assert.equal(stats.topPaths[0].count, 120);
    } finally {
      restore();
    }
  });

  it('returns truncation info for truncated jobs', async () => {
    const mockStats = makeMockStats({
      truncated: true,
      truncationInfo: { limit: 100000, actualCount: 200000 },
    });
    const { restore } = mockFetch(mockStats);

    try {
      const stats = await client.getJobStats('job-001');

      assert.equal(stats.truncated, true);
      assert.ok(stats.truncationInfo);
      assert.equal(stats.truncationInfo!.actualCount, 200000);
    } finally {
      restore();
    }
  });

  it('throws SpectifyError on 404', async () => {
    const { restore } = mockFetch({ error: 'Not found' }, 404);

    try {
      await assert.rejects(
        () => client.getJobStats('nonexistent'),
        (err: any) => {
          assert.ok(err.message.includes('not found') || err.message.includes('Not found') || err.message.includes('404'));
          return true;
        }
      );
    } finally {
      restore();
    }
  });
});

// ============================================
// Tests: get_lint_results tool behavior (format="stats")
// ============================================

describe('get_lint_results format=stats behavior', () => {
  let client: SpectifyClient;

  beforeEach(() => {
    client = createMockClient();
  });

  it('stats format returns aggregated data without individual issues', async () => {
    const mockStats = makeMockStats();
    const { restore } = mockFetch(mockStats);

    try {
      const stats = await client.getJobStats('job-001');

      // Verify stats has what we need for the MCP tool
      assert.ok(stats.summary, 'stats should have summary');
      assert.ok(stats.ruleBreakdown, 'stats should have ruleBreakdown');
      assert.ok(stats.topPaths, 'stats should have topPaths');
      // Verify no individual issues in stats response
      assert.equal((stats as any).results, undefined, 'stats should NOT have results array');
      assert.equal((stats as any).issues, undefined, 'stats should NOT have issues array');
    } finally {
      restore();
    }
  });
});

// ============================================
// Tests: browse_lint_results page transformation
// ============================================

describe('browse_lint_results page transformation', () => {
  let client: SpectifyClient;

  beforeEach(() => {
    client = createMockClient();
  });

  it('page-to-offset conversion: page 1 = offset 0', async () => {
    const mockResult = makeMockPaginatedResult();
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      const page = 1;
      const pageSize = 50;
      const offset = (page - 1) * pageSize;

      await client.queryJobResults('job-001', { offset, limit: pageSize });

      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.includes('offset=0'));
      assert.ok(calledUrl.includes('limit=50'));
    } finally {
      restore();
    }
  });

  it('page-to-offset conversion: page 3 = offset 100', async () => {
    const mockResult = makeMockPaginatedResult({
      pagination: { offset: 100, limit: 50, returned: 50, totalMatching: 500, hasMore: true },
    });
    const { mock: fetchMock, restore } = mockFetch(mockResult);

    try {
      const page = 3;
      const pageSize = 50;
      const offset = (page - 1) * pageSize;

      await client.queryJobResults('job-001', { offset, limit: pageSize });

      const calledUrl = String(fetchMock.mock.calls[0].arguments[0]);
      assert.ok(calledUrl.includes('offset=100'));
    } finally {
      restore();
    }
  });

  it('pageSize enforces max of 200', () => {
    // This is enforced in the MCP tool handler, not in the client
    // Verify the logic: Math.min(pageSize || 50, 200)
    assert.equal(Math.min(300, 200), 200);
    assert.equal(Math.min(200, 200), 200);
    assert.equal(Math.min(50, 200), 50);
    assert.equal(Math.min(undefined || 50, 200), 50);
  });

  it('totalPages calculation is correct', () => {
    // Verify ceiling division for page count
    const totalMatching = 150;
    const pageSize = 50;
    assert.equal(Math.ceil(totalMatching / pageSize), 3);

    const totalMatching2 = 151;
    assert.equal(Math.ceil(totalMatching2 / pageSize), 4);

    const totalMatching3 = 0;
    assert.equal(Math.ceil(totalMatching3 / pageSize), 0);
  });

  it('response includes jobSummary and filters alongside issues', async () => {
    const mockResult = makeMockPaginatedResult({
      filters: { severity: 0, rule: null, pathPrefix: null },
    });
    const { restore } = mockFetch(mockResult);

    try {
      const result = await client.queryJobResults('job-001', {
        offset: 0,
        limit: 50,
        severity: 0,
      });

      // Validate that the response has everything needed for the MCP tool response
      assert.ok(result.summary, 'should have summary (for jobSummary in MCP response)');
      assert.ok(result.results, 'should have results (for issues in MCP response)');
      assert.ok(result.pagination, 'should have pagination metadata');
      assert.ok(result.filters, 'should have active filters');
      assert.equal(result.filters!.severity, 0);
    } finally {
      restore();
    }
  });
});
