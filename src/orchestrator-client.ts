// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Linting Orchestrator HTTP Client
 * 
 * Client for communicating with the OpenAPI linting orchestrator service.
 * Handles job submission, status polling, and result retrieval.
 * 
 * @module orchestrator-client
 */

import { getLogger } from './logger.js';

const logger = getLogger('orchestrator');

// ============================================
// Type Definitions
// ============================================

export type RuleOverrideSeverity = 'off' | 'error' | 'warn' | 'info' | 'hint';
export type RuleOverrides = Record<string, RuleOverrideSeverity>;

export interface LintJobRequest {
  documentId: string;
  rulesetName?: string;
  rulesetVersion?: string;
  callbackUrl?: string;  // URL for orchestrator to POST results to on completion
  ruleOverrides?: RuleOverrides;  // Override rule severities or disable rules
  options?: {
    failOnError?: boolean;
    severity?: 'error' | 'warn' | 'info' | 'hint';
  };
}

export interface LintJobResponse {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  documentId: string;
  rulesetName: string;
  rulesetVersion: string;
  message?: string;
}

export interface JobStatus {
  jobId: string;
  documentId: string;
  rulesetName: string;
  rulesetVersion: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress?: {
    completed: number;
    total: number;
    percentage: number;
    currentTask?: string;
  };
  startTime?: string;
  endTime?: string;
  error?: string;
}

export interface LintIssue {
  code: string;
  message: string;
  severity: 'error' | 'warn' | 'info' | 'hint';
  path: string[];
  range?: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  source: string;
}

export interface LintJobResult {
  jobId: string;
  documentId: string;
  rulesetName: string;
  rulesetVersion: string;
  status: string;
  summary: {
    totalIssues: number;
    errors: number;
    warnings: number;
    info: number;
    hints: number;
    executionTime: number;
    rulesExecuted?: number;
    rulesFailed?: number;
  };
  issues: LintIssue[];
  ruleResults?: Record<string, { passed: boolean; issues: number }>;
  truncated?: boolean;
  truncationInfo?: { limit: number; actualCount: number };
}

export interface PaginatedLintResult {
  jobId: string;
  documentId: string;
  rulesetName: string;
  rulesetVersion: string;
  status: string;
  summary: {
    totalIssues: number;
    errorCount: number;
    warningCount: number;
    infoCount: number;
    hintCount: number;
  };
  results: any[];
  pagination?: {
    offset: number;
    limit: number;
    returned: number;
    totalMatching: number;
    hasMore: boolean;
  };
  filters?: {
    severity: number | null;
    rule: string | null;
    pathPrefix: string | null;
  };
  truncated?: boolean;
  truncationInfo?: { limit: number; actualCount: number };
}

export interface RuleBreakdownEntry {
  rule: string;
  count: number;
  severity: number;
}

export interface LintResultStats {
  jobId: string;
  documentId: string;
  rulesetName: string;
  rulesetVersion: string;
  status: string;
  summary: {
    totalIssues: number;
    errorCount: number;
    warningCount: number;
    infoCount: number;
    hintCount: number;
  };
  ruleBreakdown: RuleBreakdownEntry[];
  topPaths: { pathPrefix: string; count: number }[];
  truncated?: boolean;
  truncationInfo?: { limit: number; actualCount: number };
}

export interface LintResultQueryOptions {
  offset?: number;
  limit?: number;
  severity?: number;
  rule?: string;
  pathPrefix?: string;
}

export interface Ruleset {
  name: string;
  displayName: string;
  category: string;
  defaultVersion: string;
  availableVersions: string[];
  description?: string;
  ruleCount: number;
}

export interface OrchestratorClientConfig {
  baseUrl: string;
  timeout?: number;
  retries?: number;
  retryDelay?: number;
  enabled?: boolean;
}

// ============================================
// Linting Orchestrator Client
// ============================================

export class OrchestratorClient {
  private baseUrl: string;
  private timeout: number;
  private retries: number;
  private retryDelay: number;
  private enabled: boolean;
  private available: boolean = false;

  constructor(config: OrchestratorClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, ''); // Remove trailing slash
    this.timeout = config.timeout ?? 300000; // 5 minutes default
    this.retries = config.retries ?? 3;
    this.retryDelay = config.retryDelay ?? 1000; // 1 second
    this.enabled = config.enabled ?? true;

