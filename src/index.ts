#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import { DocumentCoordinator } from '@cisco_open/linting-document-store';
import { OpenAPIAnalyzer } from './analyzer.js';
import { OpenAPIExtractor } from './extractor.js';
import { createUploadServer } from './upload-server.js';
import { createStreamableHTTPMCPServer } from './mcp-streamable-server.js';
import { OrchestratorClient } from './orchestrator-client.js';
import { BatchManager } from './batch-manager.js';
import { CallbackReceiver } from './callback-receiver.js';
import { OasdiffClient } from './oasdiff-client.js';
import { loadConfig, getLogLevelName } from './config.js';
import { initializeLogger, getLogger } from './logger.js';

// Load configuration
const config = await loadConfig();

// Initialize logger with configured level
initializeLogger(config.logLevel);
const logger = getLogger('main....');

logger.info('Starting OpenAPI Datastore Server...');
logger.debug('Configuration loaded', {
  logLevel: getLogLevelName(config.logLevel),
  uploadPort: config.uploadPort,
  mcpPort: config.mcpPort,
  datastoreDir: config.datastoreDir,
  datastoreQuotaGB: config.datastoreQuotaGB,
  cacheMaxSize: config.cacheMaxSize,
  defaultPageSize: config.defaultPageSize,
  orchestratorEnabled: config.orchestrator.enabled,
  orchestratorBaseUrl: config.orchestrator.enabled ? config.orchestrator.baseUrl : 'N/A',
});

// Create linting orchestrator client
let orchestratorClient: OrchestratorClient | undefined;

if (config.orchestrator.enabled) {
  logger.debug('Initializing linting orchestrator client...');
  orchestratorClient = new OrchestratorClient(config.orchestrator);
  
  // Graceful degradation: Try to connect but don't fail if unavailable
  logger.info('Checking linting orchestrator availability (graceful degradation mode)...');
  try {
    const health = await orchestratorClient.healthCheck();
    if (health.available) {
      orchestratorClient.setAvailable(true);
      logger.info(`✅ Linting orchestrator integration enabled at ${config.orchestrator.baseUrl}`);
    } else {
      orchestratorClient.setAvailable(false);
      logger.warn('⚠️  Linting orchestrator service unhealthy - linting features disabled');
      logger.warn('   MCP will continue without linting orchestrator integration');
    }
  } catch (error) {
    orchestratorClient.setAvailable(false);
    logger.warn('⚠️  Linting orchestrator connection failed - linting features disabled');
    logger.warn(`   Error: ${error instanceof Error ? error.message : String(error)}`);
    logger.warn('   MCP will continue without linting orchestrator integration');
    logger.info('   To enable: npm run start+orchestrator  (or run spectifyd separately)');
  }
  
  // Set up periodic retry if enabled
  if (config.orchestrator.retryInterval > 0) {
    setInterval(async () => {
      try {
        const health = await orchestratorClient!.healthCheck();
        const wasAvailable = orchestratorClient!.isAvailable();
        orchestratorClient!.setAvailable(health.available);
        
        if (health.available && !wasAvailable) {
          logger.info('✅ Linting orchestrator connection restored');
        } else if (!health.available && wasAvailable) {
          logger.warn('⚠️  Linting orchestrator connection lost');
        }
      } catch (error) {
        const wasAvailable = orchestratorClient!.isAvailable();
        if (wasAvailable) {
          orchestratorClient!.setAvailable(false);
          logger.warn('⚠️  Linting orchestrator connection lost');
        }
      }
    }, config.orchestrator.retryInterval);
    
    logger.debug(`Linting orchestrator auto-reconnect enabled (retry every ${config.orchestrator.retryInterval}ms)`);
  }
} else {
  logger.info('Linting orchestrator integration disabled in configuration');
}

// Create coordinator (manages cache + datastore)
const coordinator = new DocumentCoordinator(
  config.datastoreDir,
  config.datastoreQuotaGB,
  config.cacheMaxSize
);

const analyzer = new OpenAPIAnalyzer();
const extractor = new OpenAPIExtractor(config.defaultPageSize);

