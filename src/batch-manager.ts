// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Batch Analysis Manager
 * 
 * Orchestrates batch linting of multiple OpenAPI documents.
 * State is held in-memory only — lost on server restart (by design).
 * 
 * MCP clients must handle 'batchNotFound' errors by re-submitting.
 * 
 * @module batch-manager
 */

import { DocumentCoordinator } from '@cisco-open/linting-document-store';
import { OrchestratorClient, LintJobResult, OrchestratorCapacityError, RuleOverrides } from './orchestrator-client.js';
import { CallbackReceiver, CallbackCancelledError } from './callback-receiver.js';
import { getLogger } from './logger.js';
import { randomUUID } from 'crypto';

const logger = getLogger('batch...');

// ============================================
// Type Definitions
// ============================================

export interface BatchConfig {
  enabled: boolean;
  maxDocumentsPerBatch: number;
  maxConcurrency: number;
  defaultConcurrency: number;
  resultRetention: number;        // ms
  maxActiveBatches: number;
  lintPollInterval: number;       // ms
  lintPollTimeout: number;        // ms
  callbackGracePeriod: number;    // ms - how long to wait for callback before falling back to polling
}

export type BatchStatus = 'created' | 'running' | 'completed' | 'failed' | 'cancelled' | 'partial';

export interface DocumentTaskStatus {
  documentId: string;
  documentName: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  jobId?: string;
  error?: string;
}

export interface DocumentResult {
  documentId: string;
  documentName: string;
  status: 'success' | 'failed';
  lint?: LintJobResult;
  /** Results per ruleset when linting across multiple rulesets */
  lintResults?: LintJobResult[];
  error?: string;
}

export interface BatchProgress {
  totalDocuments: number;
  completedDocuments: number;
  failedDocuments: number;
  runningDocuments: number;
  pendingDocuments: number;
  percentage: number;
  estimatedTimeRemaining?: number;
}

export interface LintSummary {
  totalIssues: number;
  errors: number;
  warnings: number;
  info: number;
  hints: number;
  topIssues: Array<{
    code: string;
    message: string;
    severity: string;
    count: number;
  }>;
  passRate: number;
}

export interface BatchSummaryResult {
  totalDocuments: number;
  successfulDocuments: number;
  failedDocuments: number;
  lint: LintSummary;
}

export interface BatchResults {
  summary: BatchSummaryResult;
  documents: DocumentResult[];
}

export type RuleOverridesByRuleset = Record<string, RuleOverrides>;

interface Batch {
  batchId: string;
  name?: string;
  status: BatchStatus;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;

  // What to lint
  documentIds: string[];
  documentNames: Map<string, string>;  // id → name for display
  rulesetName?: string;
  rulesetVersion?: string;
  /** Normalized list of rulesets to lint against (always populated internally) */
  rulesetNames: string[];
  lintOptions?: {
    forceRun?: boolean;
    severity?: 'error' | 'warn' | 'info' | 'hint';
  };
  /** Per-ruleset rule overrides. "all" key applies to every ruleset. */
  ruleOverridesByRuleset?: RuleOverridesByRuleset;

  // Execution config
  concurrency: number;
  continueOnError: boolean;
  cancelled: boolean;

  // Per-document state
  documentStatuses: Map<string, DocumentTaskStatus>;

  // Results (populated as lint jobs complete)
  results: Map<string, DocumentResult>;

  // Cleanup timer
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

export interface CreateBatchRequest {
  // Document selection
  documentIds?: string[];
  tags?: string[];
  organization?: string;
  name?: string;
  isLatest?: boolean;
  uploadedAfter?: string;
  uploadedBefore?: string;

  // Lint config
  rulesetName?: string;
  /** Lint against multiple rulesets in one batch (takes priority over rulesetName) */
  rulesetNames?: string[];
  rulesetVersion?: string;
  lintOptions?: {
    forceRun?: boolean;
    severity?: 'error' | 'warn' | 'info' | 'hint';
  };
  /** Per-ruleset rule overrides. Use "all" key for defaults, per-ruleset keys override "all". */
  ruleOverridesByRuleset?: RuleOverridesByRuleset;

