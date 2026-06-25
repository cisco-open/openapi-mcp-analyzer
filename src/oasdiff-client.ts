// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * OasdiffClient - Wrapper around the oasdiff CLI tool
 * 
 * Provides changelog generation and breaking change detection for OpenAPI documents.
 * Uses oasdiff as an external subprocess (Go binary) invoked on document files
 * already stored on disk — leveraging the zero-copy architecture.
 * 
 * Pattern: Same graceful degradation as Spectify integration.
 * If oasdiff is not installed, tools are still registered but return install guidance.
 * 
 * @see https://www.oasdiff.com/
 * @see https://github.com/oasdiff/oasdiff
 * @module oasdiff-client
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getLogger } from './logger.js';

const execFileAsync = promisify(execFile);
const logger = getLogger('oasdiff.');

// ============================================
// Type Definitions
// ============================================

export type OasdiffFormat = 'markdown' | 'json' | 'text';
export type OasdiffLevel = 'INFO' | 'WARN' | 'ERR';
export type OasdiffFailLevel = 'ERR' | 'WARN';

export interface OasdiffResult {
  /** Whether the command executed successfully */
  success: boolean;
  /** Raw stdout output from oasdiff */
  output: string;
  /** Process exit code */
  exitCode: number;
  /** Error message (from stderr or exception) */
  error?: string;
}

export interface OasdiffBreakingResult extends OasdiffResult {
  /** Whether breaking changes were detected (derived from exit code with --fail-on) */
  hasBreakingChanges: boolean;
}

export interface OasdiffClientConfig {
  /** Timeout for oasdiff subprocess in milliseconds (default: 30000) */
  timeout?: number;
  /** Max output buffer size in bytes (default: 10MB) */
  maxBuffer?: number;
}

// ============================================
// OasdiffClient
// ============================================

export class OasdiffClient {
  private binaryPath: string | null = null;
  private version: string | null = null;
  private timeout: number;
  private maxBuffer: number;

  constructor(config: OasdiffClientConfig = {}) {
    this.timeout = config.timeout ?? 30_000;
    this.maxBuffer = config.maxBuffer ?? 10 * 1024 * 1024;
  }

  /**
   * Check if oasdiff is installed, capture its path and version.
   * Called at server startup.
   * 
   * @returns true if oasdiff is available
   */
  async initialize(): Promise<boolean> {
    try {
      // Try to find oasdiff in PATH
      const { stdout } = await execFileAsync('which', ['oasdiff'], {
        timeout: 5000,
      });
      this.binaryPath = stdout.trim();

      if (!this.binaryPath) {
        logger.warn('oasdiff not found in PATH');
        return false;
      }

      // Get version
      try {
        const { stdout: versionOut } = await execFileAsync(this.binaryPath, ['--version'], {
          timeout: 5000,
        });
        this.version = versionOut.trim();
      } catch {
        // Some versions may not have --version, that's ok
        this.version = 'unknown';
      }

      logger.info(`oasdiff available: ${this.binaryPath} (${this.version})`);
      return true;
    } catch {
      logger.warn('oasdiff not found — document comparison tools will return install guidance');
      this.binaryPath = null;
      this.version = null;
      return false;
    }
  }

  /**
   * Returns true if oasdiff binary was found during initialization
   */
  isAvailable(): boolean {
    return this.binaryPath !== null;
  }

  /**
   * Get oasdiff version string (or null if not available)
   */
  getVersion(): string | null {
    return this.version;
  }

  /**
   * Get installation instructions for the user when oasdiff is not installed
   */
  getInstallInstructions(): string {
    return `## oasdiff Not Found

The \`oasdiff\` tool is required for document comparison and changelog generation. Install it using one of these methods:

**macOS (Homebrew)**:
\`\`\`bash
brew install oasdiff
\`\`\`

**Linux/macOS (curl)**:
\`\`\`bash
curl -fsSL https://raw.githubusercontent.com/oasdiff/oasdiff/main/install.sh | sh
\`\`\`

**Go install**:
\`\`\`bash
go install github.com/oasdiff/oasdiff@latest
\`\`\`

After installing, restart the MCP server and the comparison tools will become functional.

See https://www.oasdiff.com/ for more options and documentation.`;
  }

  /**
   * Run `oasdiff changelog` to generate a changelog between two OpenAPI documents.
   * 
   * Returns all significant changes (INFO + WARN + ERR levels by default).
   * Includes both breaking and non-breaking changes.
   * 
   * @param basePath - Absolute path to the base (older) OpenAPI document
   * @param revisionPath - Absolute path to the revision (newer) OpenAPI document
   * @param options - Format and level options
   * @returns OasdiffResult with the changelog output
   */
  async changelog(basePath: string, revisionPath: string, options: {
    format?: OasdiffFormat;
    level?: OasdiffLevel;
  } = {}): Promise<OasdiffResult> {
    const format = options.format ?? 'markdown';
    const args = ['changelog', basePath, revisionPath, '-f', format];

    if (options.level) {
      args.push('--level', options.level);
    }

    // Disable color for text format (--color only supported for text/singleline)
    if (format === 'text') {
      args.push('--color', 'never');
    }

    return this.execute(args);
  }