// Initialize coordinator
logger.debug('Initializing document coordinator...');
await coordinator.initialize();
logger.info('Document coordinator initialized', { datastoreDir: config.datastoreDir });

// Create callback receiver for linting orchestrator notifications
// This eliminates polling: orchestrator POSTs results directly when jobs complete.
const callbackReceiver = new CallbackReceiver();

// Create BatchManager if batch feature is enabled and linting orchestrator is available
const callbackBaseUrl = `http://localhost:${config.uploadPort}`;
let batchManager: BatchManager | undefined;
if (config.batch.enabled && orchestratorClient && orchestratorClient.isEnabled()) {
  batchManager = new BatchManager(
    coordinator,
    orchestratorClient,
    config.batch,
    callbackReceiver,
    callbackBaseUrl
  );
  logger.info('✅ Batch analysis enabled (callback notifications enabled)');
} else if (config.batch.enabled && (!orchestratorClient || !orchestratorClient.isEnabled())) {
  logger.warn('⚠️  Batch analysis configured but linting orchestrator unavailable — batch tools disabled');
} else {
  logger.info('Batch analysis disabled in configuration');
}

// Start HTTP API server (with callback route for orchestrator and batch routes)
logger.debug('Starting HTTP API server...');
const uploadServer = await createUploadServer(coordinator, config.uploadPort, callbackReceiver, config, orchestratorClient, batchManager);
logger.info(`✅ HTTP API server listening on http://localhost:${config.uploadPort}`);

// Start MCP server with StreamableHTTP transport
logger.debug('Starting MCP server...');

// Initialize oasdiff client (document comparison & changelog)
const oasdiffClient = new OasdiffClient();
const oasdiffAvailable = await oasdiffClient.initialize();
if (oasdiffAvailable) {
  logger.info(`✅ oasdiff integration enabled (${oasdiffClient.getVersion()})`);
} else {
  logger.warn('⚠️  oasdiff not found — document comparison tools disabled');
  logger.warn('   Install: brew install oasdiff  OR  curl -fsSL https://raw.githubusercontent.com/oasdiff/oasdiff/main/install.sh | sh');
}

