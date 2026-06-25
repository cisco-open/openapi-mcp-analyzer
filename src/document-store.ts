// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { parse as parseYAML } from 'yaml';
import { getLogger } from './logger.js';

export interface StoredDocument {
  id: string;
  filename: string;
  content: any; // Parsed OpenAPI document
  uploadedAt: Date;
  size: number;
  format: 'json' | 'yaml';
}

export class DocumentStore {
  private documents = new Map<string, StoredDocument>();
  private storageDir: string;
  private ttlMs: number;
  private logger = getLogger('store...');

  constructor(storageDir: string = './uploads', ttlHours: number = 24) {
    this.storageDir = storageDir;
    this.ttlMs = ttlHours * 60 * 60 * 1000;
    this.logger.debug(`DocumentStore initialized with storageDir=${storageDir}, ttlHours=${ttlHours}`);
  }

  async initialize(): Promise<void> {
    this.logger.debug(`Creating storage directory: ${this.storageDir}`);
    await fs.mkdir(this.storageDir, { recursive: true });
    this.logger.info(`Storage directory ready: ${this.storageDir}`);
  }

  async storeDocument(
    filename: string,
    content: string,
    format: 'json' | 'yaml'
  ): Promise<string> {
    const id = randomUUID();
    this.logger.debug(`Storing document: ${filename} (${format}, ${content.length} bytes)`);
    
    // Parse the content
    let parsed: any;
    try {
      if (format === 'json') {
        parsed = JSON.parse(content);
      } else {
        parsed = parseYAML(content);
      }
      this.logger.debug(`Document parsed successfully: ${id}`);
    } catch (error) {
      this.logger.error(`Failed to parse ${format.toUpperCase()}: ${error}`);
      throw new Error(`Failed to parse ${format.toUpperCase()}: ${error}`);
    }

    // Validate it's an OpenAPI document
    if (!parsed.openapi && !parsed.swagger) {
      this.logger.error(`Document validation failed: Not a valid OpenAPI/Swagger document`);
      throw new Error('Not a valid OpenAPI/Swagger document');
    }

    // Store in memory
    const doc: StoredDocument = {
      id,
      filename,
      content: parsed,
      uploadedAt: new Date(),
      size: content.length,
      format,
    };
    
    this.documents.set(id, doc);
    this.logger.info(`Document stored in memory: ${id} (${filename})`);

    // Optionally persist to disk for large documents
    if (content.length > 1024 * 1024) { // > 1MB
      const filePath = path.join(this.storageDir, `${id}.json`);
      this.logger.debug(`Persisting large document to disk: ${filePath}`);
      await fs.writeFile(filePath, JSON.stringify(parsed, null, 2));
      this.logger.info(`Large document persisted to disk: ${id} (${Math.round(content.length / (1024 * 1024))}MB)`);
    }

    // Schedule cleanup
    const ttlHours = this.ttlMs / (60 * 60 * 1000);
    this.logger.debug(`Scheduling cleanup for document ${id} in ${ttlHours} hours`);
    setTimeout(() => this.deleteDocument(id), this.ttlMs);

    return id;
  }

  getDocument(id: string): StoredDocument | undefined {
    this.logger.debug(`Retrieving document: ${id}`);
    const doc = this.documents.get(id);
    if (!doc) {
      this.logger.debug(`Document not found: ${id}`);
      return undefined;
    }

    // Check if expired
    const age = Date.now() - doc.uploadedAt.getTime();
    if (age > this.ttlMs) {
      this.logger.warn(`Document expired: ${id} (age: ${Math.round(age / (60 * 60 * 1000))} hours)`);
      this.deleteDocument(id);
      return undefined;
    }

    this.logger.debug(`Document retrieved: ${id}`);
    return doc;
  }

  async deleteDocument(id: string): Promise<void> {
    this.logger.info(`Deleting document: ${id}`);
    this.documents.delete(id);
    const filePath = path.join(this.storageDir, `${id}.json`);
    try {
      await fs.unlink(filePath);
      this.logger.debug(`Deleted document file from disk: ${filePath}`);
    } catch (error) {
      // File might not exist
      this.logger.debug(`No disk file to delete for document: ${id}`);
    }
  }

  listDocuments(): Array<Omit<StoredDocument, 'content'>> {
    return Array.from(this.documents.values()).map(({ content, ...rest }) => rest);
  }

  getStats() {
    return {
      totalDocuments: this.documents.size,
      totalSize: Array.from(this.documents.values()).reduce((sum, doc) => sum + doc.size, 0),
    };
  }
}
