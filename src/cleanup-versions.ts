#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Cleanup script for managing document versions in the OpenAPI datastore.
 * 
 * Usage:
 *   npm run cleanup-versions -- [options]
 *   node build/scripts/cleanup-versions.js [options]
 * 
 * Options:
 *   --dry-run           Show what would be deleted without actually deleting
 *   --keep=N            Keep N most recent versions per document (default: 5)
 *   --older-than=Nd     Delete versions older than N days (e.g., --older-than=30d)
 *   --datastore=PATH    Path to datastore directory (default: ./datastore)
 *   --help              Show this help message
 * 
 * Examples:
 *   # Preview what would be deleted (keep 3 versions per doc)
 *   npm run cleanup-versions -- --dry-run --keep=3
 * 
 *   # Delete versions older than 90 days
 *   npm run cleanup-versions -- --older-than=90d
 * 
 *   # Keep only 2 most recent versions per document
 *   npm run cleanup-versions -- --keep=2
 * 
 *   # Combine: keep 5 versions AND delete anything older than 180 days
 *   npm run cleanup-versions -- --keep=5 --older-than=180d
 */

import { readFileSync, writeFileSync, unlinkSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';

// ES module __filename equivalent
const __filename = fileURLToPath(import.meta.url);

interface DocumentMetadata {
  id: string;
  name: string;
  version: string;
  filename: string;
  format: string;
  size: number;
  uploadedAt: string;
  tags?: string[];
  owner?: string;
  organization?: string;
  description?: string;
  isLatest: boolean;
  previousVersions?: Array<{
    id: string;
    version: string;
    uploadedAt: string;
    size: number;
  }>;
}

interface CleanupOptions {
  dryRun: boolean;
  keep?: number;
  olderThanDays?: number;
  datastorePath: string;
}

interface CleanupStats {
  documentsProcessed: number;
  versionsDeleted: number;
  bytesFreed: number;
  errors: string[];
}

function parseArgs(): CleanupOptions {
  const args = process.argv.slice(2);
  const options: CleanupOptions = {
    dryRun: false,
    datastorePath: './datastore'
  };

  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      console.log(readFileSync(__filename, 'utf-8').split('\n').slice(1, 32).join('\n'));
      process.exit(0);
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('--keep=')) {
      options.keep = parseInt(arg.split('=')[1], 10);
    } else if (arg.startsWith('--older-than=')) {
      const match = arg.match(/--older-than=(\d+)d/);
      if (match) {
        options.olderThanDays = parseInt(match[1], 10);
      } else {
        console.error('Invalid --older-than format. Use: --older-than=30d');
        process.exit(1);
      }
    } else if (arg.startsWith('--datastore=')) {
      options.datastorePath = arg.split('=')[1];
    } else {
      console.error(`Unknown option: ${arg}`);
      console.error('Use --help for usage information');
      process.exit(1);
    }
  }

  // Validate options
  if (options.keep !== undefined && options.keep < 1) {
    console.error('--keep must be at least 1');
    process.exit(1);
  }

  if (options.olderThanDays !== undefined && options.olderThanDays < 1) {
    console.error('--older-than must be at least 1 day');
    process.exit(1);
  }

  if (!options.keep && !options.olderThanDays) {
    console.error('Must specify at least one of: --keep or --older-than');
    console.error('Use --help for usage information');
    process.exit(1);
  }

  return options;
}