  // Options
  batchName?: string;
  concurrency?: number;
  continueOnError?: boolean;
}

export interface CreateBatchResponse {
  batchId: string;
  status: string;
  documentCount: number;
  estimatedDuration: string;
  message: string;
  note: string;
}

export interface BatchStatusResponse {
  batchId: string;
  batchName?: string;
  status: BatchStatus;
  progress: BatchProgress;
  documents?: DocumentTaskStatus[];
}

export interface ListBatchesItem {
  batchId: string;
  batchName?: string;
  status: BatchStatus;
  createdAt: string;
  completedAt?: string;
  documentCount: number;
  rulesetName?: string;
  rulesetNames?: string[];
  progress: { percentage: number };
}

export interface CancelBatchResponse {
  batchId: string;
  status: string;
  completedDocuments: number;
  cancelledDocuments: number;
  message: string;
}

// ============================================
// Helper Functions
// ============================================

/**
 * Resolve rule overrides for a specific ruleset.
 * Merges the "all" defaults with per-ruleset entries (per-ruleset wins).
 */
function resolveOverridesForRuleset(
  byRuleset: RuleOverridesByRuleset | undefined,
  rulesetName: string | undefined
): RuleOverrides | undefined {
  if (!byRuleset) return undefined;
  const allOverrides = byRuleset['all'];
  const rulesetOverrides = rulesetName ? byRuleset[rulesetName] : undefined;
  if (!allOverrides && !rulesetOverrides) return undefined;
  const merged = { ...allOverrides, ...rulesetOverrides };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

// ============================================
// BatchManager Class
// ============================================

export class BatchManager {
  private batches: Map<string, Batch> = new Map();
  private coordinator: DocumentCoordinator;
  private orchestratorClient: OrchestratorClient;
  private config: BatchConfig;
  private callbackReceiver?: CallbackReceiver;
  private callbackBaseUrl?: string;

  constructor(
    coordinator: DocumentCoordinator,
    orchestratorClient: OrchestratorClient,
    config: BatchConfig,
    callbackReceiver?: CallbackReceiver,
    callbackBaseUrl?: string,
  ) {
    this.coordinator = coordinator;
    this.orchestratorClient = orchestratorClient;
    this.config = config;
    this.callbackReceiver = callbackReceiver;
    this.callbackBaseUrl = callbackBaseUrl;

    logger.info('BatchManager initialized', {
      maxDocuments: config.maxDocumentsPerBatch,
      maxConcurrency: config.maxConcurrency,
      defaultConcurrency: config.defaultConcurrency,
      maxActiveBatches: config.maxActiveBatches,
      resultRetention: `${config.resultRetention / 1000}s`,
      callbackEnabled: !!(callbackReceiver && callbackBaseUrl),
      callbackGracePeriod: `${config.callbackGracePeriod / 1000}s`,
    });
  }

  // ============================================
  // Public API
  // ============================================

  /**
   * Create and start a batch lint job.
   */
  async createBatch(request: CreateBatchRequest): Promise<CreateBatchResponse> {
    // Check linting orchestrator availability
    if (!this.orchestratorClient.isAvailable()) {
      throw new BatchError(
        'Linting orchestrator is currently unavailable. Batch lint requires the linting orchestrator.',
        'ServiceUnavailable'
      );
    }

    // Check active batch limit
    const activeBatches = this.getActiveBatchCount();
    if (activeBatches >= this.config.maxActiveBatches) {
      throw new BatchError(
        `Maximum active batches reached (${this.config.maxActiveBatches}). Wait for running batches to complete or cancel them.`,
        'LimitExceeded'
      );
    }

    // Resolve document selection → concrete IDs
    const { documentIds, documentNames } = await this.resolveDocuments(request);

    if (documentIds.length === 0) {
      throw new BatchError(
        'No documents matched the selection criteria. Upload documents first or adjust filters.',
        'NoDocuments'
      );
    }

    if (documentIds.length > this.config.maxDocumentsPerBatch) {
      throw new BatchError(
        `Too many documents (${documentIds.length}). Maximum is ${this.config.maxDocumentsPerBatch} per batch.`,
        'LimitExceeded'
      );
    }

    // Create batch
    const batchId = randomUUID();
    const concurrency = Math.min(
      request.concurrency ?? this.config.defaultConcurrency,
      this.config.maxConcurrency
    );

    const documentStatuses = new Map<string, DocumentTaskStatus>();
    for (const docId of documentIds) {
      documentStatuses.set(docId, {
        documentId: docId,
        documentName: documentNames.get(docId) || docId,
        status: 'pending',
      });
    }

    const batch: Batch = {
      batchId,
      name: request.batchName,
      status: 'running',
      createdAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      documentIds,
      documentNames,
      rulesetName: request.rulesetName,
      rulesetVersion: request.rulesetVersion,
      // Normalize rulesets: rulesetNames takes priority, then wrap rulesetName, then empty (default)
      rulesetNames: request.rulesetNames && request.rulesetNames.length > 0
        ? request.rulesetNames
        : request.rulesetName
          ? [request.rulesetName]
          : [],
      lintOptions: request.lintOptions,
      ruleOverridesByRuleset: request.ruleOverridesByRuleset,
      concurrency,
      continueOnError: request.continueOnError ?? true,
      cancelled: false,
      documentStatuses,
      results: new Map(),
    };

    this.batches.set(batchId, batch);

    // Start execution in background (non-blocking)
    this.executeBatch(batch).catch(error => {
      logger.error(`Batch ${batchId} execution failed unexpectedly`, { error });
      batch.status = 'failed';
      batch.completedAt = new Date().toISOString();
    });

    const rulesetCount = Math.max(batch.rulesetNames.length, 1);
    const estimatedSeconds = Math.ceil((documentIds.length * rulesetCount / concurrency) * 60);
    const estimatedDuration = estimatedSeconds > 120
      ? `~${Math.ceil(estimatedSeconds / 60)} minutes`
      : `~${estimatedSeconds} seconds`;

    const rulesetLabel = batch.rulesetNames.length > 0
      ? batch.rulesetNames.join(', ')
      : 'default';

    logger.info(`Batch created: ${batchId}`, {
      name: request.batchName,
      documents: documentIds.length,
      concurrency,
      rulesets: rulesetLabel,
    });

    return {
      batchId,
      status: 'running',
      documentCount: documentIds.length,
      estimatedDuration,
      message: `Batch lint started for ${documentIds.length} documents × ${rulesetCount} ruleset(s) with concurrency ${concurrency}.`,
      note: 'Batch state is in-memory only. If the server restarts, re-submit the batch.',
    };
  }

  /**
   * Get batch status and progress.
   */
  getBatchStatus(batchId: string, includeDocumentDetails: boolean = false): BatchStatusResponse | null {
    const batch = this.batches.get(batchId);
    if (!batch) return null;

    const progress = this.computeProgress(batch);
    const response: BatchStatusResponse = {
      batchId: batch.batchId,
      batchName: batch.name,
      status: batch.status,
      progress,
    };

    if (includeDocumentDetails) {
      response.documents = Array.from(batch.documentStatuses.values());
    }

    return response;
  }

  /**
   * Get batch results (summary, full, or per-document).
   */
  getBatchResults(
    batchId: string,
    options: {
      format?: 'summary' | 'full' | 'per-document';
      documentId?: string;
      page?: number;
      pageSize?: number;
    } = {}
  ): BatchResults | null {
    const batch = this.batches.get(batchId);
    if (!batch) return null;

    const format = options.format || 'summary';
    const allResults = Array.from(batch.results.values());

    // If specific document requested
    if (options.documentId) {
      const docResult = batch.results.get(options.documentId);
      return {
        summary: this.aggregateResults(allResults),
        documents: docResult ? [docResult] : [],
      };
    }

    const summary = this.aggregateResults(allResults);

    if (format === 'summary') {
      return { summary, documents: [] };
    }

    if (format === 'per-document') {
      const page = options.page || 1;
      const pageSize = options.pageSize || 20;
      const start = (page - 1) * pageSize;
      const paginatedDocs = allResults.slice(start, start + pageSize);
      return { summary, documents: paginatedDocs };
    }

    // 'full' — return everything
    return { summary, documents: allResults };
  }

  /**
   * List active and recent batches.
   */
  listBatches(filter?: { status?: BatchStatus; limit?: number; offset?: number }): {
    batches: ListBatchesItem[];
    total: number;
  } {
    let items = Array.from(this.batches.values());

    // Filter by status
    if (filter?.status) {
      items = items.filter(b => b.status === filter.status);
    }

    // Sort by createdAt descending
    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const total = items.length;
    const offset = filter?.offset || 0;
    const limit = filter?.limit || 20;
    const paginated = items.slice(offset, offset + limit);

    return {
      batches: paginated.map(b => ({
        batchId: b.batchId,
        batchName: b.name,
        status: b.status,
        createdAt: b.createdAt,
        completedAt: b.completedAt,
        documentCount: b.documentIds.length,
        rulesetName: b.rulesetName,
        rulesetNames: b.rulesetNames.length > 0 ? b.rulesetNames : undefined,
        progress: { percentage: this.computeProgress(b).percentage },
      })),
      total,
    };
  }

  /**
   * Cancel a running batch. Completed work is preserved.
   */
  cancelBatch(batchId: string): CancelBatchResponse | null {
    const batch = this.batches.get(batchId);
    if (!batch) return null;

    if (batch.status !== 'running') {
      return {
        batchId,
        status: batch.status,
        completedDocuments: batch.results.size,
        cancelledDocuments: 0,
        message: `Batch is already ${batch.status}, cannot cancel.`,
      };
    }

    batch.cancelled = true;
    batch.status = 'cancelled';
    batch.completedAt = new Date().toISOString();

    const completed = Array.from(batch.documentStatuses.values()).filter(
      d => d.status === 'completed'
    ).length;
    const cancelled = Array.from(batch.documentStatuses.values()).filter(
      d => d.status === 'pending' || d.status === 'running'
    ).length;

    // Mark pending docs as cancelled (via failed status)
    for (const [, docStatus] of batch.documentStatuses) {
      if (docStatus.status === 'pending') {
        docStatus.status = 'failed';
        docStatus.error = 'Batch cancelled';
      }
    }

    logger.info(`Batch cancelled: ${batchId}`, { completed, cancelled });

    return {
      batchId,
      status: 'cancelled',
      completedDocuments: completed,
      cancelledDocuments: cancelled,
      message: `Batch cancelled. ${completed} documents completed, ${cancelled} cancelled.`,
    };
  }

  // ============================================
  // Private: Document Resolution
  // ============================================

  private async resolveDocuments(request: CreateBatchRequest): Promise<{
    documentIds: string[];
    documentNames: Map<string, string>;
  }> {
    // If explicit IDs provided, use them directly
    if (request.documentIds && request.documentIds.length > 0) {
      const names = new Map<string, string>();
      for (const id of request.documentIds) {
        const doc = await this.coordinator.getDocument(id);
        if (doc) {
          names.set(id, doc.metadata?.name || doc.metadata?.filename || id);
        }
      }
      // Only include IDs that actually exist
      const validIds = request.documentIds.filter(id => names.has(id));
      return { documentIds: validIds, documentNames: names };
    }

    // Otherwise, search using filters
    const searchResults = this.coordinator.searchDocuments({
      name: request.name,
      tags: request.tags,
      organization: request.organization,
      isLatest: request.isLatest ?? true,
    });

    // Apply time filters if provided
    let filtered = searchResults;
    if (request.uploadedAfter) {
      const afterTime = new Date(request.uploadedAfter).getTime();
      filtered = filtered.filter(d => new Date(d.uploadedAt).getTime() >= afterTime);
    }
    if (request.uploadedBefore) {
      const beforeTime = new Date(request.uploadedBefore).getTime();
      filtered = filtered.filter(d => new Date(d.uploadedAt).getTime() <= beforeTime);
    }

    const documentIds = filtered.map(d => d.id);
    const documentNames = new Map<string, string>();
    for (const d of filtered) {
      documentNames.set(d.id, d.name || d.filename || d.id);
    }

    return { documentIds, documentNames };
  }

  // ============================================
  // Private: Batch Execution
  // ============================================

  private async executeBatch(batch: Batch): Promise<void> {
    logger.info(`Executing batch ${batch.batchId}: ${batch.documentIds.length} documents, concurrency=${batch.concurrency}`);

    const queue = [...batch.documentIds];
    const active = new Set<string>();
    const results: DocumentResult[] = [];

    const processNext = async (): Promise<void> => {
      while (queue.length > 0 && !batch.cancelled) {
        // Wait for a slot
        if (active.size >= batch.concurrency) return;

        const docId = queue.shift()!;
        active.add(docId);

        // Update status
        const docStatus = batch.documentStatuses.get(docId)!;
        docStatus.status = 'running';

        // Process this document (non-blocking relative to the loop)
        this.lintDocument(batch, docId)
          .then(result => {
            results.push(result);
            batch.results.set(docId, result);
            docStatus.status = result.status === 'success' ? 'completed' : 'failed';
            if (result.error) docStatus.error = result.error;
          })
          .catch(err => {
            const errorMsg = err instanceof Error ? err.message : String(err);
            const failResult: DocumentResult = {
              documentId: docId,
              documentName: batch.documentNames.get(docId) || docId,
              status: 'failed',
              error: errorMsg,
            };
            results.push(failResult);
            batch.results.set(docId, failResult);
            docStatus.status = 'failed';
            docStatus.error = errorMsg;

            if (!batch.continueOnError) {
              batch.cancelled = true;
            }
          })
          .finally(() => {
            active.delete(docId);
            // Trigger next
            if (!batch.cancelled) {
              processNext();
            }
            // Check if all done
            if (active.size === 0 && (queue.length === 0 || batch.cancelled)) {
              this.finalizeBatch(batch);
            }
          });
      }
    };

    // Start initial concurrent workers
    const initialWorkers = Math.min(batch.concurrency, queue.length);
    for (let i = 0; i < initialWorkers; i++) {
      processNext();
    }

    // If no documents to process, finalize immediately
    if (batch.documentIds.length === 0) {
      this.finalizeBatch(batch);
    }
  }

  private async lintDocument(batch: Batch, docId: string): Promise<DocumentResult> {
    const docName = batch.documentNames.get(docId) || docId;
    const useCallback = !!(this.callbackReceiver && this.callbackBaseUrl);

    // Determine rulesets to lint against
    const rulesets = batch.rulesetNames.length > 0
      ? batch.rulesetNames
      : [batch.rulesetName]; // single ruleset or undefined (default)

    const isMultiRuleset = rulesets.length > 1;

    logger.debug(`Linting document: ${docName} (${docId}) against ${rulesets.length} ruleset(s)${useCallback ? ' [callback]' : ' [polling]'}`);

    if (isMultiRuleset) {
      return this.lintDocumentMultiRuleset(batch, docId, docName, rulesets, useCallback);
    } else {
      return this.lintDocumentSingleRuleset(batch, docId, docName, rulesets[0], useCallback);
    }
  }

  /**
   * Lint a document against a single ruleset.
   * 
   * Uses a hybrid callback-with-polling-fallback strategy:
   * 1. Submit the lint job with a callbackUrl (if available)
   * 2. Wait for the callback for up to callbackGracePeriod (default 30s)
   * 3. If the callback arrives — great, use it (fast path)
   * 4. If the grace period expires — cancel the callback wait and fall back to polling
   * 
   * This makes the batch resilient to callback delivery failures
   * (e.g., the reports service being down, network issues, etc.)
   */
  private async lintDocumentSingleRuleset(
    batch: Batch,
    docId: string,
    docName: string,
    rulesetName: string | undefined,
    useCallback: boolean
  ): Promise<DocumentResult> {
    const maxCapacityRetries = 3;

    for (let attempt = 1; attempt <= maxCapacityRetries; attempt++) {
      try {
        const lintRequest: any = {
          documentId: docId,
          rulesetName: rulesetName,
          rulesetVersion: batch.rulesetVersion,
          ruleOverrides: resolveOverridesForRuleset(batch.ruleOverridesByRuleset, rulesetName),
          options: batch.lintOptions ? {
            failOnError: batch.lintOptions.forceRun ? undefined : undefined,
            severity: batch.lintOptions.severity,
          } : undefined,
        };

        if (useCallback) {
          lintRequest.callbackUrl = `${this.callbackBaseUrl}/callbacks/lint`;
        }

        const job = await this.orchestratorClient.submitLintJob(lintRequest);

        const docStatus = batch.documentStatuses.get(docId);
        if (docStatus) docStatus.jobId = job.jobId;

        let lintResult: LintJobResult;
        if (useCallback) {
          lintResult = await this.awaitCallbackWithFallback(job.jobId, batch);
        } else {
          lintResult = await this.pollLintJob(job.jobId, batch);
        }

        logger.debug(`Lint completed for ${docName}: ${lintResult.summary.totalIssues} issues`);

        return {
          documentId: docId,
          documentName: docName,
          status: 'success',
          lint: lintResult,
        };
      } catch (error) {
        if (error instanceof OrchestratorCapacityError && attempt < maxCapacityRetries) {
          const delay = error.retryAfter * 1000;
          logger.warn(`Linting orchestrator at capacity for ${docName}, retrying in ${error.retryAfter}s (attempt ${attempt}/${maxCapacityRetries})`, {
            documentId: docId,
            activeJobs: error.activeJobs,
            maxJobs: error.maxJobs,
            retryAfter: error.retryAfter
          });
          await this.sleep(delay);
          continue;
        }

        const errorMsg = error instanceof Error ? error.message : String(error);
        logger.warn(`Lint failed for ${docName}: ${errorMsg}`);

        return {
          documentId: docId,
          documentName: docName,
          status: 'failed',
          error: errorMsg,
        };
      }
    }

    return {
      documentId: docId,
      documentName: docName,
      status: 'failed',
      error: 'Exhausted capacity retries',
    };
  }

  /**
   * Lint a document against multiple rulesets in parallel.
   * Each ruleset produces its own LintJobResult.
   */
  private async lintDocumentMultiRuleset(
    batch: Batch,
    docId: string,
    docName: string,
    rulesets: (string | undefined)[],
    useCallback: boolean
  ): Promise<DocumentResult> {
    // Submit lint jobs for all rulesets in parallel
    const lintPromises = rulesets.map(rulesetName =>
      this.lintDocumentSingleRuleset(batch, docId, docName, rulesetName, useCallback)
    );

    const results = await Promise.all(lintPromises);

    // Collect all successful lint results
    const lintResults: LintJobResult[] = [];
    const errors: string[] = [];

    for (const result of results) {
      if (result.status === 'success' && result.lint) {
        lintResults.push(result.lint);
      } else if (result.error) {
        errors.push(result.error);
      }
    }

    const totalIssues = lintResults.reduce((sum, r) => sum + (r.summary?.totalIssues ?? 0), 0);
    logger.debug(`Multi-ruleset lint completed for ${docName}: ${lintResults.length}/${rulesets.length} rulesets, ${totalIssues} total issues`);

    if (lintResults.length === 0) {
      return {
        documentId: docId,
        documentName: docName,
        status: 'failed',
        error: errors.join('; '),
      };
    }

    return {
      documentId: docId,
      documentName: docName,
      status: errors.length > 0 ? 'success' : 'success', // partial success still counts
      lint: lintResults[0], // first result for backward compat
      lintResults, // all results across rulesets
    };
  }

  /**
   * Await a callback from the linting orchestrator with automatic fallback to polling.
   * 
   * Strategy:
   * 1. Start listening for the callback
   * 2. Race the callback against a grace period timer
   * 3. If callback wins → return result immediately
   * 4. If grace period expires → cancel callback, fall back to polling
   *    with the remaining time budget
   * 
   * This prevents the batch from freezing when the orchestrator's callback
   * delivery is broken (e.g., reports service down).
   */
  private async awaitCallbackWithFallback(jobId: string, batch: Batch): Promise<LintJobResult> {
    const gracePeriod = this.config.callbackGracePeriod;
    const totalTimeout = this.config.lintPollTimeout;

    // Race: callback vs grace period timer
    const callbackPromise = this.callbackReceiver!.awaitCallback(jobId, totalTimeout);

    // Attach a no-op catch to prevent unhandled rejection when we cancel the
    // callback later (cancelAwait rejects the promise deliberately).
    callbackPromise.catch(() => { /* handled below via cancelAwait */ });

    const graceTimer = new Promise<'grace-expired'>(resolve => {
      setTimeout(() => resolve('grace-expired'), gracePeriod);
    });

    const winner = await Promise.race([
      callbackPromise.then(result => ({ type: 'callback' as const, result })),
      graceTimer.then(signal => ({ type: 'grace-expired' as const, signal })),
    ]);

    if (winner.type === 'callback') {
      return winner.result;
    }

    // Grace period expired — callback didn't arrive.
    // Cancel the pending callback listener and fall back to polling.
    logger.warn(`Callback grace period expired for job ${jobId} (${gracePeriod}ms). Falling back to polling.`);
    this.callbackReceiver!.cancelAwait(jobId);

    // Poll with the remaining time budget
    const elapsed = gracePeriod;
    const remainingTimeout = totalTimeout - elapsed;
    if (remainingTimeout <= 0) {
      throw new Error(`Lint job ${jobId} timed out (no callback and no time remaining for polling)`);
    }

    return this.pollLintJob(jobId, batch, remainingTimeout);
  }

  private async pollLintJob(jobId: string, batch: Batch, timeoutOverride?: number): Promise<LintJobResult> {
    const startTime = Date.now();
    const timeout = timeoutOverride ?? this.config.lintPollTimeout;
    // Adaptive polling: start fast (200ms), ramp up by 1.5x each iteration,
    // capped at the configured lintPollInterval. Most jobs complete quickly,
    // so the first few fast polls catch them early.
    const INITIAL_INTERVAL = 200;
    const BACKOFF_FACTOR = 1.5;
    let currentInterval = INITIAL_INTERVAL;
    const maxInterval = this.config.lintPollInterval;

    while (!batch.cancelled) {
      const elapsed = Date.now() - startTime;
      if (elapsed > timeout) {
        throw new Error(`Lint job ${jobId} timed out after ${timeout / 1000}s`);
      }

      const status = await this.orchestratorClient.getJobStatus(jobId);

      if (status.status === 'completed') {
        return await this.orchestratorClient.getJobResults(jobId);
      }

      if (status.status === 'failed') {
        throw new Error(`Lint job ${jobId} failed: ${status.error || 'Unknown error'}`);
      }

      // Wait with adaptive backoff
      await this.sleep(currentInterval);
      currentInterval = Math.min(currentInterval * BACKOFF_FACTOR, maxInterval);
    }

    throw new Error('Batch cancelled during lint polling');
  }

  // ============================================
  // Private: Finalization & Aggregation
  // ============================================

  private finalizeBatch(batch: Batch): void {
    if (batch.status === 'cancelled') {
      // Already handled by cancelBatch
      return;
    }

    const allResults = Array.from(batch.results.values());
    const failedCount = allResults.filter(r => r.status === 'failed').length;
    const successCount = allResults.filter(r => r.status === 'success').length;

    if (failedCount === 0) {
      batch.status = 'completed';
    } else if (successCount === 0) {
      batch.status = 'failed';
    } else {
      batch.status = 'partial';
    }

    batch.completedAt = new Date().toISOString();

    logger.info(`Batch ${batch.batchId} finalized: ${batch.status}`, {
      total: batch.documentIds.length,
      success: successCount,
      failed: failedCount,
    });

    // Schedule cleanup
    this.scheduleCleanup(batch);
  }

  private aggregateResults(results: DocumentResult[]): BatchSummaryResult {
    const successful = results.filter(r => r.status === 'success');
    const failed = results.filter(r => r.status === 'failed');

    // Aggregate lint issues across all successful documents and all rulesets
    let totalIssues = 0;
    let errors = 0;
    let warnings = 0;
    let info = 0;
    let hints = 0;
    const issueCounter = new Map<string, { code: string; message: string; severity: string; count: number }>();

    for (const result of successful) {
      // Collect all lint results: prefer lintResults[] (multi-ruleset), fall back to lint
      const allLintResults: LintJobResult[] = result.lintResults && result.lintResults.length > 0
        ? result.lintResults
        : result.lint ? [result.lint] : [];

      for (const lintResult of allLintResults) {
        if (lintResult.summary) {
          totalIssues += lintResult.summary.totalIssues;
          errors += lintResult.summary.errors;
          warnings += lintResult.summary.warnings;
          info += lintResult.summary.info;
          hints += lintResult.summary.hints;
        }

        // Count issue frequency
        if (lintResult.issues) {
          for (const issue of lintResult.issues) {
            const key = issue.code;
            const existing = issueCounter.get(key);
            if (existing) {
              existing.count++;
            } else {
              issueCounter.set(key, {
                code: issue.code,
                message: issue.message,
                severity: issue.severity,
                count: 1,
              });
            }
          }
        }
      }
    }

    // Top issues sorted by count
    const topIssues = Array.from(issueCounter.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);

    const zeroErrorDocs = successful.filter(r => {
      // For multi-ruleset: zero errors across ALL rulesets
      const allLintResults: LintJobResult[] = r.lintResults && r.lintResults.length > 0
        ? r.lintResults
        : r.lint ? [r.lint] : [];
      const totalErrors = allLintResults.reduce((sum, lr) => sum + (lr.summary?.errors ?? 0), 0);
      return totalErrors === 0;
    }).length;
    const passRate = successful.length > 0 ? Math.round((zeroErrorDocs / successful.length) * 100) : 0;

    return {
      totalDocuments: results.length,
      successfulDocuments: successful.length,
      failedDocuments: failed.length,
      lint: {
        totalIssues,
        errors,
        warnings,
        info,
        hints,
        topIssues,
        passRate,
      },
    };
  }

  // ============================================
  // Private: Helpers
  // ============================================

  private computeProgress(batch: Batch): BatchProgress {
    const statuses = Array.from(batch.documentStatuses.values());
    const completed = statuses.filter(d => d.status === 'completed').length;
    const failed = statuses.filter(d => d.status === 'failed').length;
    const running = statuses.filter(d => d.status === 'running').length;
    const pending = statuses.filter(d => d.status === 'pending').length;
    const total = batch.documentIds.length;
    const done = completed + failed;
    const percentage = total > 0 ? Math.round((done / total) * 100) : 0;

    // Rough ETA: assume ~60s per document, based on remaining work and concurrency
    const remaining = total - done;
    const estimatedTimeRemaining = remaining > 0
      ? Math.ceil((remaining / Math.max(batch.concurrency, 1)) * 60) * 1000
      : 0;

    return {
      totalDocuments: total,
      completedDocuments: completed,
      failedDocuments: failed,
      runningDocuments: running,
      pendingDocuments: pending,
      percentage,
      estimatedTimeRemaining: remaining > 0 ? estimatedTimeRemaining : undefined,
    };
  }

  private getActiveBatchCount(): number {
    let count = 0;
    for (const batch of this.batches.values()) {
      if (batch.status === 'running') count++;
    }
    return count;
  }

  private scheduleCleanup(batch: Batch): void {
    // Auto-remove completed batch results after retention period
    batch.cleanupTimer = setTimeout(() => {
      this.batches.delete(batch.batchId);
      logger.debug(`Batch ${batch.batchId} cleaned up after retention period`);
    }, this.config.resultRetention);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// ============================================
// Custom Error Class
// ============================================

export class BatchError extends Error {
  constructor(
    message: string,
    public code: string
  ) {
    super(message);
    this.name = 'BatchError';
  }

  toJSON() {
    return {
      error: this.code,
      message: this.message,
    };
  }
}
