// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import Fastify from 'fastify';
import { DocumentCoordinator } from '@cisco_open/linting-document-store';
import { CallbackReceiver } from './callback-receiver.js';
import { OrchestratorClient } from './orchestrator-client.js';
import { BatchManager, BatchError, CreateBatchRequest, BatchStatus } from './batch-manager.js';
import { AppConfig, getLogLevelName } from './config.js';
import { getLogger } from './logger.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// Read version from package.json (single source of truth)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const packageJson = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf-8'));
const VERSION = packageJson.version;

const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB

export async function createUploadServer(
  coordinator: DocumentCoordinator,
  port: number = 3002,
  callbackReceiver?: CallbackReceiver,
  config?: AppConfig,
  orchestratorClient?: OrchestratorClient,
  batchManager?: BatchManager,
) {
  const logger = getLogger('api.....');
  
  const fastify = Fastify({
    logger: false, // Disable Fastify's built-in logger, use our custom logger
    bodyLimit: MAX_FILE_SIZE,
  });

  // Add content type parsers - we need raw strings, not parsed objects
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });
  
  fastify.addContentTypeParser('application/x-yaml', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });
  
  fastify.addContentTypeParser('application/yaml', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });
  
  fastify.addContentTypeParser('text/yaml', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });
  
  fastify.addContentTypeParser('text/x-yaml', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });

  // Catch-all parser for any other content types (e.g., text/plain, or missing content-type)
  fastify.addContentTypeParser('*', { parseAs: 'string' }, (req, body, done) => {
    done(null, body);
  });

  // Health check — REST API perspective (operations / admin)
  // Reports: system status, version, full configuration, storage metrics, integration settings
  // For MCP-level capabilities (tools, prompts, resources) see the MCP health endpoint.
  fastify.get('/health', async () => {
    logger.debug('Health check requested');

    const stats = coordinator.getStats();

    // Storage metrics (always present)
    const health: Record<string, unknown> = {
      status: 'ok',
      service: 'openapi-analysis-rest-api',
      version: VERSION,
      ...stats,
    };

    // Full server configuration (ops / admin details)
    if (config) {
      health.configuration = {
        logLevel: getLogLevelName(config.logLevel),
        ports: {
          upload: config.uploadPort,
          mcp: config.mcpPort,
        },
        storage: {
          datastoreDir: config.datastoreDir,
          datastoreQuotaGB: config.datastoreQuotaGB,
          enableVersioning: config.enableVersioning,
          enableDeduplication: config.enableDeduplication,
          cacheMaxSize: config.cacheMaxSize,
          cacheTTL: '1h',
        },
        pagination: {
          defaultPageSize: config.defaultPageSize,
        },
      };

      // Linting orchestrator integration — full configuration + live status
      const orchestratorStatus: Record<string, unknown> = {
        enabled: config.orchestrator.enabled,
      };
      if (config.orchestrator.enabled) {
        orchestratorStatus.baseUrl = config.orchestrator.baseUrl;
        orchestratorStatus.timeout = config.orchestrator.timeout;
        orchestratorStatus.retries = config.orchestrator.retries;
        orchestratorStatus.retryDelay = config.orchestrator.retryDelay;
        orchestratorStatus.gracefulDegradation = config.orchestrator.gracefulDegradation;
        orchestratorStatus.retryInterval = config.orchestrator.retryInterval;

        // Live availability check
        if (orchestratorClient && orchestratorClient.isEnabled()) {
          const startTime = Date.now();
          try {
            const orchestratorHealth = await orchestratorClient.healthCheck();
            orchestratorStatus.status = orchestratorHealth.available ? 'available' : 'unavailable';
            orchestratorStatus.responseTime = Date.now() - startTime;
          } catch {
            orchestratorStatus.status = 'unavailable';
            orchestratorStatus.responseTime = Date.now() - startTime;
          }
        } else {
          orchestratorStatus.status = 'disabled';
        }
      }

      // Batch analysis — full configuration
      const batchStatus: Record<string, unknown> = {
        enabled: config.batch.enabled,
      };
      if (config.batch.enabled) {
        batchStatus.maxDocumentsPerBatch = config.batch.maxDocumentsPerBatch;
        batchStatus.maxConcurrency = config.batch.maxConcurrency;
        batchStatus.defaultConcurrency = config.batch.defaultConcurrency;
        batchStatus.resultRetention = `${config.batch.resultRetention / 1000}s`;
        batchStatus.maxActiveBatches = config.batch.maxActiveBatches;
        batchStatus.lintPollInterval = `${config.batch.lintPollInterval}ms`;
        batchStatus.lintPollTimeout = `${config.batch.lintPollTimeout / 1000}s`;
        batchStatus.callbackEnabled = !!callbackReceiver;
      }

      health.integrations = {
        spectify: orchestratorStatus,
        batch: batchStatus,
      };
    }

    return health;
  });

  // Upload endpoint
  fastify.post('/upload', async (request, reply) => {
    const contentType = request.headers['content-type'] || '';
    logger.debug(`Received Content-Type: "${contentType}"`);
    
    const content = request.body as string;
    const contentTrimmed = content.trim();
    
    // Smart format detection: always check actual content, don't blindly trust Content-Type
    let format: 'json' | 'yaml';
    
    // Auto-detect from content first
    const looksLikeJson = contentTrimmed.startsWith('{') || contentTrimmed.startsWith('[');
    const looksLikeYaml = !looksLikeJson && (
      contentTrimmed.startsWith('openapi:') || 
      contentTrimmed.startsWith('swagger:') ||
      contentTrimmed.includes(':\n') || 
      contentTrimmed.includes(': ')
    );
    
    // Validate Content-Type against actual content
    if (contentType.includes('application/json')) {
      if (looksLikeJson) {
        format = 'json';
      } else {
        logger.warn(`Content-Type is "application/json" but content looks like YAML. Auto-correcting to YAML.`);
        format = 'yaml';
      }
    } else if (contentType.includes('yaml') || contentType.includes('yml')) {
      format = 'yaml';
    } else {
      // Fallback: detect from content (handles missing/non-standard Content-Type)
      format = looksLikeJson ? 'json' : 'yaml';
      logger.debug(`Auto-detected format from content: ${format}`);
    }

    const filename = (request.headers['x-filename'] as string) || 'openapi-spec';

    // Extract metadata from headers
    const name = request.headers['x-api-name'] as string;
    const tags = (request.headers['x-tags'] as string)?.split(',').map(t => t.trim()).filter(Boolean) || [];
    const owner = request.headers['x-owner'] as string;
    const organization = request.headers['x-organization'] as string;
    const description = request.headers['x-description'] as string;
    
    // Phase 2: Enhanced metadata support
    const uploadedBy = request.headers['x-uploaded-by'] as string;
    const source = request.headers['x-source'] as string;
    const userContextHeader = request.headers['x-user-context'] as string;
    let userContext: Record<string, unknown> | undefined;
    
    // Parse userContext JSON if provided
    if (userContextHeader) {
      try {
        userContext = JSON.parse(userContextHeader);
        const contextSize = userContextHeader.length;
        if (contextSize > 1024) {
          logger.warn(`userContext too large: ${contextSize} bytes (max 1KB)`);
          return reply.code(400).send({
            success: false,
            error: `X-User-Context exceeds 1KB limit (${contextSize} bytes)`
          });
        }
      } catch (error) {
        logger.warn('Invalid JSON in X-User-Context header');
        return reply.code(400).send({
          success: false,
          error: 'X-User-Context must be valid JSON'
        });
      }
    }

    logger.debug(`Upload request received: ${filename} (${format}, ${content.length} bytes)`);
    if (name) logger.debug(`  API name: ${name}`);
    if (tags.length > 0) logger.debug(`  Tags: ${tags.join(', ')}`);
    if (organization) logger.debug(`  Organization: ${organization}`);
    if (uploadedBy) logger.debug(`  Uploaded by: ${uploadedBy}`);
    if (source) logger.debug(`  Source: ${source}`);
    if (userContext) logger.debug(`  User context:`, userContext);

    if (!content || content.length === 0) {
      logger.warn('Upload rejected: empty request body');
      return reply.code(400).send({ error: 'Empty request body' });
    }

    try {
      const result = await coordinator.storeDocument(content, format, {
        filename,
        name,
        tags,
        owner,
        organization,
        description,
        uploadedBy,    // Phase 2: Enhanced metadata
        source,        // Phase 2: Enhanced metadata
        userContext,   // Phase 2: Enhanced metadata
      });
      
      const { documentId, uploadId, created, isDuplicate } = result;
      const action = created ? 'created' : 'updated (duplicate detected)';
      logger.info(`Document ${action}: ${documentId} [uploadId: ${uploadId}] (${filename}, ${Math.round(content.length / 1024)}KB)`);
      
      return {
        success: true,
        documentId,
        uploadId,
        created,
        isDuplicate,
        message: created ? 'Document uploaded successfully' : 'Document already exists (duplicate content)',
        size: content.length,
        format,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Upload failed for ${filename}: ${message}`);
      return reply.code(400).send({ 
        success: false,
        error: message 
      });
    }
  });

  // List documents
  fastify.get('/documents', async () => {
    const docs = coordinator.listDocuments({ limit: 100 });
    return {
      documents: docs.map(d => ({
        id: d.id,
        name: d.name,
        version: d.version,
        filename: d.filename,
        uploadedAt: d.uploadedAt,
        updatedAt: d.updatedAt,
        size: d.size,
        format: d.format,
        tags: d.tags,
        organization: d.organization,
        isLatest: d.isLatest,
      })),
      ...coordinator.getStats(),
    };
  });

  // Get document info
  fastify.get('/documents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    logger.debug(`Get document info request: ${id}`);
    const doc = await coordinator.getDocument(id);
    
    if (!doc) {
      logger.warn(`Document not found: ${id}`);
      return reply.code(404).send({ error: 'Document not found' });
    }

    logger.debug(`Document info retrieved: ${id}`);
    return {
      id: doc.id,
      metadata: doc.metadata,
      openapi: doc.content.openapi || doc.content.swagger,
      info: doc.content.info,
    };
  });

  // Delete document
  fastify.delete('/documents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    logger.info(`Delete document request: ${id}`);
    await coordinator.deleteDocument(id);
    logger.info(`Document deleted: ${id}`);
    return { success: true };
  });

  // Search documents
  fastify.post('/search', async (request, reply) => {
    const query = request.body as any;
    logger.debug(`Search request: ${JSON.stringify(query)}`);
    
    const results = coordinator.searchDocuments(query);
    
    return {
      results: results.map(d => ({
        id: d.id,
        name: d.name,
        version: d.version,
        filename: d.filename,
        tags: d.tags,
        organization: d.organization,
        isLatest: d.isLatest,
        uploadedAt: d.uploadedAt,
        stats: d.stats,
      })),
      count: results.length,
    };
  });

  // Get statistics
  fastify.get('/stats', async () => {
    return coordinator.getStats();
  });

  // ============================================
  // Batch Linting REST API
  // ============================================

  // Helper: return 503 if batch manager is not available
  const batchUnavailableResponse = () => ({
    error: 'BatchUnavailable',
    message: 'Batch analysis not available. Ensure the linting orchestrator is running and batch is enabled in configuration.',
  });

  // POST /batches — Create and start a batch lint job
  fastify.post('/batches', async (request, reply) => {
    if (!batchManager) {
      return reply.status(503).send(batchUnavailableResponse());
    }
    try {
      let body: CreateBatchRequest;
      try {
        body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      } catch {
        return reply.status(400).send({ error: 'InvalidRequest', message: 'Request body must be valid JSON' });
      }
      const result = await batchManager.createBatch(body);
      return reply
        .status(202)
        .header('Location', `/batches/${result.batchId}`)
        .send(result);
    } catch (error) {
      if (error instanceof BatchError) {
        const statusCode = error.code === 'ServiceUnavailable' ? 503 : 400;
        return reply.status(statusCode).send(error.toJSON());
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`Batch creation failed: ${message}`);
      return reply.status(500).send({ error: 'InternalError', message });
    }
  });

  // GET /batches — List batches
  fastify.get('/batches', async (request, reply) => {
    if (!batchManager) {
      return reply.status(503).send(batchUnavailableResponse());
    }
    const query = request.query as {
      status?: string;
      limit?: string;
      offset?: string;
    };
    const result = batchManager.listBatches({
      status: query.status as BatchStatus | undefined,
      limit: query.limit ? Number(query.limit) : undefined,
      offset: query.offset ? Number(query.offset) : undefined,
    });
    return reply.send(result);
  });

  // GET /batches/:batchId — Poll batch progress
  fastify.get('/batches/:batchId', async (request, reply) => {
    if (!batchManager) {
      return reply.status(503).send(batchUnavailableResponse());
    }
    const { batchId } = request.params as { batchId: string };
    const query = request.query as { includeDocumentDetails?: string };
    const includeDocumentDetails = query.includeDocumentDetails === 'true';

    const result = batchManager.getBatchStatus(batchId, includeDocumentDetails);
    if (!result) {
      return reply.status(404).send({
        error: 'batchNotFound',
        message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with POST /batches.`,
      });
    }
    return reply.send(result);
  });

  // GET /batches/:batchId/results — Retrieve batch lint results
  fastify.get('/batches/:batchId/results', async (request, reply) => {
    if (!batchManager) {
      return reply.status(503).send(batchUnavailableResponse());
    }
    const { batchId } = request.params as { batchId: string };
    const query = request.query as {
      format?: string;
      documentId?: string;
      page?: string;
      pageSize?: string;
    };

    const result = batchManager.getBatchResults(batchId, {
      format: (query.format as 'summary' | 'full' | 'per-document') || undefined,
      documentId: query.documentId,
      page: query.page ? Number(query.page) : undefined,
      pageSize: query.pageSize ? Number(query.pageSize) : undefined,
    });
    if (!result) {
      return reply.status(404).send({
        error: 'batchNotFound',
        message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with POST /batches.`,
      });
    }
    return reply.send(result);
  });

  // DELETE /batches/:batchId — Cancel a running batch
  fastify.delete('/batches/:batchId', async (request, reply) => {
    if (!batchManager) {
      return reply.status(503).send(batchUnavailableResponse());
    }
    const { batchId } = request.params as { batchId: string };

    const result = batchManager.cancelBatch(batchId);
    if (!result) {
      return reply.status(404).send({
        error: 'batchNotFound',
        message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with POST /batches.`,
      });
    }
    return reply.send(result);
  });

  // Callback receiver for linting orchestrator lint job results
  if (callbackReceiver) {
    // Single endpoint — orchestrator includes jobId in the POST body
    fastify.post('/callbacks/lint', {
      config: { rawBody: false }
    }, async (request, reply) => {
      // Body comes as raw string from our content type parser — parse it
      let result: any;
      try {
        result = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      } catch {
        return reply.code(400).send({ error: 'Invalid JSON body' });
      }
      
      const jobId = result?.jobId;
      if (!jobId || typeof jobId !== 'string') {
        return reply.code(400).send({ error: 'Missing jobId in callback body' });
      }

      const handled = callbackReceiver.handleCallback(jobId, result);
      if (handled) {
        return reply.code(200).send({ status: 'received' });
      } else {
        // Return 200 anyway — fire-and-forget delivery shouldn't fail
        logger.warn(`Callback for job ${jobId} had no listener and was not buffered`);
        return reply.code(200).send({ status: 'ignored' });
      }
    });
    
    logger.debug('Callback receiver route registered at POST /callbacks/lint');
  }

  await fastify.listen({ port, host: '0.0.0.0' });
  logger.debug(`HTTP API server bound to port ${port}`);
  
  return fastify;
}