const { fastify: mcpFastify } = await createStreamableHTTPMCPServer(
  coordinator,
  analyzer,
  extractor,
  config.defaultPageSize,
  config.mcpPort,
  orchestratorClient,
  batchManager,
  oasdiffClient
);
logger.info(`✅ MCP server listening on http://localhost:${config.mcpPort}`);
logger.info(`   Transport: StreamableHTTP (stateless mode)`);
logger.info('');
logger.info('Server ready! 🚀');
logger.info('');
logger.info('API Endpoints (REST API):');
logger.info(`  - Upload: http://localhost:${config.uploadPort}/upload`);
logger.info(`  - List documents: http://localhost:${config.uploadPort}/documents`);
logger.info(`  - Get document: http://localhost:${config.uploadPort}/documents/:id`);
logger.info(`  - Delete document: http://localhost:${config.uploadPort}/documents/:id (DELETE)`);
logger.info(`  - Search: http://localhost:${config.uploadPort}/search`);
logger.info(`  - Stats: http://localhost:${config.uploadPort}/stats`);
logger.info(`  - Health check: http://localhost:${config.uploadPort}/health`);
logger.info(`  - Lint callback: http://localhost:${config.uploadPort}/callbacks/lint (POST, internal)`);
if (batchManager) {
  logger.info(`  - Create batch: http://localhost:${config.uploadPort}/batches (POST)`);
  logger.info(`  - List batches: http://localhost:${config.uploadPort}/batches`);
  logger.info(`  - Batch status: http://localhost:${config.uploadPort}/batches/:batchId`);
  logger.info(`  - Batch results: http://localhost:${config.uploadPort}/batches/:batchId/results`);
  logger.info(`  - Cancel batch: http://localhost:${config.uploadPort}/batches/:batchId (DELETE)`);
}
logger.info('');
logger.info('MCP Server:');
logger.info(`  - Endpoint: http://localhost:${config.mcpPort}/mcp`);
logger.info(`  - Health check: http://localhost:${config.mcpPort}/health`);
logger.info('');
logger.info('Storage:');
logger.info(`  - Cache: In-memory (1h TTL, max ${config.cacheMaxSize} docs)`);
logger.info(`  - Datastore: ${config.datastoreDir} (${config.datastoreQuotaGB}GB quota)`);
logger.info(`  - Versioning: ${config.enableVersioning ? 'enabled' : 'disabled'}`);
logger.info(`  - Deduplication: ${config.enableDeduplication ? 'enabled' : 'disabled'}`);
logger.info('');
logger.info('Pagination:');
logger.info(`  - Default page size: ${config.defaultPageSize} items`);
logger.info('  - Override: Set DEFAULT_PAGE_SIZE env var or --default-page-size CLI arg');
logger.info('');
logger.info('Integrations:');
// Linting orchestrator status: check actual runtime availability, not just config
const orchestratorAvailable = orchestratorClient?.isAvailable() ?? false;
if (config.orchestrator.enabled && orchestratorClient) {
  if (orchestratorAvailable) {
    logger.info('  - Linting Orchestrator: ✅ Available');
  } else {
    logger.info('  - Linting Orchestrator: ⚠️  Configured but unavailable (graceful degradation)');
  }
  logger.info(`    URL: ${config.orchestrator.baseUrl}`);
  logger.info(`    Timeout: ${config.orchestrator.timeout / 1000}s`);
  logger.info(`    Retries: ${config.orchestrator.retries} (delay: ${config.orchestrator.retryDelay}ms)`);
  logger.info(`    Graceful degradation: ${config.orchestrator.gracefulDegradation ? 'enabled' : 'disabled'}`);
  logger.info(`    Auto-reconnect interval: ${config.orchestrator.retryInterval / 1000}s`);
  logger.info('    Tools: lint_document, get_lint_status, get_lint_results, list_rulesets, invalidate_lint_cache');
} else {
  logger.info('  - Linting Orchestrator: Disabled');
}
if (batchManager) {
  logger.info('  - Batch Analysis: ✅ Enabled (in-memory state)');
  logger.info(`    Max documents/batch: ${config.batch.maxDocumentsPerBatch}`);
  logger.info(`    Max concurrency: ${config.batch.maxConcurrency}`);
  logger.info(`    Default concurrency: ${config.batch.defaultConcurrency}`);
  logger.info(`    Max active batches: ${config.batch.maxActiveBatches}`);
  logger.info(`    Result retention: ${config.batch.resultRetention / 1000}s`);
  logger.info(`    Lint poll interval: ${config.batch.lintPollInterval}ms`);
  logger.info(`    Lint poll timeout: ${config.batch.lintPollTimeout / 1000}s`);
  logger.info(`    Callback notifications: enabled`);
  logger.info('    Tools: create_batch, get_batch_status, get_batch_results, list_batches, cancel_batch');
} else if (config.batch.enabled) {
  logger.info('  - Batch Analysis: ⚠️  Configured but disabled (linting orchestrator required)');
} else {
  logger.info('  - Batch Analysis: Disabled');
}
if (oasdiffAvailable) {
  logger.info(`  - oasdiff (Document Comparison): ✅ Available (${oasdiffClient.getVersion()})`);
  logger.info('    Tools: compare_documents, detect_breaking_changes');
} else {
  logger.info('  - oasdiff (Document Comparison): ⚠️  Not installed (tools return install guidance)');
}
// Summary tool count
const baseTools = 13;
const orchestratorTools = (orchestratorClient?.isEnabled()) ? 5 : 0;
const batchTools = batchManager ? 5 : 0;
const oasdiffTools = oasdiffAvailable ? 2 : 0;
logger.info('');
logger.info(`MCP Tools: ${baseTools + orchestratorTools + batchTools + oasdiffTools} total (${baseTools} base + ${orchestratorTools} orchestrator + ${batchTools} batch + ${oasdiffTools} oasdiff)`);
