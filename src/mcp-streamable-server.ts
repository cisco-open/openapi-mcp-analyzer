// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import Fastify from 'fastify';
import cors from '@fastify/cors';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Variables } from '@modelcontextprotocol/sdk/shared/uriTemplate.js';
import { z } from 'zod';
import { DocumentCoordinator } from '@cisco_open/linting-document-store';
import { OpenAPIAnalyzer } from './analyzer.js';
import { OpenAPIExtractor } from './extractor.js';
import { OrchestratorClient, OrchestratorCapacityError } from './orchestrator-client.js';
import { BatchManager, BatchError, RuleOverridesByRuleset } from './batch-manager.js';
import { OasdiffClient, supplementalComparison, formatSupplementalChanges } from './oasdiff-client.js';
import { getLogger } from './logger.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// Read version from package.json (single source of truth)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const packageJson = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf-8'));
const VERSION = packageJson.version;

/**
 * Helper function to convert new DocumentCoordinator.StoredDocument format
 * to old analyzer-expected format for backward compatibility
 */
function toAnalyzerFormat(doc: any): any {
  return {
    id: doc.id,
    content: doc.content,
    filename: doc.metadata.filename,
    uploadedAt: new Date(doc.metadata.uploadedAt),
    size: doc.metadata.size,
    format: doc.metadata.format
  };
}


/**
 * Creates an MCP server instance with registered tools and resources.
 * This function is called for each request in stateless mode.
 */
