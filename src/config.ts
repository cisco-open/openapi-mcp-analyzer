// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Configuration loader supporting config.yaml file and command-line arguments
 */

import { promises as fs } from 'fs';
import { parse as parseYAML } from 'yaml';
import { LogLevel } from './logger.js';

export interface AppConfig {
  logLevel: LogLevel;
  uploadPort: number;
  mcpPort: number;
  
  // Datastore configuration (persistent storage)
  datastoreDir: string;
  datastoreQuotaGB: number;
  enableVersioning: boolean;
  enableDeduplication: boolean;
  
  // Cache configuration (performance layer)
  cacheMaxSize: number;
  
  // Pagination configuration
  defaultPageSize: number;
  
  // Linting orchestrator integration
  orchestrator: {
    enabled: boolean;
    baseUrl: string;
    timeout: number;
    retries: number;
    retryDelay: number;
    gracefulDegradation: boolean;
    retryInterval: number;
  };

  // Batch analysis configuration
  batch: {
    enabled: boolean;
    maxDocumentsPerBatch: number;
    maxConcurrency: number;
    defaultConcurrency: number;
    resultRetention: number;       // ms - how long to keep completed batch results in memory
    maxActiveBatches: number;
    lintPollInterval: number;      // ms between lint status polls
    lintPollTimeout: number;       // ms max time to wait for a single lint job
    callbackGracePeriod: number;   // ms - how long to wait for callback before falling back to polling
  };
}

const DEFAULT_CONFIG: AppConfig = {
  logLevel: LogLevel.DEBUG,
  uploadPort: 3002,
  mcpPort: 3001,
  
  // Datastore (permanent storage)
  datastoreDir: './datastore',
  datastoreQuotaGB: 10,
  enableVersioning: true,
  enableDeduplication: true,
  
  // Cache (1-hour TTL, in-memory only)
  cacheMaxSize: 100,
  
  // Pagination
  defaultPageSize: 50,
  
  // Linting orchestrator integration
  orchestrator: {
    enabled: true,
    baseUrl: 'http://localhost:3004',  // Companion mode default port
    timeout: 300000, // 5 minutes
    retries: 3,
    retryDelay: 1000, // 1 second
    gracefulDegradation: true,
    retryInterval: 30000 // 30 seconds
  },

  // Batch analysis
  batch: {
    enabled: true,
    maxDocumentsPerBatch: 500,
    maxConcurrency: 30,
    defaultConcurrency: 15,
    resultRetention: 3600000,    // 1 hour
    maxActiveBatches: 10,
    lintPollInterval: 1000,      // 1 second (was 5s — most lint jobs complete in <500ms)
    lintPollTimeout: 600000,     // 10 minutes
    callbackGracePeriod: 30000   // 30 seconds - wait for callback, then fall back to polling
  }
};

/**
 * Parse command-line arguments
 * Supports: --log-level=debug, --upload-port=3002, --mcp-port=3001
 */
function parseCliArgs(): Partial<AppConfig> {
  const args = process.argv.slice(2);
  const config: Partial<AppConfig> = {};

  for (const arg of args) {
    if (arg.startsWith('--log-level=')) {
      const level = arg.split('=')[1].toUpperCase();
      switch (level) {
        case 'DEBUG':
          config.logLevel = LogLevel.DEBUG;
          break;
        case 'INFO':
          config.logLevel = LogLevel.INFO;
          break;
        case 'WARN':
        case 'WARNING':
          config.logLevel = LogLevel.WARN;
          break;
        case 'ERROR':
          config.logLevel = LogLevel.ERROR;
          break;
      }
    } else if (arg.startsWith('--upload-port=')) {
      config.uploadPort = parseInt(arg.split('=')[1], 10);
    } else if (arg.startsWith('--mcp-port=')) {
      config.mcpPort = parseInt(arg.split('=')[1], 10);
    } else if (arg.startsWith('--datastore-dir=')) {
      config.datastoreDir = arg.split('=')[1];
    } else if (arg.startsWith('--datastore-quota-gb=')) {
      config.datastoreQuotaGB = parseInt(arg.split('=')[1], 10);
    } else if (arg.startsWith('--cache-max-size=')) {
      config.cacheMaxSize = parseInt(arg.split('=')[1], 10);
    } else if (arg.startsWith('--default-page-size=')) {
      config.defaultPageSize = parseInt(arg.split('=')[1], 10);
    }
  }

  return config;
}

