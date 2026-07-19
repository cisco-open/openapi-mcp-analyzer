// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { OpenAPIAnalyzer } from '../build/analyzer.js';

async function loadXquikDocument() {
  const content = JSON.parse(await readFile(new URL('../examples/xquik.json', import.meta.url)));
  return {
    id: 'xquik-example',
    filename: 'xquik.json',
    content,
    uploadedAt: new Date('2026-01-01T00:00:00Z'),
    size: 0,
    format: 'json',
  };
}

test('analyzes the compact Xquik OpenAPI example', async () => {
  const analyzer = new OpenAPIAnalyzer();
  const doc = await loadXquikDocument();

  assert.deepEqual(analyzer.validateBasicStructure(doc), { valid: true, errors: [] });

  const operations = analyzer.analyzeOperations(doc);
  assert.deepEqual(
    operations.map((operation) => operation.operationId).sort(),
    ['getTrends', 'getUser', 'searchTweets'],
  );
  assert.ok(
    operations.every((operation) =>
      operation.security.some((entry) => Object.keys(entry).length === 0),
    ),
  );
  assert.deepEqual(analyzer.getStatistics(doc), {
    totalOperations: 3,
    operationsByMethod: { GET: 3 },
    totalSchemas: 5,
    totalSecuritySchemes: 2,
    totalTags: 3,
    deprecatedOperations: 0,
  });
  assert.deepEqual(
    analyzer.getSecuritySchemes(doc).map((scheme) => scheme.name).sort(),
    ['apiKey', 'oauthBearer'],
  );
  assert.equal(
    doc.content.components.schemas.PaginatedTweets.properties.tweets.items.$ref,
    '#/components/schemas/SearchTweet',
  );
  assert.deepEqual(doc.content.components.schemas.PaginatedTweets.required, [
    'tweets',
    'has_next_page',
    'next_cursor',
  ]);
  assert.deepEqual(
    doc.content.paths['/api/v1/x/tweets/search'].get.parameters.map(
      (parameter) => parameter.name,
    ),
    ['q', 'queryType', 'cursor', 'sinceTime', 'untilTime', 'limit'],
  );
  assert.deepEqual(
    doc.content.components.schemas.Error.properties.error.oneOf[1].required,
    ['message', 'type', 'code'],
  );
  assert.equal('message' in doc.content.components.schemas.Error.properties, false);
});