function loadMetadata(datastorePath: string): Record<string, DocumentMetadata> {
  const metadataPath = join(datastorePath, 'metadata.json');
  
  if (!existsSync(metadataPath)) {
    console.error(`Metadata file not found: ${metadataPath}`);
    process.exit(1);
  }

  try {
    const content = readFileSync(metadataPath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error(`Failed to read metadata: ${error}`);
    process.exit(1);
  }
}

function saveMetadata(datastorePath: string, metadata: Record<string, DocumentMetadata>): void {
  const metadataPath = join(datastorePath, 'metadata.json');
  writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
}

function deleteDocumentFile(datastorePath: string, documentId: string): void {
  const docPath = join(datastorePath, 'documents', `${documentId}.json`);
  if (existsSync(docPath)) {
    unlinkSync(docPath);
  }
}

function cleanupVersions(options: CleanupOptions): CleanupStats {
  const stats: CleanupStats = {
    documentsProcessed: 0,
    versionsDeleted: 0,
    bytesFreed: 0,
    errors: []
  };

  const metadata = loadMetadata(options.datastorePath);
  const cutoffDate = options.olderThanDays
    ? new Date(Date.now() - options.olderThanDays * 24 * 60 * 60 * 1000)
    : null;

  // Group documents by name (all versions of same API)
  const documentsByName = new Map<string, DocumentMetadata[]>();
  
  for (const doc of Object.values(metadata)) {
    const existing = documentsByName.get(doc.name) || [];
    existing.push(doc);
    documentsByName.set(doc.name, existing);
  }

  // Process each document's versions
  for (const [name, docs] of documentsByName.entries()) {
    stats.documentsProcessed++;
    
    // Sort by uploadedAt descending (newest first)
    docs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());

    const toDelete: DocumentMetadata[] = [];

    // Apply --keep filter
    if (options.keep !== undefined && docs.length > options.keep) {
      // Keep the N newest, mark rest for deletion
      toDelete.push(...docs.slice(options.keep));
    }

    // Apply --older-than filter
    if (cutoffDate) {
      for (const doc of docs) {
        const uploadDate = new Date(doc.uploadedAt);
        if (uploadDate < cutoffDate && !toDelete.includes(doc)) {
          toDelete.push(doc);
        }
      }
    }

    // Delete marked versions
    for (const doc of toDelete) {
      // Never delete the latest version
      if (doc.isLatest) {
        console.warn(`⚠️  Skipping latest version: ${name} v${doc.version} (${doc.id})`);
        continue;
      }

      stats.versionsDeleted++;
      stats.bytesFreed += doc.size;

      console.log(
        `${options.dryRun ? '[DRY RUN] Would delete' : 'Deleting'}: ${name} v${doc.version} ` +
        `(${formatBytes(doc.size)}, uploaded ${new Date(doc.uploadedAt).toISOString()})`
      );

      if (!options.dryRun) {
        try {
          // Delete document file
          deleteDocumentFile(options.datastorePath, doc.id);
          
          // Remove from metadata
          delete metadata[doc.id];
        } catch (error) {
          const errorMsg = `Failed to delete ${doc.id}: ${error}`;
          stats.errors.push(errorMsg);
          console.error(`❌ ${errorMsg}`);
        }
      }
    }
  }

  // Save updated metadata (only if not dry run and no errors)
  if (!options.dryRun && stats.errors.length === 0) {
    saveMetadata(options.datastorePath, metadata);
  }

  return stats;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function main() {
  const options = parseArgs();

  console.log('🧹 OpenAPI Datastore Version Cleanup');
  console.log('====================================');
  console.log(`Datastore: ${options.datastorePath}`);
  console.log(`Mode: ${options.dryRun ? 'DRY RUN (no changes)' : 'LIVE (will delete)'}`);
  if (options.keep) console.log(`Keep: ${options.keep} newest versions per document`);
  if (options.olderThanDays) console.log(`Delete: Versions older than ${options.olderThanDays} days`);
  console.log('');

  const stats = cleanupVersions(options);

  console.log('');
  console.log('Summary');
  console.log('-------');
  console.log(`Documents processed: ${stats.documentsProcessed}`);
  console.log(`Versions deleted: ${stats.versionsDeleted}`);
  console.log(`Space freed: ${formatBytes(stats.bytesFreed)}`);
  
  if (stats.errors.length > 0) {
    console.log(`Errors: ${stats.errors.length}`);
    console.error('\nErrors encountered:');
    stats.errors.forEach(err => console.error(`  - ${err}`));
    process.exit(1);
  }

  if (options.dryRun) {
    console.log('\n💡 This was a dry run. Use without --dry-run to actually delete.');
  } else {
    console.log('\n✅ Cleanup completed successfully');
  }
}

main();