function createMcpServerInstance(
  coordinator: DocumentCoordinator,
  analyzer: OpenAPIAnalyzer,
  extractor: OpenAPIExtractor,
  defaultPageSize: number,
  orchestratorClient?: OrchestratorClient,
  batchManager?: BatchManager,
  oasdiffClient?: OasdiffClient
): McpServer {
  const logger = getLogger('mcpserv.');
  
  // Create MCP server using high-level McpServer class
  const server = new McpServer({
    name: 'openapi-analysis-mcp',
    version: VERSION,  // Read from package.json
    description: 'A Model Context Protocol (MCP) server with HTTP upload API and persistent datastore for analyzing large OpenAPI/Swagger documents. Built for integration with GitHub Copilot CLI, Claude, and other MCP-compatible LLM interfaces.',
  });

  // Helper function to generate upload instructions
  const getUploadInstructions = () => {
    const uploadPort = process.env.UPLOAD_PORT || '3002';
    const mcpPort = process.env.MCP_PORT || '3001';
    return `📋 OpenAPI Analysis Workflow

This MCP server analyzes OpenAPI/Swagger documents. Before using analysis tools, you must upload a document:

**Step 1: Upload Document**
Use curl or any HTTP client to upload your OpenAPI file.

**For YAML files** (use \`Content-Type: application/x-yaml\` or \`application/yaml\`):
\`\`\`bash
curl -X POST http://localhost:${uploadPort}/upload \\
  -H "Content-Type: application/x-yaml" \\
  -H "X-Filename: my-api.yaml" \\
  --data-binary @/path/to/your/openapi.yaml
\`\`\`

**For JSON files** (use \`Content-Type: application/json\`):
\`\`\`bash
curl -X POST http://localhost:${uploadPort}/upload \\
  -H "Content-Type: application/json" \\
  -H "X-Filename: my-api.json" \\
  --data-binary @/path/to/your/openapi.json
\`\`\`

**Note:** Content-Type header is recommended but optional. Server auto-detects format if missing or incorrect.
Supported formats: JSON, YAML, OpenAPI 3.0/3.1, Swagger 2.0

**Step 2: Get Document ID**
The upload response contains a documentId:
\`\`\`json
{
  "success": true,
  "documentId": "550e8400-e29b-41d4-a716-446655440000",
  "size": 524288,
  "format": "yaml"
}
\`\`\`

**Step 3: Analyze with MCP Tools**
Now you can analyze the document using these tools with the documentId:
- get_document_info - Basic info (title, version, servers)
- list_operations - All API operations with details
- search_operations - Search operations by path, summary, or tags
- extract_operations - Extract detailed operation info with pagination
- get_security_schemes - Authentication/security definitions
- get_schemas - Data models and schemas
- validate_structure - Check document validity
- get_statistics - API statistics (operation count, etc.)

**Step 4: Browse All Documents (Optional)**
To view or search previously uploaded documents:
- Use the \`documents://list\` MCP resource to view all uploaded documents
- Or use the \`list_documents\` tool to list documents with pagination/sorting
- Or use the \`search_datastore\` tool to find documents by name, tags, or organization

**Example:**
After uploading, use: get_document_info with documentId "550e8400-e29b-41d4-a716-446655440000"

**Ports:**
- Upload API: http://localhost:${uploadPort}
- MCP Server: http://localhost:${mcpPort}`;
  };

  // Register tool: get_upload_instructions (IMPORTANT: This should be checked first!)
  server.registerTool(
    'get_upload_instructions',
    {
      description: '⚠️ IMPORTANT: Call this FIRST to learn how to upload OpenAPI documents before using other analysis tools. Returns complete workflow instructions.',
      inputSchema: {},
    },
    async () => {
      return {
        content: [{ type: 'text', text: getUploadInstructions() }],
      };
    }
  );

  // Register prompt: upload workflow instructions
  server.registerPrompt(
    'upload-workflow',
    {
      description: 'Instructions for uploading and analyzing OpenAPI documents',
    },
    async () => {
      return {
        messages: [{
          role: 'user',
          content: {
            type: 'text',
            text: getUploadInstructions()
          }
        }]
      };
    }
  );

  // Register tool: get_document_info
  server.registerTool(
    'get_document_info',
    {
      description: 'Get basic information about an uploaded OpenAPI document (title, version, description, servers). NOTE: Documents must first be uploaded via HTTP POST to the upload API to obtain a documentId.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
      },
    },
    async ({ documentId }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const info = analyzer.getDocumentInfo(toAnalyzerFormat(doc));
      return {
        content: [{ type: 'text', text: JSON.stringify(info, null, 2) }],
      };
    }
  );

  // Register tool: list_operations
  server.registerTool(
    'list_operations',
    {
      description: 'List all API operations from an OpenAPI document with details (path, method, summary, parameters, etc.). Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
        method: z.string().optional().describe('Optional: filter by HTTP method (GET, POST, etc.)'),
        includeDeprecated: z.boolean().optional().default(true).describe('Whether to include deprecated operations'),
      },
    },
    async ({ documentId, method, includeDeprecated }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      let operations = analyzer.analyzeOperations(toAnalyzerFormat(doc));
      
      // Filter by method if specified
      if (method) {
        const upperMethod = method.toUpperCase();
        operations = operations.filter(op => op.method === upperMethod);
      }

      // Filter deprecated if requested
      const includeDep = includeDeprecated ?? true;
      if (!includeDep) {
        operations = operations.filter(op => !op.deprecated);
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(operations, null, 2) }],
      };
    }
  );

  // Register tool: search_operations
  server.registerTool(
    'search_operations',
    {
      description: 'Search for API operations by path, summary, description, operationId, or tags. Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
        query: z.string().describe('Search query (case-insensitive)'),
      },
    },
    async ({ documentId, query }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const results = analyzer.searchOperations(toAnalyzerFormat(doc), query);
      return {
        content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
      };
    }
  );

  // Register tool: get_security_schemes
  server.registerTool(
    'get_security_schemes',
    {
      description: 'Get all security schemes defined in the OpenAPI document (authentication methods). Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
      },
    },
    async ({ documentId }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const schemes = analyzer.getSecuritySchemes(toAnalyzerFormat(doc));
      return {
        content: [{ type: 'text', text: JSON.stringify(schemes, null, 2) }],
      };
    }
  );

  // Register tool: get_schemas
  server.registerTool(
    'get_schemas',
    {
      description: 'Get all data schemas/models defined in the OpenAPI document (request/response structures). Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
      },
    },
    async ({ documentId }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const schemas = analyzer.getSchemas(toAnalyzerFormat(doc));
      return {
        content: [{ type: 'text', text: JSON.stringify(schemas, null, 2) }],
      };
    }
  );

  // Register tool: validate_structure
  server.registerTool(
    'validate_structure',
    {
      description: 'Perform basic validation of OpenAPI document structure (checks for required fields). Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
      },
    },
    async ({ documentId }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const validation = analyzer.validateBasicStructure(toAnalyzerFormat(doc));
      return {
        content: [{ type: 'text', text: JSON.stringify(validation, null, 2) }],
      };
    }
  );

  // Register tool: get_statistics
  server.registerTool(
    'get_statistics',
    {
      description: 'Get statistics about the API (operation count, methods distribution, schemas count, etc.). Requires a documentId from a previously uploaded document.',
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
      },
    },
    async ({ documentId }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      const stats = analyzer.getStatistics(toAnalyzerFormat(doc));
      return {
        content: [{ type: 'text', text: JSON.stringify(stats, null, 2) }],
      };
    }
  );

  // Register tool: extract_operations
  server.registerTool(
    'extract_operations',
    {
      description: `Purpose: Extract detailed operation metadata from an OpenAPI document with pagination and filtering. Returns comprehensive info per operation (summary, operationId, parameters, request body, responses, tags, deprecation). Supports OpenAPI 3.x and Swagger 2.0.

Use when:
- You need full operation details beyond what list_operations provides
- Paginating through a large API to evaluate operations in batches
- Filtering operations by method, tag, or deprecation status

Behavior:
- Paginated: page starts at 1, page_size defaults to ${defaultPageSize} (max 200)
- Filters (method, tag, deprecated) are applied before pagination
- Without filters, uses optimized built-in pagination; with filters, paginates filtered results

Returns:
- operations array with full metadata per operation
- Pagination envelope: page, page_size, total_pages, total_operations, has_next_page, has_previous_page`,
      inputSchema: {
        documentId: z.string().describe('The document ID returned from the upload endpoint'),
        page: z.number().optional().describe('Page number for pagination (starts at 1, default: 1)'),
        page_size: z.number().optional().describe(`Number of operations per page (default: ${defaultPageSize}, max: 200)`),
        method: z.string().optional().describe('Filter by HTTP method (GET, POST, PUT, DELETE, etc.)'),
        tag: z.string().optional().describe('Filter by tag'),
        deprecated: z.boolean().optional().describe('Filter by deprecation status (true for deprecated only, false for non-deprecated only)'),
      },
    },
    async ({ documentId, page, page_size, method, tag, deprecated }) => {
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          content: [{ type: 'text', text: `Error: Document ${documentId} not found` }],
          isError: true,
        };
      }

      try {
        // Validate and set defaults
        const pageNum = page || 1;
        const pageSize = Math.min(page_size || defaultPageSize, 200); // Cap at 200 for safety

        // Check if filtering is requested
        const hasFilters = method || tag || deprecated !== undefined;

        let result;
        if (hasFilters) {
          // Apply filters first, then paginate manually
          const filtered = extractor.extractOperationsFiltered(toAnalyzerFormat(doc), {
            method,
            tag,
            deprecated
          });

          // Manual pagination on filtered results
          const totalOperations = filtered.total_operations;
          const totalPages = Math.ceil(totalOperations / pageSize);
          const startIndex = (pageNum - 1) * pageSize;
          const endIndex = Math.min(startIndex + pageSize, totalOperations);

          if (pageNum < 1 || pageNum > totalPages) {
            return {
              content: [{ type: 'text', text: `Error: Invalid page number. Must be between 1 and ${totalPages}` }],
              isError: true,
            };
          }

          const paginatedOperations = filtered.operations.slice(startIndex, endIndex);

          result = {
            ...filtered,
            operations: paginatedOperations,
            page: pageNum,
            page_size: pageSize,
            total_pages: totalPages,
            has_next_page: pageNum < totalPages,
            has_previous_page: pageNum > 1
          };
        } else {
          // No filters, use built-in pagination
          result = extractor.extractOperationsPaginated(toAnalyzerFormat(doc), pageNum, pageSize);
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return {
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true,
        };
      }
    }
  );

  // Register tool: list_documents (NEW - datastore feature)
  server.registerTool(
    'list_documents',
    {
      description: 'List all stored OpenAPI documents with metadata (name, version, tags, organization, etc.). Supports pagination and sorting.',
      inputSchema: {
        limit: z.number().optional().describe(`Max results (default: ${defaultPageSize})`),
        offset: z.number().optional().describe('Pagination offset (default: 0)'),
        sortBy: z.enum(['name', 'uploadedAt', 'updatedAt']).optional().describe('Sort field (default: uploadedAt)'),
        sortOrder: z.enum(['asc', 'desc']).optional().describe('Sort order (default: desc)'),
      },
    },
    async ({ limit, offset, sortBy, sortOrder }) => {
      const documents = coordinator.listDocuments({
        limit: limit || defaultPageSize,
        offset: offset || 0,
        sortBy: sortBy || 'uploadedAt',
        sortOrder: sortOrder || 'desc',
      });
      
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            documents: documents.map(d => ({
              id: d.id,
              name: d.name,
              version: d.version,
              tags: d.tags,
              organization: d.organization,
              uploadedAt: d.uploadedAt,
              isLatest: d.isLatest,
              stats: d.stats,
            })),
            total: documents.length,
          }, null, 2)
        }],
      };
    }
  );

  // Register tool: search_datastore (NEW - datastore feature)
  server.registerTool(
    'search_datastore',
    {
      description: 'Search for OpenAPI documents by name, tags, organization, or version. Returns matching document metadata.',
      inputSchema: {
        name: z.string().optional().describe('API name (partial match, case-insensitive)'),
        tags: z.array(z.string()).optional().describe('Filter by tags (matches if any tag matches)'),
        organization: z.string().optional().describe('Filter by organization (partial match)'),
        version: z.string().optional().describe('Filter by version (exact match)'),
        isLatest: z.boolean().optional().describe('Only latest versions (default: all versions)'),
      },
    },
    async ({ name, tags, organization, version, isLatest }) => {
      const results = coordinator.searchDocuments({
        name,
        tags,
        organization,
        version,
        isLatest,
      });
      
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            results: results.map(d => ({
              id: d.id,
              name: d.name,
              version: d.version,
              tags: d.tags,
              organization: d.organization,
              description: d.description,
              isLatest: d.isLatest,
              uploadedAt: d.uploadedAt,
              stats: d.stats,
            })),
            total: results.length,
          }, null, 2)
        }],
      };
    }
  );

  // ============================================
  // Upload History Tools (Audit Trail)
  // ============================================

  // Register tool: get_upload_history
  server.registerTool(
    'get_upload_history',
    {
      description: 'Get complete upload history for a document (audit trail of all uploads). Shows who uploaded, when, from which source, and with what context.',
      inputSchema: {
        documentId: z.string().describe('The document ID'),
        limit: z.number().optional().describe(`Max results (default: ${defaultPageSize})`),
        offset: z.number().optional().describe('Pagination offset (default: 0)'),
      },
    },
    async ({ documentId, limit, offset }) => {
      try {
        const uploads = await coordinator.getUploadHistory(documentId);
        if (!uploads || uploads.length === 0) {
          return {
            content: [{ type: 'text', text: JSON.stringify({
              error: 'NotFound',
              message: `No upload history found for document ${documentId}. Document may not exist or have no recorded uploads.`
            }, null, 2) }],
            isError: true,
          };
        }

        const limitNum = limit || 50;
        const offsetNum = offset || 0;
        const paginated = uploads.slice(offsetNum, offsetNum + limitNum);
        
        const result = {
          documentId,
          totalUploads: uploads.length,
          showing: {
            offset: offsetNum,
            limit: limitNum,
            count: paginated.length,
          },
          uploads: paginated.map(u => ({
            uploadId: u.uploadId,
            uploadedAt: u.uploadedAt,  // Date when uploaded
            filename: u.filename,
            uploadedBy: u.uploadedBy,
            source: u.source,
            userContext: u.userContext,  // serialized JSON string
          })),
        };
        
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return {
          content: [{ type: 'text', text: JSON.stringify({
            error: 'InternalError',
            message: `Failed to retrieve upload history: ${message}`
          }, null, 2) }],
          isError: true,
        };
      }
    }
  );

  // Register tool: get_upload_details
  server.registerTool(
    'get_upload_details',
    {
      description: 'Get details of a specific upload event by uploadId. Returns metadata about who uploaded, from where, and any associated context.',
      inputSchema: {
        uploadId: z.string().describe('The upload ID from upload response or history'),
      },
    },
    async ({ uploadId }) => {
      try {
        const upload = await coordinator.getUpload(uploadId);
        if (!upload) {
          return {
            content: [{ type: 'text', text: JSON.stringify({
              error: 'NotFound',
              message: `Upload ${uploadId} not found. Verify the uploadId is correct.`
            }, null, 2) }],
            isError: true,
          };
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(upload, null, 2) }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return {
          content: [{ type: 'text', text: JSON.stringify({
            error: 'InternalError',
            message: `Failed to retrieve upload details: ${message}`
          }, null, 2) }],
          isError: true,
        };
      }
    }
  );

  // ============================================
  // Linting Orchestrator Tools
  // ============================================

  if (orchestratorClient && orchestratorClient.isEnabled()) {
    // Register tool: lint_document - Submit lint job
    server.registerTool(
      'lint_document',
      {
        description: `Purpose: Submit an OpenAPI document for asynchronous linting. Returns a job ID to poll with get_lint_status, then retrieve results with get_lint_results.

Use when:
- Linting a single document against a specific or default ruleset
- You need the job ID for status polling

Behavior:
- Asynchronous: returns immediately with a job ID; linting runs in background (30-60s for large docs)
- Cached: identical requests return the cached job ID unless options.forceRun=true
- Capacity: under high load, returns error "ServerAtCapacity" with retryAfter (seconds). Wait and resubmit.
- For bulk linting (>5 documents), prefer create_batch which manages concurrency and retries internally.

Returns:
- jobId, status, rulesetName, rulesetVersion on success
- ServerAtCapacity error with retryAfter, activeJobs, maxJobs under load`,
        inputSchema: {
          documentId: z.string().describe('The document ID from upload (UUID format)'),
          rulesetName: z.string().optional().describe('Ruleset to use (e.g., "oas-recommended", "custom-ruleset"). Omit for default.'),  
          rulesetVersion: z.string().optional().describe('Specific ruleset version (e.g., "1.0.0"). Defaults to latest.'),
          ruleOverrides: z.record(
            z.string(),
            z.enum(['off', 'error', 'warn', 'info', 'hint'])
          ).optional().describe(
            'Override rule severities or disable rules without modifying the ruleset. ' +
            'Keys are rule IDs, values are severity levels. ' +
            'Use "off" to exclude a rule entirely. Max 200 rules. ' +
            'Example: { "oas3-api-servers": "off", "operation-description": "warn" }'
          ),
          options: z.object({
            forceRun: z.boolean().optional().describe('Bypass cache and force a new lint run (default: false)'),
            failOnError: z.boolean().optional().describe('Whether to fail job on first error (default: false)'),
            severity: z.enum(['error', 'warn', 'info', 'hint']).optional().describe('Minimum severity to report (default: "hint")')
          }).optional().describe('Additional linting options'),
        },
      },
      async ({ documentId, rulesetName, rulesetVersion, ruleOverrides, options }) => {
        // Check if linting orchestrator is available
        if (!orchestratorClient!.isAvailable()) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'ServiceUnavailable',
                message: 'Linting orchestrator linting service is currently unavailable',
                details: 'The linting orchestrator is not reachable. It may be down, overloaded, or not started. Please try again later.'
              }, null, 2)
            }],
            isError: true,
          };
        }

        // Verify document exists
        const doc = await coordinator.getDocument(documentId);
        if (!doc) {
          return {
            content: [{ type: 'text', text: `Error: Document ${documentId} not found. Upload it first using the upload API.` }],
            isError: true,
          };
        }

        try {
          const result = await orchestratorClient!.submitLintJob({
            documentId,
            rulesetName,
            rulesetVersion,
            ruleOverrides,
            options
          });

          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                jobId: result.jobId,
                status: result.status,
                documentId: result.documentId,
                rulesetName: result.rulesetName,
                rulesetVersion: result.rulesetVersion,
                message: 'Lint job submitted successfully. Use get_lint_status to poll progress, then get_lint_results when completed.',
                estimatedDuration: '30-60 seconds'
              }, null, 2)
            }],
          };
        } catch (error: any) {
          // Specific handling for capacity/overload errors (HTTP 429)
          // See docs/CONCURRENCY.md Layer 4
          if (error instanceof OrchestratorCapacityError) {
            logger.warn('Linting orchestrator at capacity, rejecting lint job', {
              documentId,
              activeJobs: error.activeJobs,
              maxJobs: error.maxJobs,
              retryAfter: error.retryAfter
            });
            return {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  error: 'ServerAtCapacity',
                  message: `Linting orchestrator linting service is at capacity (${error.activeJobs}/${error.maxJobs} concurrent jobs). Please retry after ${error.retryAfter} seconds.`,
                  retryAfter: error.retryAfter,
                  activeJobs: error.activeJobs,
                  maxJobs: error.maxJobs,
                  guidance: 'The server is processing too many simultaneous lint requests. Wait for the suggested retryAfter period, then resubmit. For batch workloads, use the create_batch tool which manages concurrency internally.'
                }, null, 2)
              }],
              isError: true,
            };
          }

          logger.error('Failed to submit lint job', { error, documentId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to submit lint job',
                message: error.message || 'Unknown error',
                troubleshooting: [
                  `Check if orchestrator is running: curl ${process.env.ORCHESTRATOR_BASE_URL || 'http://localhost:3004'}/health`,
                  'Start orchestrator: npm run start+orchestrator  (or run spectifyd separately)',
                  'Check configuration: config.orchestrator.baseUrl'
                ]
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: get_lint_status - Check job progress
    server.registerTool(
      'get_lint_status',
      {
        description: `Purpose: Check the progress of a lint job submitted via lint_document.

Use when:
- Polling after lint_document returns a jobId
- Waiting for job completion before calling get_lint_results

Behavior:
- Returns current status: queued, running, completed, or failed
- Poll every 5-10 seconds for large documents
- Once status is "completed", call get_lint_results to retrieve findings

Returns:
- jobId, status, progress percentage, timestamps`,
        inputSchema: {
          jobId: z.string().describe('The job ID returned from lint_document'),
        },
      },
      async ({ jobId }) => {
        try {
          const status = await orchestratorClient.getJobStatus(jobId);
          return {
            content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
          };
        } catch (error: any) {
          logger.error('Failed to get job status', { error, jobId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to get job status',
                jobId,
                message: error.message || 'Unknown error',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: get_lint_results - Retrieve lint results
    server.registerTool(
      'get_lint_results',
      {
        description: `Purpose: Retrieve lint findings for a completed job. Final step in the lint workflow: lint_document → get_lint_status → get_lint_results.

IMPORTANT — Scalability workflow:
- For any job, start with format="stats" to see total counts and rule breakdown
- If totalIssues > 100, do NOT use format="full" — use browse_lint_results instead
- The "stats" format shows which rules produce the most issues and which paths are most affected

Formats:
- "stats": Aggregated statistics only — rule breakdown, severity counts, top paths (RECOMMENDED FIRST CALL)
- "summary": Job summary with counts only (no individual issues)
- "issues-only": All issues array (WARNING: can be very large for big documents)
- "full": Complete result including execution details (WARNING: can be very large)

Returns:
- Stats: jobId, status, summary, ruleBreakdown array, topPaths array
- Summary: jobId, status, aggregated counts
- Issues-only: jobId, issues array
- Full: Complete lint job result`,
        inputSchema: {
          jobId: z.string().describe('The job ID returned from lint_document'),
          format: z.enum(['full', 'summary', 'issues-only', 'stats']).optional().describe('Result format. Use "stats" first for large results. Default: "full".'),
        },
      },
      async ({ jobId, format }) => {
        try {
          if (format === 'stats') {
            // Use the dedicated stats endpoint
            const stats = await orchestratorClient.getJobStats(jobId);
            return {
              content: [{ type: 'text', text: JSON.stringify(stats, null, 2) }],
            };
          }

          const results = await orchestratorClient.getJobResults(jobId);
          
          // Format based on requested format
          let formattedResults;
          if (format === 'summary') {
            formattedResults = {
              jobId: results.jobId,
              status: results.status,
              summary: results.summary
            };
          } else if (format === 'issues-only') {
            formattedResults = {
              jobId: results.jobId,
              issues: results.issues
            };
          } else {
            formattedResults = results; // full format
          }

          return {
            content: [{ type: 'text', text: JSON.stringify(formattedResults, null, 2) }],
          };
        } catch (error: any) {
          logger.error('Failed to get lint results', { error, jobId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to get lint results',
                jobId,
                message: error.message || 'Job not found or not yet completed',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: browse_lint_results - Navigate lint results with pagination and filtering
    server.registerTool(
      'browse_lint_results',
      {
        description: `Purpose: Navigate and explore lint results page by page with filtering. Use after calling get_lint_results with format="stats" to understand the scope.

Use when:
- You need to drill down into specific categories of lint issues
- The total issue count is large (100+) and you want to explore in batches
- You want to focus on errors first, then warnings, or a specific rule

Workflow:
1. Call get_lint_results(format="stats") to see total counts and rule breakdown
2. Call browse_lint_results to page through specific subsets
3. Summarize findings after sampling representative pages

Filtering:
- severity: Focus on errors (0), warnings (1), info (2), or hints (3)
- rule: Focus on a specific rule ID (from the stats ruleBreakdown)
- pathPrefix: Focus on issues in a specific API path (dot-separated, e.g. "paths./pets")
- Filters can be combined (AND logic)

Pagination:
- page: 1-indexed page number (default: 1)
- pageSize: items per page (default: 50, max: 200)

Returns: Filtered issues array + pagination metadata + full job summary (always)`,
        inputSchema: {
          jobId: z.string().describe('The job ID returned from lint_document'),
          page: z.number().optional().describe('Page number, 1-indexed (default: 1)'),
          pageSize: z.number().optional().describe('Issues per page (default: 50, max: 200)'),
          severity: z.number().optional().describe('Filter by severity: 0=error, 1=warn, 2=info, 3=hint'),
          rule: z.string().optional().describe('Filter by rule ID (exact match from stats ruleBreakdown)'),
          pathPrefix: z.string().optional().describe('Filter issues whose path starts with this prefix (dot-separated, e.g. "paths./pets")'),
        },
      },
      async ({ jobId, page, pageSize, severity, rule, pathPrefix }) => {
        try {
          const pg = page || 1;
          const ps = Math.min(pageSize || 50, 200);
          const offset = (pg - 1) * ps;

          const result = await orchestratorClient.queryJobResults(jobId, {
            offset,
            limit: ps,
            severity,
            rule,
            pathPrefix,
          });

          // Transform pagination to page-based for LLM clarity
          const response: any = {
            jobId: result.jobId,
            documentId: result.documentId,
            rulesetName: result.rulesetName,
            issues: result.results,
            pagination: {
              page: pg,
              pageSize: ps,
              totalMatching: result.pagination?.totalMatching ?? result.results.length,
              totalPages: Math.ceil((result.pagination?.totalMatching ?? result.results.length) / ps),
              hasMore: result.pagination?.hasMore ?? false,
            },
            jobSummary: result.summary,
          };

          if (result.filters) {
            response.filters = result.filters;
          }
          if (result.truncated) {
            response.truncated = result.truncated;
            response.truncationInfo = result.truncationInfo;
          }

          return {
            content: [{ type: 'text', text: JSON.stringify(response, null, 2) }],
          };
        } catch (error: any) {
          logger.error('Failed to browse lint results', { error, jobId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to browse lint results',
                jobId,
                message: error.message || 'Job not found or not yet completed',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: list_rulesets - List available rulesets
    server.registerTool(
      'list_rulesets',
      {
        description: 'List all available rulesets that can be used for linting OpenAPI documents. Shows ruleset metadata including available versions.',
        inputSchema: {},
      },
      async () => {
        try {
          const rulesets = await orchestratorClient.listRulesets();
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                rulesets,
                total: rulesets.length
              }, null, 2)
            }],
          };
        } catch (error: any) {
          logger.error('Failed to list rulesets', { error });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to list rulesets',
                message: error.message || 'Unknown error',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: invalidate_lint_cache - Clear cached results
    server.registerTool(
      'invalidate_lint_cache',
      {
        description: 'Invalidate cached lint results for a document. Use this after updating a document to force re-linting.',
        inputSchema: {
          documentId: z.string().describe('The document ID to invalidate cache for'),
        },
      },
      async ({ documentId }) => {
        try {
          await orchestratorClient.invalidateCache(documentId);
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                success: true,
                documentId,
                message: 'Cache invalidated successfully'
              }, null, 2)
            }],
          };
        } catch (error: any) {
          logger.error('Failed to invalidate cache', { error, documentId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'Failed to invalidate cache',
                documentId,
                message: error.message || 'Unknown error',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );

    // Register tool: get_lint_reproduce - Generate Spectral CLI reproduction instructions
    server.registerTool(
      'get_lint_reproduce',
      {
        description: `Purpose: Generate Spectral CLI reproduction instructions for a completed lint job.

Returns step-by-step Markdown instructions to reproduce the lint results using only the native Spectral CLI (without the linting orchestrator). Useful for:
- Troubleshooting lint failures locally
- Sharing reproducible lint steps with team members
- Fixing OpenAPI documents before re-submitting to the linting orchestrator

Requires the job to be in a terminal state (completed, failed, timeout).
When rule overrides were applied, instructions include a Spectral override wrapper ruleset.

Workflow: lint_document → get_lint_status (wait for completion) → get_lint_reproduce`,
        inputSchema: {
          jobId: z.string().describe('The job ID from lint_document (must be in a terminal state: completed, failed, or timeout)'),
        },
      },
      async ({ jobId }) => {
        if (!orchestratorClient!.isAvailable()) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'ServiceUnavailable',
                message: 'Linting orchestrator linting service is currently unavailable',
              }, null, 2)
            }],
            isError: true,
          };
        }
        try {
          const markdown = await orchestratorClient!.getReproductionInstructions(jobId);
          return {
            content: [{ type: 'text', text: markdown }],
          };
        } catch (error: any) {
          logger.error('Failed to get reproduction instructions', { error, jobId });
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: error.statusCode === 404 ? 'NotFound' : 'Error',
                jobId,
                message: error.message || 'Failed to get reproduction instructions',
              }, null, 2)
            }],
            isError: true,
          };
        }
      }
    );
  }

  // ============================================
  // Batch Analysis Tools
  // ============================================

  if (batchManager) {
    // Register tool: create_batch
    server.registerTool(
      'create_batch',
      {
        description: `Purpose: Create and start a batch lint analysis across multiple OpenAPI documents. Resolves documents by explicit IDs or search filters. Returns a batchId for polling with get_batch_status / get_batch_results.

Use when:
- Linting more than 5 documents at once (prefer this over repeated lint_document calls)
- Linting all documents matching a filter (tags, organization, name, date range)

Behavior:
- Resolves documents: provide documentIds explicitly, OR use filter params (tags, organization, name, isLatest, uploadedAfter/Before)
- Manages concurrency and retries internally (handles orchestrator capacity limits)
- continueOnError=true (default): partial results available even if some documents fail
- In-memory only: batch state is lost on server restart. Re-submit if batchNotFound.

Returns:
- batchId, status, documentCount, progress on creation
- Use get_batch_status to poll, get_batch_results for findings`,
        inputSchema: {
          documentIds: z.array(z.string()).optional().describe('Explicit document IDs to lint. If omitted, uses filter parameters below.'),
          tags: z.array(z.string()).optional().describe('Filter documents by tags (matches if any tag matches)'),
          organization: z.string().optional().describe('Filter by organization (partial match)'),
          name: z.string().optional().describe('Filter by API name (partial match)'),
          isLatest: z.boolean().optional().describe('Only latest document versions (default: true when using filters)'),
          uploadedAfter: z.string().optional().describe('Only documents uploaded after this date (ISO 8601)'),
          uploadedBefore: z.string().optional().describe('Only documents uploaded before this date (ISO 8601)'),
          rulesetName: z.string().optional().describe('Ruleset to use for linting (e.g., "oas-recommended", "custom-ruleset"). Omit for default.'),
          rulesetNames: z.array(z.string()).optional().describe('Lint against multiple rulesets in one batch (e.g., ["oas-recommended", "custom-ruleset"]). Takes priority over rulesetName.'),
          rulesetVersion: z.string().optional().describe('Specific ruleset version. Defaults to latest.'),
          ruleOverridesByRuleset: z.record(
            z.string(),
            z.record(z.string(), z.enum(['off', 'error', 'warn', 'info', 'hint']))
          ).optional().describe(
            'Override rule severities per ruleset. Use "all" as key to apply to every ruleset. ' +
            'Per-ruleset entries take precedence over "all". Max 200 rules per ruleset. ' +
            'Example: { "all": { "info-contact": "off" }, "oas-recommended": { "info-contact": "warn" } }'
          ),
          lintOptions: z.object({
            forceRun: z.boolean().optional().describe('Bypass cache and force new lint run'),
            severity: z.enum(['error', 'warn', 'info', 'hint']).optional().describe('Minimum severity to report'),
          }).optional().describe('Additional linting options'),
          batchName: z.string().optional().describe('Human-readable name for this batch'),
          concurrency: z.number().optional().describe('Number of concurrent lint jobs (default: from config)'),
          continueOnError: z.boolean().optional().describe('Continue processing if individual documents fail (default: true)'),
        },
      },
      async (params) => {
        try {
          const result = await batchManager.createBatch(params);
          return {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          };
        } catch (error) {
          if (error instanceof BatchError) {
            return {
              content: [{ type: 'text', text: JSON.stringify(error.toJSON(), null, 2) }],
              isError: true,
            };
          }
          const message = error instanceof Error ? error.message : 'Unknown error';
          return {
            content: [{ type: 'text', text: JSON.stringify({ error: 'InternalError', message }, null, 2) }],
            isError: true,
          };
        }
      }
    );

    // Register tool: get_batch_status
    server.registerTool(
      'get_batch_status',
      {
        description: 'Get the current status and progress of a batch lint job. Poll this after create_batch. ⚠️ Batch state is in-memory only — if batchNotFound, re-submit with create_batch.',
        inputSchema: {
          batchId: z.string().describe('The batch ID returned from create_batch'),
          includeDocumentDetails: z.boolean().optional().describe('Include per-document status breakdown (default: false)'),
        },
      },
      async ({ batchId, includeDocumentDetails }) => {
        const result = batchManager.getBatchStatus(batchId, includeDocumentDetails);
        if (!result) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'batchNotFound',
                message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with create_batch.`,
              }, null, 2)
            }],
            isError: true,
          };
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }
    );

    // Register tool: get_batch_results
    server.registerTool(
      'get_batch_results',
      {
        description: `Purpose: Retrieve lint results for a completed or partially completed batch. Supports multiple output formats and per-document pagination.

Use when:
- get_batch_status shows progress or completion
- You need aggregated findings or per-document drill-down

Behavior:
- format="summary" (default): aggregated issue counts across all documents
- format="full": complete results for every document in one response
- format="per-document": paginated results (use page/pageSize), or filter to one document with documentId
- In-memory only: batch state is lost on server restart

Returns:
- Summary: batchId, aggregated counts by severity, per-document pass/fail
- Full: batchId + full lint results array
- Per-document: paginated document results with lint findings`,
        inputSchema: {
          batchId: z.string().describe('The batch ID returned from create_batch'),
          format: z.enum(['summary', 'full', 'per-document']).optional().describe('Result format: summary (default), full, or per-document with pagination'),
          documentId: z.string().optional().describe('Get results for a specific document within the batch'),
          page: z.number().optional().describe('Page number for per-document format (starts at 1, default: 1)'),
          pageSize: z.number().optional().describe('Results per page for per-document format (default: 20)'),
        },
      },
      async ({ batchId, format, documentId, page, pageSize }) => {
        const result = batchManager.getBatchResults(batchId, { format, documentId, page, pageSize });
        if (!result) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'batchNotFound',
                message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with create_batch.`,
              }, null, 2)
            }],
            isError: true,
          };
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }
    );

    // Register tool: list_batches
    server.registerTool(
      'list_batches',
      {
        description: 'List active and recent batch lint jobs. Returns batch metadata, status, and progress. ⚠️ Batch state is in-memory only — list is empty after server restart.',
        inputSchema: {
          status: z.enum(['created', 'running', 'completed', 'failed', 'cancelled', 'partial']).optional().describe('Filter by batch status'),
          limit: z.number().optional().describe('Max results (default: 20)'),
          offset: z.number().optional().describe('Pagination offset (default: 0)'),
        },
      },
      async ({ status, limit, offset }) => {
        const result = batchManager.listBatches({ status, limit, offset });
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }
    );

    // Register tool: cancel_batch
    server.registerTool(
      'cancel_batch',
      {
        description: 'Cancel a running batch lint job. Already-completed document results are preserved. ⚠️ Batch state is in-memory only.',
        inputSchema: {
          batchId: z.string().describe('The batch ID returned from create_batch'),
        },
      },
      async ({ batchId }) => {
        const result = batchManager.cancelBatch(batchId);
        if (!result) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                error: 'batchNotFound',
                message: `Batch ${batchId} not found. Batch state is ephemeral (in-memory only). If the server restarted, re-submit with create_batch.`,
              }, null, 2)
            }],
            isError: true,
          };
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }
    );
  }

  // ============================================
  // OpenAPI Diff Tools (oasdiff integration)
  // ============================================

  if (oasdiffClient) {
    // Register tool: compare_documents
    server.registerTool(
      'compare_documents',
      {
        description: `Purpose: Compare two revisions of an OpenAPI document and generate a changelog of all changes (additions, modifications, removals, deprecations) across endpoints, schemas, parameters, and security.

Use when:
- Comparing two uploaded documents (e.g., v1 vs v2 of the same API)
- Generating a human-readable changelog between API versions
- Reviewing what changed before or after an API update

Behavior:
- Uses oasdiff CLI (250+ change checks) to produce a structured diff
- Input: Two document IDs (base = older version, revision = newer version)
- Output format: markdown (readable summary), json (structured for programmatic use), or text (plain)
- Includes breaking and non-breaking changes at all severity levels
- Documents must already be uploaded (use get_upload_instructions if needed)${!oasdiffClient.isAvailable() ? '\n- NOTE: oasdiff is not installed. This tool will return installation instructions.' : ''}

Returns: Formatted changelog between the two documents`,
        inputSchema: {
          baseDocumentId: z.string().describe('The document ID of the base (older) document'),
          revisionDocumentId: z.string().describe('The document ID of the revision (newer) document'),
          format: z.enum(['markdown', 'json', 'text']).optional().describe('Output format (default: markdown)'),
        },
      },
      async ({ baseDocumentId, revisionDocumentId, format }) => {
        // If oasdiff is not installed, return install instructions
        if (!oasdiffClient!.isAvailable()) {
          return {
            content: [{ type: 'text', text: oasdiffClient!.getInstallInstructions() }],
          };
        }

        // Validate both documents exist
        try {
          const baseDoc = await coordinator.getDocument(baseDocumentId);
          if (!baseDoc) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'DocumentNotFound',
                message: `Base document ${baseDocumentId} not found. Upload it first using the HTTP upload API.`,
              }, null, 2) }],
              isError: true,
            };
          }

          const revisionDoc = await coordinator.getDocument(revisionDocumentId);
          if (!revisionDoc) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'DocumentNotFound',
                message: `Revision document ${revisionDocumentId} not found. Upload it first using the HTTP upload API.`,
              }, null, 2) }],
              isError: true,
            };
          }

          // Get file paths (zero-copy pattern)
          const basePath = coordinator.getDocumentPath(baseDocumentId);
          const revisionPath = coordinator.getDocumentPath(revisionDocumentId);

          // Run oasdiff changelog
          const result = await oasdiffClient!.changelog(basePath, revisionPath, {
            format: format as 'markdown' | 'json' | 'text' | undefined,
          });

          if (!result.success) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'OasdiffError',
                message: result.error || 'oasdiff comparison failed',
                exitCode: result.exitCode,
              }, null, 2) }],
              isError: true,
            };
          }

          // Run supplemental comparison for Swagger 2.0 documents only.
          // oasdiff has first-class OpenAPI 3.x support but its Swagger 2.0
          // internal conversion misses schema diffs, tags, and info metadata.
          const isSwagger2 = baseDoc.content?.swagger === '2.0' || revisionDoc.content?.swagger === '2.0';
          const suppChanges = isSwagger2 ? supplementalComparison(baseDoc.content, revisionDoc.content) : [];
          const suppOutput = formatSupplementalChanges(suppChanges, format || 'markdown');

          // Return the changelog output
          const oasdiffOutput = result.output.trim();
          // oasdiff markdown changelog returns just a header line when no changes exist
          // e.g., "# API Changelog 1.0.0 vs. 1.0.0" — detect this as "no changes"
          const isEmptyOasdiff = !oasdiffOutput ||
            (format !== 'json' && oasdiffOutput.split('\n').filter(line => line.trim() && !line.startsWith('# ')).length === 0) ||
            (format === 'json' && (oasdiffOutput === '[]' || oasdiffOutput === 'null' || oasdiffOutput === '{}'));

          // Both empty = no changes at all
          if (isEmptyOasdiff && suppChanges.length === 0) {
            return {
              content: [{ type: 'text', text: format === 'json'
                ? JSON.stringify({ changes: [], message: 'No changes detected between the two documents' }, null, 2)
                : 'No changes detected between the two documents.' }],
            };
          }

          // Merge oasdiff and supplemental output
          if (format === 'json') {
            // For JSON, produce a combined structure
            let oasdiffChanges: any[] = [];
            if (!isEmptyOasdiff) {
              try {
                const parsed = JSON.parse(oasdiffOutput);
                oasdiffChanges = Array.isArray(parsed) ? parsed : [];
              } catch {
                oasdiffChanges = [];
              }
            }
            const combined = {
              oasdiff: oasdiffChanges,
              supplemental: suppChanges,
              summary: {
                oasdiffChangeCount: oasdiffChanges.length,
                supplementalChangeCount: suppChanges.length,
                totalChangeCount: oasdiffChanges.length + suppChanges.length,
              },
            };
            return {
              content: [{ type: 'text', text: JSON.stringify(combined, null, 2) }],
            };
          }

          // For markdown/text, append supplemental section
          const output = isEmptyOasdiff ? '' : oasdiffOutput;
          return {
            content: [{ type: 'text', text: (output + suppOutput).trim() }],
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          return {
            content: [{ type: 'text', text: JSON.stringify({
              error: 'InternalError',
              message: `Failed to compare documents: ${message}`,
            }, null, 2) }],
            isError: true,
          };
        }
      }
    );

    // Register tool: detect_breaking_changes
    server.registerTool(
      'detect_breaking_changes',
      {
        description: `Purpose: Detect breaking changes between two revisions of an OpenAPI document. Returns only backward-incompatible changes that would break existing API consumers.

Use when:
- Checking if a new API version introduces breaking changes
- Validating backward compatibility before release
- CI/CD gatekeeping for API contract changes

Behavior:
- Uses oasdiff's catalog of 250+ breaking change checks
- Checks for: removed endpoints, required new parameters, response schema changes, authentication changes, type narrowing, enum value removal, and many more
- Each change is classified with an ID, severity level (ERR or WARN), and description
- Input: Two document IDs (base = older version, revision = newer version)
- Output format: json (structured list of breaking changes, default), markdown (readable), or text
- failOn option: Set to 'ERR' for errors only or 'WARN' to include warnings${!oasdiffClient.isAvailable() ? '\n- NOTE: oasdiff is not installed. This tool will return installation instructions.' : ''}

Returns: List of breaking changes with IDs, severities, and descriptions. Empty list = backward compatible.`,
        inputSchema: {
          baseDocumentId: z.string().describe('The document ID of the base (older) document'),
          revisionDocumentId: z.string().describe('The document ID of the revision (newer) document'),
          format: z.enum(['markdown', 'json', 'text']).optional().describe('Output format (default: json)'),
          failOn: z.enum(['ERR', 'WARN']).optional().describe('Severity level to consider as "breaking" (default: ERR). WARN includes warnings too.'),
        },
      },
      async ({ baseDocumentId, revisionDocumentId, format, failOn }) => {
        // If oasdiff is not installed, return install instructions
        if (!oasdiffClient!.isAvailable()) {
          return {
            content: [{ type: 'text', text: oasdiffClient!.getInstallInstructions() }],
          };
        }

        // Validate both documents exist
        try {
          const baseDoc = await coordinator.getDocument(baseDocumentId);
          if (!baseDoc) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'DocumentNotFound',
                message: `Base document ${baseDocumentId} not found. Upload it first using the HTTP upload API.`,
              }, null, 2) }],
              isError: true,
            };
          }

          const revisionDoc = await coordinator.getDocument(revisionDocumentId);
          if (!revisionDoc) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'DocumentNotFound',
                message: `Revision document ${revisionDocumentId} not found. Upload it first using the HTTP upload API.`,
              }, null, 2) }],
              isError: true,
            };
          }

          // Get file paths (zero-copy pattern)
          const basePath = coordinator.getDocumentPath(baseDocumentId);
          const revisionPath = coordinator.getDocumentPath(revisionDocumentId);

          // Run oasdiff breaking
          const result = await oasdiffClient!.breaking(basePath, revisionPath, {
            format: format as 'markdown' | 'json' | 'text' | undefined,
            failOn: failOn as 'ERR' | 'WARN' | undefined,
          });

          if (!result.success) {
            return {
              content: [{ type: 'text', text: JSON.stringify({
                error: 'OasdiffError',
                message: result.error || 'oasdiff breaking change detection failed',
                exitCode: result.exitCode,
              }, null, 2) }],
              isError: true,
            };
          }

          // Build response with breaking change verdict
          const output = result.output.trim();
          const effectiveFormat = format ?? 'json';

          if (!result.hasBreakingChanges) {
            if (effectiveFormat === 'json') {
              return {
                content: [{ type: 'text', text: JSON.stringify({
                  breakingChanges: false,
                  message: 'No breaking changes detected. The revision is backward-compatible.',
                  changes: [],
                }, null, 2) }],
              };
            }
            return {
              content: [{ type: 'text', text: 'No breaking changes detected. The revision is backward-compatible.' }],
            };
          }

          // Breaking changes found
          if (effectiveFormat === 'json') {
            // Parse oasdiff JSON output and wrap with our metadata
            try {
              const changes = JSON.parse(output);
              return {
                content: [{ type: 'text', text: JSON.stringify({
                  breakingChanges: true,
                  message: `${Array.isArray(changes) ? changes.length : 'Multiple'} breaking change(s) detected`,
                  changes,
                }, null, 2) }],
              };
            } catch {
              // If JSON parsing fails, return raw output
              return {
                content: [{ type: 'text', text: output }],
              };
            }
          }

          return {
            content: [{ type: 'text', text: output }],
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          return {
            content: [{ type: 'text', text: JSON.stringify({
              error: 'InternalError',
              message: `Failed to detect breaking changes: ${message}`,
            }, null, 2) }],
            isError: true,
          };
        }
      }
    );
  }

  // ============================================
  // Resources
  // ============================================

  // Register resource: documents list
  server.registerResource(
    'documents',
    'documents://list',
    {
      description: 'List all uploaded OpenAPI documents',
      mimeType: 'application/json',
    },
    async () => {
      const documents = coordinator.listDocuments();
      return {
        contents: [
          {
            uri: 'documents://list',
            mimeType: 'application/json',
            text: JSON.stringify(documents, null, 2),
          },
        ],
      };
    }
  );

  // Register resource: document info template
  // Note: list() returns empty array - individual documents are not exposed as separate resources.
  // Clients can discover documents via 'documents://list' resource or 'list_documents' tool,
  // then access specific documents using the template: openapi://{documentId}
  server.registerResource(
    'document',
    new ResourceTemplate('openapi://{documentId}', {
      list: async () => {
        // Return empty - use 'documents://list' resource or 'list_documents' tool instead
        return { resources: [] };
      },
    }),
    {
      description: 'Get detailed information about a specific document',
      mimeType: 'application/json',
    },
    async (uri: URL, variables: Variables) => {
      const docIdRaw = variables.documentId;
      const documentId = Array.isArray(docIdRaw) ? docIdRaw[0] : docIdRaw;
      const doc = await coordinator.getDocument(documentId);
      if (!doc) {
        return {
          contents: [
            {
              uri: uri.toString(),
              mimeType: 'application/json',
              text: JSON.stringify({ error: `Document ${documentId} not found` }, null, 2),
            },
          ],
        };
      }

      // Create compatible document structure for analyzer (which expects old format)
      const analyzerDoc = {
        id: doc.id,
        content: doc.content,
        filename: doc.metadata.filename,
        uploadedAt: new Date(doc.metadata.uploadedAt),
        size: doc.metadata.size,
        format: doc.metadata.format,
      };
      
      const info = analyzer.getDocumentInfo(analyzerDoc);
      const stats = analyzer.getStatistics(analyzerDoc);
      return {
        contents: [
          {
            uri: uri.toString(),
            mimeType: 'application/json',
            text: JSON.stringify({ info, stats, uploaded: doc.metadata.uploadedAt }, null, 2),
          },
        ],
      };
    }
  );

  // Ensure capabilities advertise static lists to match actual runtime behaviour.
  server.server.registerCapabilities({
    tools: {
      listChanged: false  // No notifications when tool list changes
    },
    resources: {
      listChanged: false  // No notifications when resource list changes
    },
    prompts: {
      listChanged: false  // No notifications when prompt list changes
    }
  });

  return server;
}