    logger.info('Linting orchestrator client initialized', {
      baseUrl: this.baseUrl,
      timeout: this.timeout,
      enabled: this.enabled
    });
  }

  /**
   * Check if linting orchestrator integration is enabled
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Check if linting orchestrator service is currently available
   */
  isAvailable(): boolean {
    return this.enabled && this.available;
  }

  /**
   * Set availability status (called from index.ts)
   */
  setAvailable(available: boolean): void {
    this.available = available;
  }

  /**
   * Health check - verify linting orchestrator service is reachable
   */
  async healthCheck(): Promise<{ status: string; available: boolean }> {
    if (!this.enabled) {
      return { status: 'disabled', available: false };
    }

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/health`, {
        method: 'GET',
        timeout: 5000 // Short timeout for health check
      });

      const data = await response.json();
      return {
        status: data.status || 'ok',
        available: response.ok
      };
    } catch (error) {
      return {
        status: 'unreachable',
        available: false
      };
    }
  }

  /**
   * Submit a lint job to the linting orchestrator
   */
  async submitLintJob(request: LintJobRequest): Promise<LintJobResponse> {
    this.ensureEnabled();

    logger.info('Submitting lint job', {
      documentId: request.documentId,
      rulesetName: request.rulesetName
    });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/lint`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
        timeout: 10000 // 10 seconds for job submission
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        // Detect 429 (Too Many Requests) — orchestrator at capacity
        // See docs/CONCURRENCY.md Layer 3
        if (response.status === 429) {
          const retryAfter = parseInt(response.headers.get('Retry-After') || '5', 10);
          throw new OrchestratorCapacityError(
            errorData.message || 'Linting orchestrator at capacity',
            retryAfter,
            errorData.activeJobs || 0,
            errorData.maxJobs || 0
          );
        }

        throw new OrchestratorError(
          `Failed to submit lint job: ${response.statusText}`,
          response.status,
          errorData
        );
      }

      const result = await response.json();
      logger.info('Lint job submitted', { jobId: result.jobId });
      return result;
    } catch (error) {
      // Don't wrap capacity errors — let them propagate with type intact
      if (error instanceof OrchestratorCapacityError) {
        logger.warn('Linting orchestrator at capacity', {
          retryAfter: error.retryAfter,
          activeJobs: error.activeJobs,
          maxJobs: error.maxJobs,
          documentId: request.documentId
        });
        throw error;
      }
      logger.error('Failed to submit lint job', { error, request });
      throw this.wrapError(error, 'Failed to submit lint job');
    }
  }

  /**
   * Get the status of a lint job
   */
  async getJobStatus(jobId: string): Promise<JobStatus> {
    this.ensureEnabled();

    logger.debug('Getting job status', { jobId });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/lint/${jobId}`, {
        method: 'GET',
        timeout: 5000 // 5 seconds
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new OrchestratorError(`Job not found: ${jobId}`, 404);
        }
        throw new OrchestratorError(
          `Failed to get job status: ${response.statusText}`,
          response.status
        );
      }

      const status = await response.json();
      return status;
    } catch (error) {
      logger.error('Failed to get job status', { error, jobId });
      throw this.wrapError(error, 'Failed to get job status');
    }
  }

  /**
   * Get the results of a completed lint job
   */
  async getJobResults(jobId: string): Promise<LintJobResult> {
    this.ensureEnabled();

    logger.debug('Getting job results', { jobId });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/lint/${jobId}/results`, {
        method: 'GET',
        timeout: 10000 // 10 seconds
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new OrchestratorError(
            `Job not found or not yet completed: ${jobId}`,
            404
          );
        }
        throw new OrchestratorError(
          `Failed to get job results: ${response.statusText}`,
          response.status
        );
      }

      const results = await response.json();
      return results;
    } catch (error) {
      logger.error('Failed to get job results', { error, jobId });
      throw this.wrapError(error, 'Failed to get job results');
    }
  }

  /**
   * Get paginated/filtered results of a completed lint job
   */
  async queryJobResults(jobId: string, options: LintResultQueryOptions): Promise<PaginatedLintResult> {
    this.ensureEnabled();

    logger.debug('Querying job results', { jobId, options });

    try {
      const params = new URLSearchParams();
      if (options.offset !== undefined) params.set('offset', String(options.offset));
      if (options.limit !== undefined) params.set('limit', String(options.limit));
      if (options.severity !== undefined) params.set('severity', String(options.severity));
      if (options.rule) params.set('rule', options.rule);
      if (options.pathPrefix) params.set('pathPrefix', options.pathPrefix);

      const url = `${this.baseUrl}/lint/${jobId}/results?${params.toString()}`;
      const response = await this.fetchWithRetry(url, {
        method: 'GET',
        timeout: 10000
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new OrchestratorError(`Job not found or not yet completed: ${jobId}`, 404);
        }
        throw new OrchestratorError(`Failed to query job results: ${response.statusText}`, response.status);
      }

      return await response.json();
    } catch (error) {
      logger.error('Failed to query job results', { error, jobId });
      throw this.wrapError(error, 'Failed to query job results');
    }
  }

  /**
   * Get aggregated statistics for a completed lint job
   */
  async getJobStats(jobId: string): Promise<LintResultStats> {
    this.ensureEnabled();

    logger.debug('Getting job stats', { jobId });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/lint/${jobId}/stats`, {
        method: 'GET',
        timeout: 10000
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new OrchestratorError(`Job not found or not yet completed: ${jobId}`, 404);
        }
        throw new OrchestratorError(`Failed to get job stats: ${response.statusText}`, response.status);
      }

      return await response.json();
    } catch (error) {
      logger.error('Failed to get job stats', { error, jobId });
      throw this.wrapError(error, 'Failed to get job stats');
    }
  }

  /**
   * List all available rulesets
   */
  async listRulesets(): Promise<Ruleset[]> {
    this.ensureEnabled();

    logger.debug('Listing rulesets');

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/rulesets`, {
        method: 'GET',
        timeout: 5000
      });

      if (!response.ok) {
        throw new OrchestratorError(
          `Failed to list rulesets: ${response.statusText}`,
          response.status
        );
      }

      const rulesets = await response.json();
      return Array.isArray(rulesets) ? rulesets : [];
    } catch (error) {
      logger.error('Failed to list rulesets', { error });
      throw this.wrapError(error, 'Failed to list rulesets');
    }
  }

  /**
   * Invalidate cached lint results for a document
   */
  async invalidateCache(documentId: string): Promise<void> {
    this.ensureEnabled();

    logger.info('Invalidating cache', { documentId });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/cache/${documentId}`, {
        method: 'DELETE',
        timeout: 5000
      });

      if (!response.ok) {
        throw new OrchestratorError(
          `Failed to invalidate cache: ${response.statusText}`,
          response.status
        );
      }

      logger.info('Cache invalidated', { documentId });
    } catch (error) {
      logger.error('Failed to invalidate cache', { error, documentId });
      throw this.wrapError(error, 'Failed to invalidate cache');
    }
  }

  /**
   * Get Spectral CLI reproduction instructions for a completed lint job.
   * Returns Markdown text with clone/install/run steps.
   */
  async getReproductionInstructions(jobId: string): Promise<string> {
    this.ensureEnabled();

    logger.debug('Getting reproduction instructions', { jobId });

    try {
      const response = await this.fetchWithRetry(`${this.baseUrl}/lint/${jobId}/reproduce`, {
        method: 'GET',
        timeout: 10000,
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new OrchestratorError(`Job not found or not yet completed: ${jobId}`, 404);
        }
        if (response.status === 400) {
          const error: any = await response.json().catch(() => ({ error: 'Job not yet completed' }));
          throw new OrchestratorError(error.error || 'Job not yet completed', 400);
        }
        throw new OrchestratorError(`Failed to get reproduction instructions: ${response.statusText}`, response.status);
      }

      return await response.text();
    } catch (error) {
      if (error instanceof OrchestratorError) throw error;
      logger.error('Failed to get reproduction instructions', { error, jobId });
      throw this.wrapError(error, 'Failed to get reproduction instructions');
    }
  }

  // ============================================
  // Private Helper Methods
  // ============================================

  private ensureEnabled(): void {
    if (!this.enabled) {
      throw new OrchestratorError('Linting orchestrator integration is disabled', 503);
    }
  }

  private async fetchWithRetry(
    url: string,
    options: RequestInit & { timeout?: number }
  ): Promise<Response> {
    const timeout = options.timeout ?? this.timeout;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);

        const response = await fetch(url, {
          ...options,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        return response;
      } catch (error) {
        lastError = error as Error;
        
        if (attempt < this.retries) {
          const delay = this.retryDelay * Math.pow(2, attempt); // Exponential backoff
          logger.warn(`Request failed, retrying in ${delay}ms`, {
            attempt: attempt + 1,
            maxRetries: this.retries,
            url,
            error: lastError.message
          });
          await this.sleep(delay);
        }
      }
    }

    throw lastError;
  }

  private wrapError(error: unknown, message: string): Error {
    if (error instanceof OrchestratorError) {
      return error;
    }

    if (error instanceof Error) {
      if (error.name === 'AbortError') {
        return new OrchestratorError(
          `${message}: Request timeout after ${this.timeout}ms`,
          408
        );
      }

      if (error.message.includes('fetch failed')) {
        return new OrchestratorError(
          `${message}: Could not connect to linting orchestrator at ${this.baseUrl}. ` +
          `Please ensure the linting orchestrator is running (curl ${this.baseUrl}/health)`,
          503
        );
      }

      return new OrchestratorError(`${message}: ${error.message}`, 500);
    }

    return new OrchestratorError(`${message}: Unknown error`, 500);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// ============================================
// Custom Error Class
// ============================================

export class OrchestratorError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public details?: any
  ) {
    super(message);
    this.name = 'OrchestratorError';
  }

  toJSON() {
    return {
      error: this.name,
      message: this.message,
      statusCode: this.statusCode,
      details: this.details
    };
  }
}

/**
 * Specific error for HTTP 429 (Too Many Requests) from the linting orchestrator.
 * Indicates the lint orchestrator is at capacity and the client should
 * retry after the suggested delay. See docs/CONCURRENCY.md Layer 3.
 */
export class OrchestratorCapacityError extends OrchestratorError {
  public readonly retryAfter: number;
  public readonly activeJobs: number;
  public readonly maxJobs: number;

  constructor(message: string, retryAfter: number, activeJobs: number, maxJobs: number) {
    super(message, 429, { retryAfter, activeJobs, maxJobs });
    this.name = 'OrchestratorCapacityError';
    this.retryAfter = retryAfter;
    this.activeJobs = activeJobs;
    this.maxJobs = maxJobs;
  }
}