  /**
   * Run `oasdiff breaking` to detect breaking changes between two OpenAPI documents.
   * 
   * Returns only breaking changes (ERR + WARN levels).
   * Uses oasdiff's catalog of 250+ breaking change checks.
   * 
   * @param basePath - Absolute path to the base (older) OpenAPI document
   * @param revisionPath - Absolute path to the revision (newer) OpenAPI document
   * @param options - Format and fail-on options
   * @returns OasdiffBreakingResult with breaking changes and pass/fail verdict
   */
  async breaking(basePath: string, revisionPath: string, options: {
    format?: OasdiffFormat;
    failOn?: OasdiffFailLevel;
  } = {}): Promise<OasdiffBreakingResult> {
    const format = options.format ?? 'json';
    const args = ['breaking', basePath, revisionPath, '-f', format];

    if (options.failOn) {
      args.push('--fail-on', options.failOn);
    }

    // Disable color for text format (--color only supported for text/singleline)
    if (format === 'text') {
      args.push('--color', 'never');
    }

    const result = await this.execute(args);

    // With --fail-on, oasdiff returns exit code 1 when breaking changes are found.
    // Without --fail-on, exit code 0 always (breaking changes in output only).
    const hasBreakingChanges = options.failOn
      ? result.exitCode === 1
      : (result.output.trim().length > 0 && result.output.trim() !== '[]' && result.output.trim() !== 'null');

    return {
      ...result,
      hasBreakingChanges,
    };
  }

  /**
   * Core subprocess execution with timeout and error handling.
   */
  private async execute(args: string[]): Promise<OasdiffResult> {
    if (!this.binaryPath) {
      return {
        success: false,
        output: '',
        exitCode: -1,
        error: 'oasdiff is not installed',
      };
    }

    logger.debug(`Executing: oasdiff ${args.join(' ')}`);
    const startTime = Date.now();

    try {
      const { stdout, stderr } = await execFileAsync(this.binaryPath, args, {
        timeout: this.timeout,
        maxBuffer: this.maxBuffer,
      });

      const elapsed = Date.now() - startTime;
      logger.info(`oasdiff completed in ${elapsed}ms (args: ${args[0]})`);

      if (stderr && stderr.trim()) {
        logger.debug(`oasdiff stderr: ${stderr.trim()}`);
      }

      return {
        success: true,
        output: stdout,
        exitCode: 0,
      };
    } catch (error: any) {
      const elapsed = Date.now() - startTime;

      // ENOENT = binary not found (removed after initialization?)
      if (error.code === 'ENOENT') {
        logger.error('oasdiff binary not found at runtime (was available at startup)');
        this.binaryPath = null;
        return {
          success: false,
          output: '',
          exitCode: -1,
          error: 'oasdiff binary not found. It may have been uninstalled.',
        };
      }

      // oasdiff returns exit code 1 for --fail-on when changes are found.
      // This is expected behavior, not an error.
      // Node.js child_process uses error.code for numeric exit codes (Node 22+)
      // and error.status in older versions. Check both.
      const exitCode = typeof error.code === 'number' ? error.code : error.status;
      if (exitCode === 1 && error.stdout) {
        logger.info(`oasdiff completed with exit code 1 in ${elapsed}ms (breaking changes found)`);
        return {
          success: true,
          output: error.stdout,
          exitCode: 1,
        };
      }

      // Timeout
      if (error.killed) {
        logger.error(`oasdiff timed out after ${this.timeout}ms`);
        return {
          success: false,
          output: error.stdout || '',
          exitCode: -2,
          error: `oasdiff timed out after ${this.timeout}ms. The documents may be too large.`,
        };
      }

      // Other errors (exit code > 1, crashes, etc.)
      logger.error(`oasdiff failed in ${elapsed}ms: exit code ${exitCode}, stderr: ${error.stderr}`);
      return {
        success: false,
        output: error.stdout || '',
        exitCode: exitCode ?? -1,
        error: error.stderr?.trim() || error.message || 'Unknown oasdiff error',
      };
    }
  }
}

// ============================================
// Supplemental Comparison
// ============================================
// oasdiff has limited support for Swagger 2.0 schema-level diffs.
// This supplemental comparison fills the gaps by directly diffing
// parsed document content for: info metadata, tags, schemas, and
// schema property changes.

export interface SupplementalChange {
  category: 'info' | 'tags' | 'schemas' | 'schema-properties';
  type: 'added' | 'removed' | 'changed';
  path: string;
  detail: string;
}

/**
 * Perform a supplemental comparison between two parsed OpenAPI/Swagger documents.
 * Catches changes that oasdiff misses, especially for Swagger 2.0 documents:
 * - info.version and info.title changes
 * - Tag additions/removals
 * - New/removed schemas (definitions or components/schemas)
 * - Property additions/removals in existing schemas
 */