/**
 * Creates a StreamableHTTP MCP server using SDK best practices
 * Uses McpServer class with registerTool() and registerResource()
 */
export async function createStreamableHTTPMCPServer(
  coordinator: DocumentCoordinator,
  analyzer: OpenAPIAnalyzer,
  extractor: OpenAPIExtractor,
  defaultPageSize: number,
  port: number = 3001,
  orchestratorClient?: OrchestratorClient,
  batchManager?: BatchManager,
  oasdiffClient?: OasdiffClient
) {
  const logger = getLogger('mcp.....');
  
  const fastify = Fastify({
    logger: false, // Disable Fastify's built-in logger, use our custom logger
    keepAliveTimeout: 60000,
  });

  // Enable CORS
  await fastify.register(cors, {
    origin: true,
    credentials: true,
  });

  // StreamableHTTP endpoint following SDK stateless pattern
  // Creates a new server instance for each request
  fastify.all('/mcp', async (request, reply) => {
    // Log full HTTP payload for POST/PUT/PATCH, basic for GET/DELETE
    const method = request.method;
    const url = request.url;
    let logPayload = undefined;
    if (["POST", "PUT", "PATCH"].includes(method)) {
      // Try to pretty-print JSON or object body
      let parsedBody = request.body;
      if (typeof parsedBody === 'string') {
        try {
          parsedBody = JSON.parse(parsedBody);
        } catch {}
      }
      logPayload = parsedBody;
      logger.debug(`HTTP ${method} ${url} - Request received`, logPayload);
    } else {
      // For GET/DELETE, log query params and key headers
      const queryParams = request.query;
      const headers = {
        'content-type': request.headers['content-type'],
        'accept': request.headers['accept'],
        'mcp-session-id': request.headers['mcp-session-id'],
        'user-agent': request.headers['user-agent'],
      };
      logger.debug(`HTTP ${method} ${url} - Request received`, {
        query: Object.keys(queryParams as object).length > 0 ? queryParams : undefined,
        headers: Object.fromEntries(Object.entries(headers).filter(([_, v]) => v !== undefined)),
      });
    }

    // Prevent Fastify from sending a response automatically
    // The transport will handle the response directly
    reply.hijack();

    try {
      // Create a new server instance for this request (stateless mode)
      const server = createMcpServerInstance(coordinator, analyzer, extractor, defaultPageSize, orchestratorClient, batchManager, oasdiffClient);

      // Create a new transport for each request
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      // Clean up when response closes
      reply.raw.on('close', () => {
        logger.debug('MCP connection closed');
        transport.close();
        server.close();
      });

      // Connect server to transport
      await server.connect(transport);

      // Handle the request - this will write directly to reply.raw
      await transport.handleRequest(request.raw, reply.raw, request.body);
      logger.debug('MCP request handled successfully');

    } catch (error) {
      logger.error('[MCP] Error handling request:', error);
      // Try to send error response if headers not sent
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'Content-Type': 'application/json' });
        reply.raw.end(JSON.stringify({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal server error',
          },
          id: null,
        }));
      }
    }
  });

  // Health check — MCP perspective (AI agents / MCP clients)
  // Reports: capabilities (tools, prompts, resources), runtime availability, tool inventory
  // For full configuration and storage metrics see the REST API health endpoint.
  fastify.get('/health', async () => {
    logger.debug('Health check requested');

    // ── Linting orchestrator runtime status (agents need to know what's working) ──
    interface OrchestratorStatus {
      status: 'available' | 'unavailable' | 'disabled';
      responseTime?: number;
      lastChecked?: string;
      error?: string;
      tools: string[];
    }

    const orchestratorStatus: OrchestratorStatus = {
      status: 'disabled',
      tools: [],
    };

    const orchestratorTools = [
      'lint_document', 'get_lint_status', 'get_lint_results',
      'browse_lint_results', 'list_rulesets', 'invalidate_lint_cache',
      'get_lint_reproduce',
    ];

    if (orchestratorClient && orchestratorClient.isEnabled()) {
      const startTime = Date.now();
      try {
        const health = await orchestratorClient.healthCheck();
        orchestratorStatus.status = health.available ? 'available' : 'unavailable';
        orchestratorStatus.responseTime = Date.now() - startTime;
        orchestratorStatus.lastChecked = new Date().toISOString();
        if (!health.available) {
          orchestratorStatus.error = 'Service unreachable';
        }
      } catch (error) {
        orchestratorStatus.status = 'unavailable';
        orchestratorStatus.responseTime = Date.now() - startTime;
        orchestratorStatus.lastChecked = new Date().toISOString();
        orchestratorStatus.error = error instanceof Error ? error.message : 'Health check failed';
      }
      orchestratorStatus.tools = orchestratorTools;
    }

    // ── Batch runtime status ──
    interface BatchStatus {
      status: 'enabled' | 'disabled';
      tools: string[];
    }

    const batchStatus: BatchStatus = {
      status: 'disabled',
      tools: [],
    };

    const batchTools = [
      'create_batch', 'get_batch_status', 'get_batch_results',
      'list_batches', 'cancel_batch',
    ];

    if (batchManager) {
      batchStatus.status = 'enabled';
      batchStatus.tools = batchTools;
    }

    // ── oasdiff runtime status ──
    interface OasdiffStatus {
      status: 'available' | 'unavailable';
      version?: string;
      tools: string[];
    }

    const oasdiffStatus: OasdiffStatus = {
      status: 'unavailable',
      tools: [],
    };

    const oasdiffToolsList = [
      'compare_documents', 'detect_breaking_changes',
    ];

    if (oasdiffClient && oasdiffClient.isAvailable()) {
      oasdiffStatus.status = 'available';
      oasdiffStatus.version = oasdiffClient.getVersion() || undefined;
      oasdiffStatus.tools = oasdiffToolsList;
    } else if (oasdiffClient) {
      // Registered but not available (tools return install instructions)
      oasdiffStatus.tools = oasdiffToolsList;
    }

    // ── Tool inventory ──
    const baseTools = [
      'get_upload_instructions', 'get_document_info',
      'list_operations', 'search_operations', 'extract_operations',
      'get_schemas', 'get_security_schemes', 'get_statistics',
      'validate_structure',
      'list_documents', 'search_datastore',
      'get_upload_history', 'get_upload_details',
    ];

    const availableTools = [
      ...baseTools,
      ...(orchestratorStatus.status !== 'disabled' ? orchestratorTools : []),
      ...(batchStatus.status === 'enabled' ? batchTools : []),
      ...(oasdiffClient ? oasdiffToolsList : []),
    ];

    return {
      status: 'ok',
      service: 'openapi-mcp-analyzer',
      version: VERSION,
      transport: 'streamable-http',
      mode: 'stateless',
      capabilities: {
        tools: availableTools.length,
        toolBreakdown: {
          base: baseTools.length,
          spectify: orchestratorStatus.status !== 'disabled' ? orchestratorTools.length : 0,
          batch: batchStatus.status === 'enabled' ? batchTools.length : 0,
          oasdiff: oasdiffClient ? oasdiffToolsList.length : 0,
        },
        toolList: availableTools,
        prompts: 1,
        resources: 2,
      },
      documents: coordinator.listDocuments().length,
      integrations: {
        spectify: orchestratorStatus,
        batch: batchStatus,
        oasdiff: oasdiffStatus,
      },
    };
  });

  await fastify.listen({ port, host: '0.0.0.0' });
  logger.debug(`MCP server bound to port ${port}`);
  
  return { fastify };
}