/**
 * Parse log level string to LogLevel enum
 */
function parseLogLevel(level: string): LogLevel {
  const upperLevel = level.toUpperCase();
  switch (upperLevel) {
    case 'DEBUG':
      return LogLevel.DEBUG;
    case 'INFO':
      return LogLevel.INFO;
    case 'WARN':
    case 'WARNING':
      return LogLevel.WARN;
    case 'ERROR':
      return LogLevel.ERROR;
    default:
      console.warn(`Invalid log level in config: ${level}, defaulting to DEBUG`);
      return LogLevel.DEBUG;
  }
}

/**
 * Load configuration from config.yaml file
 */
async function loadConfigFile(path: string = './config.yaml'): Promise<Partial<AppConfig>> {
  try {
    const content = await fs.readFile(path, 'utf-8');
    const parsed = parseYAML(content);
    
    const config: Partial<AppConfig> = {};
    
    if (parsed.logLevel) {
      config.logLevel = parseLogLevel(parsed.logLevel);
    }
    if (parsed.uploadPort !== undefined) {
      config.uploadPort = parsed.uploadPort;
    }
    if (parsed.mcpPort !== undefined) {
      config.mcpPort = parsed.mcpPort;
    }
    if (parsed.datastoreDir) {
      config.datastoreDir = parsed.datastoreDir;
    }
    if (parsed.datastoreQuotaGB !== undefined) {
      config.datastoreQuotaGB = parsed.datastoreQuotaGB;
    }
    if (parsed.enableVersioning !== undefined) {
      config.enableVersioning = parsed.enableVersioning;
    }
    if (parsed.enableDeduplication !== undefined) {
      config.enableDeduplication = parsed.enableDeduplication;
    }
    if (parsed.cacheMaxSize !== undefined) {
      config.cacheMaxSize = parsed.cacheMaxSize;
    }
    if (parsed.defaultPageSize !== undefined) {
      config.defaultPageSize = parsed.defaultPageSize;
    }
    
    // Linting orchestrator integration
    if (parsed.orchestrator) {
      config.orchestrator = {
        enabled: parsed.orchestrator.enabled ?? DEFAULT_CONFIG.orchestrator.enabled,
        baseUrl: parsed.orchestrator.baseUrl || DEFAULT_CONFIG.orchestrator.baseUrl,
        timeout: parsed.orchestrator.timeout ?? DEFAULT_CONFIG.orchestrator.timeout,
        retries: parsed.orchestrator.retries ?? DEFAULT_CONFIG.orchestrator.retries,
        retryDelay: parsed.orchestrator.retryDelay ?? DEFAULT_CONFIG.orchestrator.retryDelay,
        gracefulDegradation: parsed.orchestrator.gracefulDegradation ?? DEFAULT_CONFIG.orchestrator.gracefulDegradation,
        retryInterval: parsed.orchestrator.retryInterval ?? DEFAULT_CONFIG.orchestrator.retryInterval
      };
    }

    // Batch analysis
    if (parsed.batch) {
      config.batch = {
        enabled: parsed.batch.enabled ?? DEFAULT_CONFIG.batch.enabled,
        maxDocumentsPerBatch: parsed.batch.maxDocumentsPerBatch ?? DEFAULT_CONFIG.batch.maxDocumentsPerBatch,
        maxConcurrency: parsed.batch.maxConcurrency ?? DEFAULT_CONFIG.batch.maxConcurrency,
        defaultConcurrency: parsed.batch.defaultConcurrency ?? DEFAULT_CONFIG.batch.defaultConcurrency,
        resultRetention: parsed.batch.resultRetention ?? DEFAULT_CONFIG.batch.resultRetention,
        maxActiveBatches: parsed.batch.maxActiveBatches ?? DEFAULT_CONFIG.batch.maxActiveBatches,
        lintPollInterval: parsed.batch.lintPollInterval ?? DEFAULT_CONFIG.batch.lintPollInterval,
        lintPollTimeout: parsed.batch.lintPollTimeout ?? DEFAULT_CONFIG.batch.lintPollTimeout,
        callbackGracePeriod: parsed.batch.callbackGracePeriod ?? DEFAULT_CONFIG.batch.callbackGracePeriod,
      };
    }
    
    return config;
  } catch (error) {
    // Config file is optional, return empty config if not found
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }
}