export function supplementalComparison(baseContent: any, revisionContent: any): SupplementalChange[] {
  const changes: SupplementalChange[] = [];

  // 1. info changes
  const baseInfo = baseContent.info || {};
  const revInfo = revisionContent.info || {};

  if (baseInfo.version !== revInfo.version) {
    changes.push({
      category: 'info',
      type: 'changed',
      path: 'info.version',
      detail: `${baseInfo.version} -> ${revInfo.version}`,
    });
  }
  if (baseInfo.title !== revInfo.title) {
    changes.push({
      category: 'info',
      type: 'changed',
      path: 'info.title',
      detail: `${baseInfo.title} -> ${revInfo.title}`,
    });
  }

  // 2. Tag changes
  const baseTags = new Map<string, string>();
  for (const t of (baseContent.tags || [])) {
    baseTags.set(t.name, t.description || '');
  }
  const revTags = new Map<string, string>();
  for (const t of (revisionContent.tags || [])) {
    revTags.set(t.name, t.description || '');
  }

  for (const [name, desc] of revTags) {
    if (!baseTags.has(name)) {
      changes.push({
        category: 'tags',
        type: 'added',
        path: `tags/${name}`,
        detail: desc || 'New tag added',
      });
    }
  }
  for (const [name] of baseTags) {
    if (!revTags.has(name)) {
      changes.push({
        category: 'tags',
        type: 'removed',
        path: `tags/${name}`,
        detail: 'Tag removed',
      });
    }
  }

  // 3. Schema changes (definitions for Swagger 2.0, components/schemas for OAS 3)
  const baseSchemas: Record<string, any> = baseContent.definitions || baseContent.components?.schemas || {};
  const revSchemas: Record<string, any> = revisionContent.definitions || revisionContent.components?.schemas || {};
  const baseSchemaNames = new Set(Object.keys(baseSchemas));
  const revSchemaNames = new Set(Object.keys(revSchemas));

  // New schemas
  for (const name of revSchemaNames) {
    if (!baseSchemaNames.has(name)) {
      const schema = revSchemas[name];
      const propCount = Object.keys(schema.properties || {}).length;
      changes.push({
        category: 'schemas',
        type: 'added',
        path: `schemas/${name}`,
        detail: `New schema with ${propCount} properties (type: ${schema.type || 'object'})`,
      });
    }
  }

  // Removed schemas
  for (const name of baseSchemaNames) {
    if (!revSchemaNames.has(name)) {
      changes.push({
        category: 'schemas',
        type: 'removed',
        path: `schemas/${name}`,
        detail: 'Schema removed',
      });
    }
  }

  // 4. Property changes in existing schemas
  for (const name of baseSchemaNames) {
    if (!revSchemaNames.has(name)) continue;
    const baseProps = new Set(Object.keys(baseSchemas[name].properties || {}));
    const revProps = new Set(Object.keys(revSchemas[name].properties || {}));

    for (const prop of revProps) {
      if (!baseProps.has(prop)) {
        const propSchema = revSchemas[name].properties[prop];
        let propType = propSchema.type || 'object';
        if (propSchema.$ref) {
          propType = propSchema.$ref.split('/').pop() || 'ref';
        } else if (propSchema.type === 'array' && propSchema.items) {
          const itemType = propSchema.items.$ref
            ? propSchema.items.$ref.split('/').pop()
            : propSchema.items.type || 'unknown';
          propType = `array of ${itemType}`;
        }
        changes.push({
          category: 'schema-properties',
          type: 'added',
          path: `schemas/${name}/properties/${prop}`,
          detail: `New property (type: ${propType})`,
        });
      }
    }

    for (const prop of baseProps) {
      if (!revProps.has(prop)) {
        changes.push({
          category: 'schema-properties',
          type: 'removed',
          path: `schemas/${name}/properties/${prop}`,
          detail: 'Property removed',
        });
      }
    }
  }

  return changes;
}

const CATEGORY_LABELS: Record<string, string> = {
  'info': 'Spec Metadata Changes',
  'tags': 'Tag Changes',
  'schemas': 'Schema Changes',
  'schema-properties': 'Schema Property Changes',
};

/**
 * Format supplemental changes for appending to oasdiff output.
 */
export function formatSupplementalChanges(changes: SupplementalChange[], format: OasdiffFormat | string): string {
  if (changes.length === 0) return '';

  if (format === 'json') {
    return JSON.stringify(changes, null, 2);
  }

  // Markdown / text format
  const lines: string[] = [];
  lines.push('');
  lines.push('## Supplemental Analysis');
  lines.push('');
  lines.push('*Changes detected by direct document comparison (supplements oasdiff for Swagger 2.0):*');
  lines.push('');

  // Group by category
  const grouped = new Map<string, SupplementalChange[]>();
  for (const change of changes) {
    if (!grouped.has(change.category)) grouped.set(change.category, []);
    grouped.get(change.category)!.push(change);
  }

  for (const [category, items] of grouped) {
    lines.push(`### ${CATEGORY_LABELS[category] || category}`);
    lines.push('');
    for (const item of items) {
      const marker = item.type === 'added' ? '[added]' : item.type === 'removed' ? '[removed]' : '[changed]';
      lines.push(`- ${marker} \`${item.path}\`: ${item.detail}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