/**
 * Load configuration with priority:
 * 1. Command-line arguments (highest priority)
 * 2. config.yaml file (or CONFIG_FILE env var)
 * 3. Environment variables
 * 4. Default values (lowest priority)
 */
export async function loadConfig(): Promise<AppConfig> {
  // Start with defaults
  const config: AppConfig = { ...DEFAULT_CONFIG };

  // Load from config file (use CONFIG_FILE env var if set)
  const configFile = process.env.CONFIG_FILE || './config.yaml';
  const fileConfig = await loadConfigFile(configFile);
  Object.assign(config, fileConfig);

  // Override with environment variables
  if (process.env.LOG_LEVEL) {
    config.logLevel = parseLogLevel(process.env.LOG_LEVEL);
  }
  if (process.env.UPLOAD_PORT) {
    config.uploadPort = parseInt(process.env.UPLOAD_PORT, 10);
  }
  if (process.env.MCP_PORT) {
    config.mcpPort = parseInt(process.env.MCP_PORT, 10);
  }
  if (process.env.DATASTORE_DIR) {
    config.datastoreDir = process.env.DATASTORE_DIR;
  }
  if (process.env.DATASTORE_QUOTA_GB) {
    config.datastoreQuotaGB = parseInt(process.env.DATASTORE_QUOTA_GB, 10);
  }
  if (process.env.CACHE_MAX_SIZE) {
    config.cacheMaxSize = parseInt(process.env.CACHE_MAX_SIZE, 10);
  }
  if (process.env.DEFAULT_PAGE_SIZE) {
    config.defaultPageSize = parseInt(process.env.DEFAULT_PAGE_SIZE, 10);
  }
  
  // Linting orchestrator integration from environment variables
  if (process.env.ORCHESTRATOR_ENABLED !== undefined) {
    config.orchestrator.enabled = process.env.ORCHESTRATOR_ENABLED === 'true';
  }
  if (process.env.ORCHESTRATOR_BASE_URL) {
    config.orchestrator.baseUrl = process.env.ORCHESTRATOR_BASE_URL;
  }
  if (process.env.ORCHESTRATOR_TIMEOUT) {
    config.orchestrator.timeout = parseInt(process.env.ORCHESTRATOR_TIMEOUT, 10);
  }

  // Batch analysis from environment variables
  if (process.env.BATCH_ENABLED !== undefined) {
    config.batch.enabled = process.env.BATCH_ENABLED === 'true';
  }
  if (process.env.BATCH_MAX_DOCUMENTS) {
    config.batch.maxDocumentsPerBatch = parseInt(process.env.BATCH_MAX_DOCUMENTS, 10);
  }
  if (process.env.BATCH_MAX_CONCURRENCY) {
    config.batch.maxConcurrency = parseInt(process.env.BATCH_MAX_CONCURRENCY, 10);
  }
  if (process.env.BATCH_DEFAULT_CONCURRENCY) {
    config.batch.defaultConcurrency = parseInt(process.env.BATCH_DEFAULT_CONCURRENCY, 10);
  }
  if (process.env.BATCH_LINT_POLL_INTERVAL) {
    config.batch.lintPollInterval = parseInt(process.env.BATCH_LINT_POLL_INTERVAL, 10);
  }
  if (process.env.BATCH_LINT_POLL_TIMEOUT) {
    config.batch.lintPollTimeout = parseInt(process.env.BATCH_LINT_POLL_TIMEOUT, 10);
  }

  // Override with CLI args (highest priority)
  const cliConfig = parseCliArgs();
  Object.assign(config, cliConfig);

  return config;
}

/**
 * Get log level name for display
 */
export function getLogLevelName(level: LogLevel): string {
  switch (level) {
    case LogLevel.DEBUG:
      return 'DEBUG';
    case LogLevel.INFO:
      return 'INFO';
    case LogLevel.WARN:
      return 'WARN';
    case LogLevel.ERROR:
      return 'ERROR';
  }
}
