# OpenAPI Datastore Design

**Version:** 1.0  
**Date:** November 20, 2025  
**Status:** Design Draft

## Executive Summary

This document outlines the transformation of the OpenAPI Analysis MCP Server from a **temporary analysis cache** into a **hybrid cache + persistent datastore architecture**. The system will maintain a performance-optimized in-memory cache (1-hour TTL) while systematically persisting all documents to a separate datastore (no expiry). This separation enables future architectural flexibility, such as moving the datastore to a separate process, network storage, or database.

**Key Principle**: Cache and Datastore are **architecturally distinct** to enable independent scaling and deployment.

## Current Architecture Overview

### Current State: Temporary Cache
```
┌─────────────────────────────────────────────────────────────┐
│              Current: Analysis-Focused System               │
└─────────────────────────────────────────────────────────────┘

Upload → Parse → Validate → Store in Memory → Auto-Delete (24h)
                                    ↓
                            Large files (>1MB)
                            cached to disk
                                    ↓
                            Deleted on TTL expiry
```

**Characteristics:**
- ✅ Fast analysis workflow
- ✅ No disk management complexity
- ❌ Documents disappear after 24 hours
- ❌ No versioning or history
- ❌ Not suitable for API catalog/registry
- ❌ No metadata beyond basic info

### Target State: Hybrid Cache + Persistent Datastore
```
┌─────────────────────────────────────────────────────────────┐
│         Target: Cache + Datastore Architecture              │
└─────────────────────────────────────────────────────────────┘

Upload → Parse → Validate → [1] Cache (1h TTL) → [2] Datastore (∞)
                                    ↓                    ↓
                            ┌──────────────┐    ┌─────────────────┐
                            │ Performance  │    │ Persistent      │
                            │ Cache        │    │ Datastore       │
                            │              │    │                 │
                            │ • In-memory  │    │ • All docs      │
                            │ • 1hr TTL    │    │ • Metadata      │
                            │ • Hot docs   │    │ • Versions      │
                            │              │    │ • Search index  │
                            └──────────────┘    │ • No expiry     │
                                    ↑            └─────────────────┘
                                    │                    ↓
                            Cache miss: reload    Separate storage
                            from datastore        (future: remote)
```

**Characteristics:**
- ✅ Performance: In-memory cache for frequently accessed docs
- ✅ Persistence: All documents stored permanently in datastore
- ✅ Separation: Cache and datastore are architecturally independent
- ✅ Flexibility: Datastore can be moved to separate process/storage later
- ✅ Version history tracking in datastore
- ✅ Rich metadata (tags, ownership, timestamps)
- ✅ TTL only on cache (1 hour), not on datastore

## Design Goals

### Primary Goals
1. **Systematic Persistence**: All uploaded documents persisted to datastore permanently
2. **Cache/Store Separation**: Clear architectural boundary between cache and datastore
3. **Performance**: In-memory cache (1h TTL) for frequently accessed documents
4. **Version Management**: Track multiple versions of the same API in datastore
5. **Metadata Enrichment**: Store additional context (tags, owner, description, etc.)
6. **Query Capabilities**: Search by name, version, tags, organization
7. **Future-Proof Architecture**: Datastore can be moved to separate process/storage
8. **Backward Compatibility**: Existing MCP tools continue to work

### Architectural Principles
- **Separation of Concerns**: Cache handles performance, datastore handles persistence
- **Cache Independence**: System works even if cache is empty (reload from datastore)
- **Datastore Portability**: Design allows moving datastore to network storage, database, or separate service
- **Single Process (MVP)**: Start with single process, but architecture supports future separation

### Non-Goals (Future Enhancements)
- Distributed cache (Redis, Memcached)
- Database backend (PostgreSQL, MongoDB)
- Full-text search across document content
- Authentication/authorization
- Real-time sync across instances

## Architecture Design

### Component Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│                   OpenAPI Datastore Server (Single Process)            │
├────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌────────────────┐          ┌─────────────────────────┐              │
│  │  HTTP Upload   │          │   MCP Server            │              │
│  │  API :3002     │          │   :3001                 │              │
│  │                │          │                         │              │
│  │  • Upload      │          │  • get_document_info    │              │
│  │  • Delete      │          │  • list_operations      │              │
│  │  • Update      │◀────────▶│  • search_operations    │              │
│  │  • List        │          │  • get_security_schemes │              │
│  │  • Search      │          │  • get_schemas          │              │
│  │  • Versioning  │          │  • validate_structure   │              │
│  └────────┬───────┘          │  • get_statistics       │              │
│           │                  │  • list_documents  (new)│              │
│           │                  │  • search_datastore(new)│              │
│           │                  └─────────────┬────────────┘              │
│           │                                │                           │
│           ▼                                ▼                           │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │                   Document Coordinator                          │  │
│  │  (Manages interaction between cache and datastore)             │  │
│  │                                                                 │  │
│  │  • getDocument(id) → Check cache, fallback to datastore       │  │
│  │  • storeDocument() → Write to datastore + cache               │  │
│  │  • updateDocument() → Update datastore, invalidate cache      │  │
│  │  • deleteDocument() → Delete from both                        │  │
│  └───────────────────┬────────────────────┬────────────────────────┘  │
│                      │                    │                            │
│                      ▼                    ▼                            │
│  ┌────────────────────────────┐  ┌──────────────────────────────┐    │
│  │   Performance Cache        │  │   Persistent Datastore       │    │
│  │   (DocumentCache)          │  │   (DatastoreManager)         │    │
│  │                            │  │                              │    │
│  │  • In-memory Map           │  │  • CRUD operations           │    │
│  │  • 1-hour TTL              │  │  • Version control           │    │
│  │  • LRU eviction            │  │  • Metadata management       │    │
│  │  • Hot documents only      │  │  • Search indexing           │    │
│  │  • Transparent reload      │  │  • No TTL (permanent)        │    │
│  │                            │  │                              │    │
│  │  Storage: Memory only      │  │  Storage: Disk (portable)    │    │
│  └────────────────────────────┘  └──────────────┬───────────────┘    │
│                                                  │                     │
│                                                  ▼                     │
│                          ┌─────────────────────────────────────────┐  │
│                          │   Persistent Storage Layer              │  │
│                          │   (Future: Can move to network/DB)      │  │
│                          │                                         │  │
│                          │  ┌──────────┐  ┌──────────┐  ┌───────┐ │  │
│                          │  │documents/│  │metadata. │  │search-│ │  │
│                          │  │  *.json  │  │  json    │  │index  │ │  │
│                          │  │          │  │          │  │ .json │ │  │
│                          │  │ Parsed   │  │ Versions │  │       │ │  │
│                          │  │ OpenAPI  │  │ Tags     │  │ Name  │ │  │
│                          │  │ Content  │  │ Owners   │  │ Org   │ │  │
│                          │  │          │  │ Times    │  │ Tags  │ │  │
│                          │  └──────────┘  └──────────┘  └───────┘ │  │
│                          └─────────────────────────────────────────┘  │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

                    Future: Datastore can be extracted
                           ↓
    ┌──────────────────────────────────────────────────────┐
    │  Separate Datastore Service (Future Architecture)    │
    │  • Network API (gRPC/REST)                          │
    │  • Database backend (PostgreSQL)                    │
    │  • Distributed storage (S3)                         │
    │  • Shared across multiple MCP instances             │
    └──────────────────────────────────────────────────────┘
```

### Storage Structure

```
./datastore/                          # Persistent storage (can be relocated)
├── documents/                        # Parsed OpenAPI documents
│   ├── {uuid-1}.json                # Document content (parsed)
│   ├── {uuid-2}.json
│   └── {uuid-3}.json
│
├── metadata.json                     # Document metadata index
│   └── {
│       "uuid-1": {
│         "id": "uuid-1",
│         "name": "Pet Store API",
│         "version": "1.0.0",
│         "uploadedAt": "2025-11-20T...",
│         "updatedAt": "2025-11-20T...",
│         "filename": "petstore.yaml",
│         "format": "yaml",
│         "size": 52428,
│         "tags": ["retail", "public"],
│         "owner": "api-team@company.com",
│         "organization": "Engineering",
│         "description": "REST API for pet store",
│         "previousVersions": [],
│         "checksum": "sha256:abc123..."
│       }
│     }
│
└── search-index.json                 # Search acceleration index
    └── {
      "byName": {
        "pet store": ["uuid-1"],
        "inventory": ["uuid-2", "uuid-3"]
      },
      "byOrg": {
        "engineering": ["uuid-1", "uuid-2"],
        "sales": ["uuid-3"]
      },
      "byTag": {
        "public": ["uuid-1"],
        "internal": ["uuid-2"]
      }
    }

NOTE: No separate cache directory - cache is in-memory only
      This allows datastore to be moved to:
      • Network mount (NFS, S3)
      • Database (PostgreSQL, MongoDB)
      • Separate service (REST/gRPC API)
```

### Data Model

#### Document Metadata (Enhanced)

```typescript
interface DocumentMetadata {
  // Core identifiers
  id: string;                    // UUID
  name: string;                  // Human-readable name
  version: string;               // Semantic version from OpenAPI
  
  // Upload info
  uploadedAt: Date;              // First upload timestamp
  updatedAt: Date;               // Last update timestamp
  filename: string;              // Original filename
  format: 'json' | 'yaml';       // Source format
  size: number;                  // Size in bytes
  checksum: string;              // SHA-256 hash for deduplication
  
  // Classification
  tags: string[];                // User-defined tags
  owner: string;                 // Owner email/team
  organization: string;          // Organization/department
  description: string;           // Optional description
  
  // Versioning
  previousVersions: string[];    // Array of previous document IDs
  isLatest: boolean;             // True for latest version
  
  // OpenAPI metadata (extracted)
  openApiVersion: string;        // "3.0.0", "3.1.0", "2.0"
  title: string;                 // From OpenAPI info.title
  apiVersion: string;            // From OpenAPI info.version
  servers: string[];             // Server URLs
  
  // Statistics (cached for performance)
  stats: {
    operationCount: number;
    schemaCount: number;
    securitySchemeCount: number;
    tagCount: number;
  };
}
```

#### Stored Document (Enhanced)

```typescript
interface StoredDocument {
  id: string;
  content: any;                  // Parsed OpenAPI document
  metadata: DocumentMetadata;
}
```

### Key Differences from Current Implementation

| Aspect | Current (Cache Only) | New (Cache + Datastore) |
|--------|---------------------|-------------------------|
| **Architecture** | Single cache layer | Dual: Cache + Datastore |
| **Cache TTL** | 24 hours | 1 hour (reload from datastore) |
| **Persistence** | Optional (>1MB only) | Always persisted to datastore |
| **Datastore TTL** | N/A | No expiry (permanent) |
| **Metadata** | Minimal (filename, size, format) | Rich (tags, owner, versions, etc.) |
| **Versioning** | None | Full version history in datastore |
| **Search** | By document ID only | By name, tags, org, version |
| **Storage Dir** | `./uploads` | `./datastore` (relocatable) |
| **Cache Storage** | Memory + disk | Memory only |
| **Datastore Storage** | N/A | Disk/DB (abstracted) |
| **Metadata Store** | In-memory Map | Persistent JSON file |
| **Index** | None | Search index for fast queries |
| **Cache Miss** | Document gone | Reload from datastore |
| **Separation** | Tightly coupled | Cache and store independent |

## Implementation Plan

### Phase 1: Dual-Layer Architecture (Single Process)

**Goal:** Implement cache + datastore separation while keeping single-process architecture

#### Step 1.1: Create DatastoreManager Class

**File:** `src/datastore-manager.ts` (new file)

**Responsibilities:**
- Persistent storage of all documents (no TTL)
- Metadata management
- Version control
- Search indexing
- **No caching** - pure storage layer

```typescript
/**
 * DatastoreManager - Persistent storage layer (NO caching)
 * 
 * Responsibilities:
 * - Store documents permanently (no TTL)
 * - Manage metadata and versions
 * - Provide search/query capabilities
 * - Abstract storage backend (file system, future: DB)
 * 
 * Design principle: This is ONLY storage, not cache
 */

import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { parse as parseYAML } from 'yaml';

export interface DocumentMetadata {
  id: string;
  name: string;
  version: string;
  uploadedAt: Date;
  updatedAt: Date;
  filename: string;
  format: 'json' | 'yaml';
  size: number;
  checksum: string;
  tags: string[];
  owner?: string;
  organization?: string;
  description?: string;
  previousVersions: string[];
  isLatest: boolean;
  openApiVersion: string;
  title: string;
  apiVersion: string;
  servers: string[];
  stats: {
    operationCount: number;
    schemaCount: number;
    securitySchemeCount: number;
    tagCount: number;
  };
}

export interface StoredDocument {
  id: string;
  content: any;
  metadata: DocumentMetadata;
}

export class DatastoreManager {
  private dataDir: string;
  private documentsDir: string;
  private metadataPath: string;
  private searchIndexPath: string;
  private quotaBytes: number; // Storage quota in bytes
  
  // In-memory caches
  private metadata = new Map<string, DocumentMetadata>();
  private searchIndex: SearchIndex = {
    byName: {},
    byOrg: {},
    byTag: {},
    byVersion: {}
  };

  constructor(dataDir: string = './datastore', quotaGB: number = 10) {
    this.dataDir = dataDir;
    this.documentsDir = path.join(dataDir, 'documents');
    this.metadataPath = path.join(dataDir, 'metadata.json');
    this.searchIndexPath = path.join(dataDir, 'search-index.json');
    this.quotaBytes = quotaGB * 1024 * 1024 * 1024; // Convert GB to bytes
  }

  async initialize(): Promise<void> {
    // Create directory structure
    await fs.mkdir(this.documentsDir, { recursive: true });
    
    // Load or create metadata
    await this.loadMetadata();
    
    // Build search index
    await this.loadSearchIndex();
  }

  async storeDocument(
    content: string,
    format: 'json' | 'yaml',
    options: {
      filename: string;
      name?: string;
      tags?: string[];
      owner?: string;
      organization?: string;
      description?: string;
    }
  ): Promise<string> {
    // Check storage quota before storing
    const currentSize = this.getCurrentStorageSize();
    const newDocSize = content.length;
    
    if (currentSize + newDocSize > this.quotaBytes) {
      const usagePercent = Math.round((currentSize / this.quotaBytes) * 100);
      throw new Error(
        `Storage quota exceeded: ${usagePercent}% used (${Math.round(currentSize / (1024 * 1024 * 1024))}GB / ${Math.round(this.quotaBytes / (1024 * 1024 * 1024))}GB). ` +
        `Cannot store document of size ${Math.round(newDocSize / (1024 * 1024))}MB.`
      );
    }
    
    // Warn at 80% capacity
    if (currentSize + newDocSize > this.quotaBytes * 0.8) {
      const usagePercent = Math.round(((currentSize + newDocSize) / this.quotaBytes) * 100);
      console.warn(
        `⚠️  Storage quota warning: ${usagePercent}% used. Consider running cleanup script.`
      );
    }
    
    // Parse content
    const parsed = this.parseContent(content, format);
    
    // Extract metadata from OpenAPI
    const extractedMeta = this.extractOpenAPIMetadata(parsed);
    
    // Generate checksum
    const checksum = this.calculateChecksum(content);
    
    // Check for duplicates
    const existing = this.findByChecksum(checksum);
    if (existing) {
      return existing.id; // Return existing document ID
    }
    
    // Create document ID
    const id = randomUUID();
    
    // Create metadata
    const metadata: DocumentMetadata = {
      id,
      name: options.name || extractedMeta.title || options.filename,
      version: extractedMeta.apiVersion,
      uploadedAt: new Date(),
      updatedAt: new Date(),
      filename: options.filename,
      format,
      size: content.length,
      checksum,
      tags: options.tags || [],
      owner: options.owner,
      organization: options.organization,
      description: options.description,
      previousVersions: [],
      isLatest: true,
      ...extractedMeta,
      stats: this.calculateStats(parsed)
    };
    
    // Save document to disk
    await this.saveDocument(id, parsed);
    
    // Update metadata
    this.metadata.set(id, metadata);
    await this.saveMetadata();
    
    // Update search index
    this.updateSearchIndex(metadata);
    await this.saveSearchIndex();
    
    return id;
  }

  async getDocument(id: string): Promise<StoredDocument | undefined> {
    const metadata = this.metadata.get(id);
    if (!metadata) return undefined;
    
    const content = await this.loadDocument(id);
    if (!content) return undefined;
    
    return { id, content, metadata };
  }

  async updateDocument(
    id: string,
    content: string,
    format: 'json' | 'yaml',
    options: Partial<DocumentMetadata>
  ): Promise<void> {
    // Create new version
    const newId = await this.storeDocument(content, format, {
      filename: options.filename || 'updated.yaml',
      name: options.name,
      tags: options.tags,
      owner: options.owner,
      organization: options.organization,
      description: options.description
    });
    
    // Link as new version
    const newMeta = this.metadata.get(newId)!;
    newMeta.previousVersions = [id];
    
    // Mark old version as not latest
    const oldMeta = this.metadata.get(id);
    if (oldMeta) {
      oldMeta.isLatest = false;
    }
    
    await this.saveMetadata();
  }

  async deleteDocument(id: string): Promise<void> {
    // Remove document file
    const docPath = path.join(this.documentsDir, `${id}.json`);
    await fs.unlink(docPath);
    
    // Remove from metadata
    const meta = this.metadata.get(id);
    this.metadata.delete(id);
    await this.saveMetadata();
    
    // Update search index
    if (meta) {
      this.removeFromSearchIndex(meta);
      await this.saveSearchIndex();
    }
  }

  searchDocuments(query: {
    name?: string;
    tags?: string[];
    organization?: string;
    version?: string;
    isLatest?: boolean;
  }): DocumentMetadata[] {
    let results = Array.from(this.metadata.values());
    
    if (query.name) {
      const lowerName = query.name.toLowerCase();
      results = results.filter(m => 
        m.name.toLowerCase().includes(lowerName) ||
        m.title.toLowerCase().includes(lowerName)
      );
    }
    
    if (query.tags && query.tags.length > 0) {
      results = results.filter(m =>
        query.tags!.some(tag => m.tags.includes(tag))
      );
    }
    
    if (query.organization) {
      results = results.filter(m =>
        m.organization?.toLowerCase().includes(query.organization!.toLowerCase())
      );
    }
    
    if (query.version) {
      results = results.filter(m => m.version === query.version);
    }
    
    if (query.isLatest !== undefined) {
      results = results.filter(m => m.isLatest === query.isLatest);
    }
    
    return results;
  }

  listDocuments(options: {
    limit?: number;
    offset?: number;
    sortBy?: 'name' | 'uploadedAt' | 'updatedAt';
    sortOrder?: 'asc' | 'desc';
  } = {}): DocumentMetadata[] {
    let docs = Array.from(this.metadata.values());
    
    // Sort
    const sortBy = options.sortBy || 'uploadedAt';
    const sortOrder = options.sortOrder || 'desc';
    docs.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = a.name.localeCompare(b.name);
      } else if (sortBy === 'uploadedAt') {
        cmp = a.uploadedAt.getTime() - b.uploadedAt.getTime();
      } else if (sortBy === 'updatedAt') {
        cmp = a.updatedAt.getTime() - b.updatedAt.getTime();
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    
    // Paginate
    const offset = options.offset || 0;
    const limit = options.limit || docs.length;
    return docs.slice(offset, offset + limit);
  }

  // Helper methods
  private parseContent(content: string, format: 'json' | 'yaml'): any {
    if (format === 'json') {
      return JSON.parse(content);
    } else {
      return parseYAML(content);
    }
  }

  private extractOpenAPIMetadata(doc: any) {
    return {
      openApiVersion: doc.openapi || doc.swagger || 'unknown',
      title: doc.info?.title || 'Untitled API',
      apiVersion: doc.info?.version || '0.0.0',
      servers: (doc.servers || []).map((s: any) => s.url)
    };
  }

  private calculateChecksum(content: string): string {
    return 'sha256:' + createHash('sha256').update(content).digest('hex');
  }

  private calculateStats(doc: any): DocumentMetadata['stats'] {
    const paths = doc.paths || {};
    let operationCount = 0;
    
    for (const path in paths) {
      for (const method in paths[path]) {
        if (['get', 'post', 'put', 'delete', 'patch', 'options', 'head'].includes(method)) {
          operationCount++;
        }
      }
    }
    
    const schemas = doc.components?.schemas || doc.definitions || {};
    const securitySchemes = doc.components?.securitySchemes || doc.securityDefinitions || {};
    const tags = doc.tags || [];
    
    return {
      operationCount,
      schemaCount: Object.keys(schemas).length,
      securitySchemeCount: Object.keys(securitySchemes).length,
      tagCount: tags.length
    };
  }

  private findByChecksum(checksum: string): DocumentMetadata | undefined {
    return Array.from(this.metadata.values()).find(m => m.checksum === checksum);
  }

  private async saveDocument(id: string, content: any): Promise<void> {
    const filePath = path.join(this.documentsDir, `${id}.json`);
    await fs.writeFile(filePath, JSON.stringify(content, null, 2));
  }

  private async loadDocument(id: string): Promise<any> {
    const filePath = path.join(this.documentsDir, `${id}.json`);
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content);
  }

  private async loadMetadata(): Promise<void> {
    try {
      const content = await fs.readFile(this.metadataPath, 'utf-8');
      const data = JSON.parse(content);
      
      // Convert date strings back to Date objects
      for (const [id, meta] of Object.entries(data)) {
        const m = meta as any;
        m.uploadedAt = new Date(m.uploadedAt);
        m.updatedAt = new Date(m.updatedAt);
        this.metadata.set(id, m as DocumentMetadata);
      }
    } catch (error) {
      // File doesn't exist yet, start with empty metadata
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }

  private async saveMetadata(): Promise<void> {
    const data = Object.fromEntries(this.metadata);
    await fs.writeFile(this.metadataPath, JSON.stringify(data, null, 2));
  }

  private async loadSearchIndex(): Promise<void> {
    try {
      const content = await fs.readFile(this.searchIndexPath, 'utf-8');
      this.searchIndex = JSON.parse(content);
    } catch (error) {
      // Build from scratch
      this.rebuildSearchIndex();
    }
  }

  private async saveSearchIndex(): Promise<void> {
    await fs.writeFile(this.searchIndexPath, JSON.stringify(this.searchIndex, null, 2));
  }

  private updateSearchIndex(meta: DocumentMetadata): void {
    // Index by name
    const nameKey = meta.name.toLowerCase();
    if (!this.searchIndex.byName[nameKey]) {
      this.searchIndex.byName[nameKey] = [];
    }
    if (!this.searchIndex.byName[nameKey].includes(meta.id)) {
      this.searchIndex.byName[nameKey].push(meta.id);
    }
    
    // Index by organization
    if (meta.organization) {
      const orgKey = meta.organization.toLowerCase();
      if (!this.searchIndex.byOrg[orgKey]) {
        this.searchIndex.byOrg[orgKey] = [];
      }
      if (!this.searchIndex.byOrg[orgKey].includes(meta.id)) {
        this.searchIndex.byOrg[orgKey].push(meta.id);
      }
    }
    
    // Index by tags
    for (const tag of meta.tags) {
      const tagKey = tag.toLowerCase();
      if (!this.searchIndex.byTag[tagKey]) {
        this.searchIndex.byTag[tagKey] = [];
      }
      if (!this.searchIndex.byTag[tagKey].includes(meta.id)) {
        this.searchIndex.byTag[tagKey].push(meta.id);
      }
    }
    
    // Index by version
    const versionKey = meta.version.toLowerCase();
    if (!this.searchIndex.byVersion[versionKey]) {
      this.searchIndex.byVersion[versionKey] = [];
    }
    if (!this.searchIndex.byVersion[versionKey].includes(meta.id)) {
      this.searchIndex.byVersion[versionKey].push(meta.id);
    }
  }

  private removeFromSearchIndex(meta: DocumentMetadata): void {
    // Remove from all indexes
    const nameKey = meta.name.toLowerCase();
    if (this.searchIndex.byName[nameKey]) {
      this.searchIndex.byName[nameKey] = this.searchIndex.byName[nameKey].filter(id => id !== meta.id);
    }
    
    if (meta.organization) {
      const orgKey = meta.organization.toLowerCase();
      if (this.searchIndex.byOrg[orgKey]) {
        this.searchIndex.byOrg[orgKey] = this.searchIndex.byOrg[orgKey].filter(id => id !== meta.id);
      }
    }
    
    for (const tag of meta.tags) {
      const tagKey = tag.toLowerCase();
      if (this.searchIndex.byTag[tagKey]) {
        this.searchIndex.byTag[tagKey] = this.searchIndex.byTag[tagKey].filter(id => id !== meta.id);
      }
    }
  }

  private rebuildSearchIndex(): void {
    this.searchIndex = { byName: {}, byOrg: {}, byTag: {}, byVersion: {} };
    for (const meta of this.metadata.values()) {
      this.updateSearchIndex(meta);
    }
  }

  private getCurrentStorageSize(): number {
    // Sum all document sizes from metadata
    let totalSize = 0;
    for (const meta of this.metadata.values()) {
      totalSize += meta.size;
    }
    return totalSize;
  }

  getStats() {
    const currentSize = this.getCurrentStorageSize();
    const usagePercent = Math.round((currentSize / this.quotaBytes) * 100);
    
    return {
      totalDocuments: this.metadata.size,
      totalSizeBytes: currentSize,
      totalSizeGB: currentSize / (1024 * 1024 * 1024),
      quotaBytes: this.quotaBytes,
      quotaGB: this.quotaBytes / (1024 * 1024 * 1024),
      usagePercent,
      availableBytes: this.quotaBytes - currentSize,
      availableGB: (this.quotaBytes - currentSize) / (1024 * 1024 * 1024),
    };
  }
}

interface SearchIndex {
  byName: { [key: string]: string[] };
  byOrg: { [key: string]: string[] };
  byTag: { [key: string]: string[] };
  byVersion: { [key: string]: string[] };
}
```

#### Step 1.2: Create DocumentCache Class

**File:** `src/document-cache.ts` (new file)

**Responsibilities:**
- In-memory caching only (1-hour TTL)
- LRU eviction when memory limit reached
- Transparent reload from datastore on cache miss
- **No persistence** - pure performance layer

```typescript
/**
 * DocumentCache - In-memory performance layer (NO persistence)
 * 
 * Responsibilities:
 * - Cache frequently accessed documents in memory
 * - 1-hour TTL (not configurable for consistency)
 * - Automatic reload from datastore on miss
 * - LRU eviction to manage memory
 * 
 * Design principle: This is ONLY cache, not storage
 */

import { DocumentMetadata, StoredDocument } from './datastore-manager.js';

interface CacheEntry {
  document: StoredDocument;
  cachedAt: Date;
  lastAccessedAt: Date;
  accessCount: number;
}

export class DocumentCache {
  private cache = new Map<string, CacheEntry>();
  private readonly TTL_MS = 60 * 60 * 1000; // 1 hour
  private readonly MAX_SIZE: number; // Max documents in cache (default: 100)
  
  constructor(maxSize: number = 100) {
    this.MAX_SIZE = maxSize;
    // Start cleanup timer
    this.startCleanupTimer();
  }

  get(id: string): StoredDocument | undefined {
    const entry = this.cache.get(id);
    if (!entry) {
      return undefined; // Cache miss
    }

    // Check TTL
    const age = Date.now() - entry.cachedAt.getTime();
    if (age > this.TTL_MS) {
      this.cache.delete(id);
      return undefined; // Expired
    }

    // Update access stats
    entry.lastAccessedAt = new Date();
    entry.accessCount++;

    return entry.document;
  }

  set(id: string, document: StoredDocument): void {
    // Evict LRU if cache is full
    if (this.cache.size >= this.MAX_SIZE) {
      this.evictLRU();
    }

    this.cache.set(id, {
      document,
      cachedAt: new Date(),
      lastAccessedAt: new Date(),
      accessCount: 1,
    });
  }

  invalidate(id: string): void {
    this.cache.delete(id);
  }

  clear(): void {
    this.cache.clear();
  }

  getStats() {
    return {
      size: this.cache.size,
      maxSize: this.MAX_SIZE,
      ttlHours: this.TTL_MS / (60 * 60 * 1000),
    };
  }

  private evictLRU(): void {
    let oldestId: string | null = null;
    let oldestTime = Date.now();

    for (const [id, entry] of this.cache) {
      if (entry.lastAccessedAt.getTime() < oldestTime) {
        oldestTime = entry.lastAccessedAt.getTime();
        oldestId = id;
      }
    }

    if (oldestId) {
      this.cache.delete(oldestId);
    }
  }

  private startCleanupTimer(): void {
    setInterval(() => {
      const now = Date.now();
      for (const [id, entry] of this.cache) {
        const age = now - entry.cachedAt.getTime();
        if (age > this.TTL_MS) {
          this.cache.delete(id);
        }
      }
    }, 5 * 60 * 1000); // Check every 5 minutes
  }
}
```

#### Step 1.3: Create DocumentCoordinator Class

**File:** `src/document-coordinator.ts` (new file)

**Responsibilities:**
- Coordinate between cache and datastore
- Handle cache misses (reload from datastore)
- Provide unified API to HTTP/MCP layers
- Orchestrate writes (datastore first, then cache)

```typescript
/**
 * DocumentCoordinator - Orchestrates cache and datastore
 * 
 * Responsibilities:
 * - Unified API for document operations
 * - Cache-aside pattern: check cache, fallback to datastore
 * - Write-through: write to datastore, then cache
 * - Invalidation: remove from cache on update/delete
 */

import { DatastoreManager, DocumentMetadata, StoredDocument } from './datastore-manager.js';
import { DocumentCache } from './document-cache.js';
import { getLogger } from './logger.js';

export class DocumentCoordinator {
  private datastore: DatastoreManager;
  private cache: DocumentCache;
  private logger = getLogger('coord.');

  constructor(datastoreDir: string, cacheMaxSize: number = 100) {
    this.datastore = new DatastoreManager(datastoreDir);
    this.cache = new DocumentCache(cacheMaxSize);
  }

  async initialize(): Promise<void> {
    await this.datastore.initialize();
    this.logger.info('DocumentCoordinator initialized');
  }

  /**
   * Get document - Cache-aside pattern
   * 1. Check cache
   * 2. On miss, load from datastore
   * 3. Populate cache
   */
  async getDocument(id: string): Promise<StoredDocument | undefined> {
    // Try cache first
    let doc = this.cache.get(id);
    if (doc) {
      this.logger.debug(`Cache HIT: ${id}`);
      return doc;
    }

    // Cache miss - load from datastore
    this.logger.debug(`Cache MISS: ${id} - loading from datastore`);
    doc = await this.datastore.getDocument(id);
    if (!doc) {
      this.logger.debug(`Document not found in datastore: ${id}`);
      return undefined;
    }

    // Populate cache
    this.cache.set(id, doc);
    return doc;
  }

  /**
   * Store document - Write-through pattern
   * 1. Write to datastore (source of truth)
   * 2. Populate cache
   */
  async storeDocument(
    content: string,
    format: 'json' | 'yaml',
    options: {
      filename: string;
      name?: string;
      tags?: string[];
      owner?: string;
      organization?: string;
      description?: string;
    }
  ): Promise<string> {
    this.logger.debug(`Storing document: ${options.filename}`);
    
    // Write to datastore first (source of truth)
    const id = await this.datastore.storeDocument(content, format, options);
    
    // Load into cache
    const doc = await this.datastore.getDocument(id);
    if (doc) {
      this.cache.set(id, doc);
    }
    
    this.logger.info(`Document stored: ${id}`);
    return id;
  }

  /**
   * Update document - Write-through + invalidation
   * 1. Update datastore (creates new version)
   * 2. Invalidate old version in cache
   * 3. Load new version into cache
   */
  async updateDocument(
    id: string,
    content: string,
    format: 'json' | 'yaml',
    options: Partial<DocumentMetadata>
  ): Promise<string> {
    this.logger.debug(`Updating document: ${id}`);
    
    // Update datastore (creates new version)
    const newId = await this.datastore.updateDocument(id, content, format, options);
    
    // Invalidate old version
    this.cache.invalidate(id);
    
    // Load new version into cache
    const doc = await this.datastore.getDocument(newId);
    if (doc) {
      this.cache.set(newId, doc);
    }
    
    this.logger.info(`Document updated: ${id} → ${newId}`);
    return newId;
  }

  /**
   * Delete document - Write-through + invalidation
   * 1. Delete from datastore
   * 2. Invalidate cache
   */
  async deleteDocument(id: string): Promise<void> {
    this.logger.debug(`Deleting document: ${id}`);
    
    // Delete from datastore
    await this.datastore.deleteDocument(id);
    
    // Invalidate cache
    this.cache.invalidate(id);
    
    this.logger.info(`Document deleted: ${id}`);
  }

  /**
   * Search operations - Always query datastore (source of truth)
   * Cache is for document content only, not search
   */
  searchDocuments(query: any): DocumentMetadata[] {
    return this.datastore.searchDocuments(query);
  }

  listDocuments(options: any): DocumentMetadata[] {
    return this.datastore.listDocuments(options);
  }

  getStats() {
    return {
      cache: this.cache.getStats(),
      datastore: this.datastore.getStats?.() || { message: 'Stats not implemented' },
    };
  }
}
```

#### Step 1.4: Update Configuration

**File:** `src/config.ts` - Add new configuration options

```typescript
export interface AppConfig {
  logLevel: LogLevel;
  uploadPort: number;
  mcpPort: number;
  
  // Datastore configuration (persistent storage)
  datastoreDir: string;           // Changed from 'storageDir': './datastore'
  enableVersioning: boolean;      // Track document versions (default: true)
  enableDeduplication: boolean;   // Skip duplicate uploads (default: true)
  datastoreQuotaGB: number;       // Max storage size in GB (default: 10)
  
  // Cache configuration (performance layer)
  cacheTtlHours: number;         // Cache TTL (fixed at 1 hour, not configurable)
  cacheMaxSize: number;          // Max documents in cache (default: 100)
}

const DEFAULT_CONFIG: AppConfig = {
  logLevel: LogLevel.DEBUG,
  uploadPort: 3002,
  mcpPort: 3001,
  
  // Datastore (permanent storage)
  datastoreDir: './datastore',
  enableVersioning: true,
  enableDeduplication: true,
  datastoreQuotaGB: 10,          // 10GB max storage
  
  // Cache (1-hour TTL, in-memory only)
  cacheTtlHours: 1,              // Fixed at 1 hour
  cacheMaxSize: 100,             // Max 100 documents in cache
};

// Note: documentTtlHours REMOVED - no longer applicable
//       Cache TTL is fixed at 1 hour
//       Datastore has no TTL (permanent storage)
```

#### Step 1.5: Update Index (Main Entry Point)

**File:** `src/index.ts` - Replace DocumentStore with DocumentCoordinator

```typescript
import { DocumentCoordinator } from './document-coordinator.js';
import { OpenAPIAnalyzer } from './analyzer.js';
import { OpenAPIExtractor } from './extractor.js';
import { createUploadServer } from './upload-server.js';
import { createStreamableHTTPMCPServer } from './mcp-streamable-server.js';
import { loadConfig } from './config.js';

const config = await loadConfig();

// Create coordinator (manages cache + datastore)
const coordinator = new DocumentCoordinator(config.datastoreDir);
await coordinator.initialize();

// Create analyzers
const analyzer = new OpenAPIAnalyzer();
const extractor = new OpenAPIExtractor();

// Start servers (pass coordinator instead of documentStore)
const uploadServer = await createUploadServer(coordinator, config.uploadPort);
const mcpServer = await createStreamableHTTPMCPServer(
  coordinator,
  analyzer,
  extractor,
  config.mcpPort
);

console.log('✅ Cache + Datastore architecture initialized');
console.log(`   Cache: In-memory (1h TTL)`);
console.log(`   Datastore: ${config.datastoreDir}`);
```

#### Step 1.6: Update Upload Server API

**File:** `src/upload-server.ts` - Update to use DocumentCoordinator

```typescript
import { DocumentCoordinator } from './document-coordinator.js';

export async function createUploadServer(
  coordinator: DocumentCoordinator,  // Changed from DocumentStore
  port: number
) {
  const fastify = Fastify({ logger: true });

  // Enhance upload endpoint to accept metadata
  fastify.post('/upload', async (request, reply) => {
    const metadata = {
      filename: request.headers['x-filename'] as string,
      name: request.headers['x-api-name'] as string,
      tags: (request.headers['x-tags'] as string)?.split(',') || [],
      owner: request.headers['x-owner'] as string,
      organization: request.headers['x-organization'] as string,
      description: request.headers['x-description'] as string,
    };
    
    // Coordinator handles both datastore write + cache population
    const id = await coordinator.storeDocument(content, format, metadata);
    
    return { success: true, documentId: id };
  });

  // Search endpoint (queries datastore)
  fastify.post('/search', async (request, reply) => {
    const query = request.body as SearchQuery;
    const results = coordinator.searchDocuments(query);
    return { results };
  });

  // Update endpoint (datastore + cache invalidation)
  fastify.put('/documents/:id', async (request, reply) => {
    const { id } = request.params;
    const content = await request.body;
    const newId = await coordinator.updateDocument(id, content, format, metadata);
    return { success: true, documentId: newId };
  });

  // Stats endpoint (shows cache + datastore stats)
  fastify.get('/stats', async (request, reply) => {
    return coordinator.getStats();
  });

  await fastify.listen({ port, host: '0.0.0.0' });
  return fastify;
}
```

#### Step 1.7: Update MCP Server

**File:** `src/mcp-streamable-server.ts` - Update to use DocumentCoordinator + add new tools

```typescript
// New tool: list_documents
{
  name: 'list_documents',
  description: 'List all stored OpenAPI documents with metadata',
  inputSchema: {
    type: 'object',
    properties: {
      limit: { type: 'number', description: 'Max results (default: 50)' },
      offset: { type: 'number', description: 'Pagination offset' },
      sortBy: { 
        type: 'string', 
        enum: ['name', 'uploadedAt', 'updatedAt'],
        description: 'Sort field'
      },
      sortOrder: {
        type: 'string',
        enum: ['asc', 'desc'],
        description: 'Sort order'
      }
    }
  }
}

// New tool: search_datastore
{
  name: 'search_datastore',
  description: 'Search for OpenAPI documents by name, tags, organization, or version',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'API name (partial match)' },
      tags: { 
        type: 'array', 
        items: { type: 'string' },
        description: 'Filter by tags'
      },
      organization: { type: 'string', description: 'Filter by organization' },
      version: { type: 'string', description: 'Filter by version' },
      isLatest: { type: 'boolean', description: 'Only latest versions' }
    }
  }
}

// New tool: get_document_versions
{
  name: 'get_document_versions',
  description: 'Get version history for a document',
  inputSchema: {
    type: 'object',
    properties: {
      documentId: { type: 'string', description: 'Document ID' }
    },
    required: ['documentId']
  }
}
```

### Phase 2: Migration Strategy

#### Migration from Current System

**Current state:**
- `./uploads/` directory with `*.json` files
- DocumentStore class with 24-hour TTL
- No metadata, no versioning

**Target state:**
- `./datastore/` directory structure
- DocumentCoordinator with cache + datastore
- Rich metadata, versioning support

#### Migration Tool

**File:** `scripts/migrate-to-datastore.ts` (new file)

```bash
npm run migrate

# What it does:
# 1. Scans ./uploads/*.json
# 2. Creates ./datastore/documents/ structure
# 3. Generates metadata.json from file timestamps
# 4. Builds initial search index
# 5. Validates migration
# 6. (Optionally) Backs up ./uploads
```

#### Cleanup Scripts

**File:** `scripts/cleanup-versions.ts` (new file)

Manual script to remove old document versions:

```bash
# Dry run - show what would be deleted
npm run cleanup:versions -- --dry-run

# Keep last 5 versions per document
npm run cleanup:versions -- --keep=5

# Delete versions older than 30 days (keep latest)
npm run cleanup:versions -- --older-than=30d

# Combine: keep 10 versions OR keep if newer than 90 days
npm run cleanup:versions -- --keep=10 --older-than=90d

# Delete only non-latest versions older than 180 days
npm run cleanup:versions -- --non-latest --older-than=180d --dry-run
```

**Script features:**
- Always preserves latest version (isLatest: true)
- Reports storage space that will be reclaimed
- Safe mode: requires confirmation unless `--yes` flag
- Logs all deletions to `./datastore/cleanup.log`

#### Migration Steps (Zero Downtime)

1. **Backup existing data:**
   ```bash
   cp -r ./uploads ./uploads.backup
   ```

2. **Run migration tool:**
   ```bash
   npm run migrate
   ```

3. **Update configuration:**
   ```yaml
   # config.yaml
   datastoreDir: ./datastore  # Changed from storageDir
   # Remove: documentTtlHours (no longer used)
   ```

4. **Test new system:**
   ```bash
   npm run dev
   # Verify all documents accessible
   # Check stats endpoint: curl http://localhost:3002/stats
   ```

5. **Deploy to production:**
   ```bash
   npm start
   ```

6. **Clean up (after validation):**
   ```bash
   rm -rf ./uploads.backup
   ```

#### Backward Compatibility

**Breaking changes:**
- Configuration property renamed: `storageDir` → `datastoreDir`
- `documentTtlHours` removed (cache TTL fixed at 1 hour, datastore permanent)
- Directory structure changed: `./uploads/` → `./datastore/`

**Non-breaking:**
- All existing MCP tools work identically
- HTTP API endpoints unchanged
- Document IDs remain UUIDs
- Upload API accepts same parameters

### Phase 3: Future Enhancements (Enabled by Separation)

The cache/datastore separation enables future architectural evolution:

#### 3.1: Move Datastore to Separate Process

**Goal:** Run datastore as independent service

```
┌─────────────────┐         ┌──────────────────────┐
│  MCP Server     │         │  Datastore Service   │
│  (with cache)   │────────▶│  (gRPC/REST API)     │
│                 │  HTTP   │                      │
│  • Cache (1h)   │         │  • Documents         │
│  • Analyzer     │         │  • Metadata          │
│  • MCP tools    │         │  • Versioning        │
└─────────────────┘         │  • Search            │
                            └──────────────────────┘
```

**Benefits:**
- Scale datastore independently
- Multiple MCP instances share datastore
- Upgrade datastore without MCP downtime

#### 3.2: Move Datastore to Database

**Goal:** Replace file-based storage with PostgreSQL/MongoDB

```typescript
// DatastoreManager interface stays the same
// Implementation changes from files to DB

class DatabaseDatastoreManager implements IDatastoreManager {
  async storeDocument(...) {
    // INSERT INTO documents ...
  }
  
  async getDocument(id: string) {
    // SELECT * FROM documents WHERE id = ?
  }
  
  // ... rest of interface
}
```

**Benefits:**
- ACID transactions
- Better query performance
- Built-in replication
- Backup/restore tools

#### 3.3: Move Datastore to S3/Object Storage

**Goal:** Use cloud storage for documents

```typescript
class S3DatastoreManager implements IDatastoreManager {
  async storeDocument(...) {
    // s3.putObject(...)
  }
  
  async getDocument(id: string) {
    // s3.getObject(...)
  }
}
```

**Benefits:**
- Unlimited storage
- Built-in redundancy
- CDN integration
- Cost-effective

#### 3.4: Distributed Cache (Redis)

**Goal:** Share cache across multiple MCP instances

```typescript
class RedisDocumentCache implements IDocumentCache {
  // Same interface, Redis backend
}
```

**Benefits:**
- Cache shared across instances
- Survive process restarts
- Pub/sub for invalidation

#### 3.5: Advanced Features (Post-Separation)

1. **Full-Text Search** (Elasticsearch)
   - Search within document content
   - Faceted search
   - Relevance ranking

2. **Authentication & Authorization**
   - API keys, OAuth
   - RBAC (who can access which APIs)
   - Audit logs

3. **Versioning Enhancements**
   - Diff between versions
   - Breaking change detection
   - Changelog generation

4. **API Catalog UI**
   - Web interface
   - Visual diff viewer
   - Documentation portal

**All enabled by the cache/datastore separation!**

## API Changes

### New HTTP Endpoints

```
POST   /upload              # Enhanced with metadata headers
PUT    /documents/:id       # Update document (creates new version)
POST   /search              # Search datastore
GET    /documents/:id/versions  # Get version history
```

### New MCP Tools

```
list_documents         # List all documents with pagination
search_datastore       # Search by name/tags/org/version
get_document_versions  # Get version history
```

### Enhanced Metadata

Upload now accepts optional headers:
```bash
curl -X POST http://localhost:3002/upload \
  -H "Content-Type: application/x-yaml" \
  -H "X-Filename: petstore.yaml" \
  -H "X-API-Name: Pet Store API" \
  -H "X-Tags: retail,public,v1" \
  -H "X-Owner: api-team@company.com" \
  -H "X-Organization: Engineering" \
  -H "X-Description: REST API for pet store management" \
  --data-binary @petstore.yaml
```

## Configuration Changes

### New config.yaml Options

```yaml
# Log level (unchanged)
logLevel: INFO

# Server ports (unchanged)
uploadPort: 3002
mcpPort: 3001

# Datastore configuration (persistent storage)
datastoreDir: ./datastore         # Changed from 'storageDir'
enableVersioning: true            # Track version history
enableDeduplication: true         # Skip duplicate uploads (by checksum)
datastoreQuotaGB: 10              # Max storage size (10GB)

# Cache configuration (performance layer)
cacheTtlHours: 1                  # Fixed at 1 hour (not configurable)
cacheMaxSize: 100                 # Max documents in cache

# REMOVED:
# documentTtlHours - No longer applicable
#   - Cache TTL is fixed at 1 hour
#   - Datastore has no TTL (permanent)
```

### Environment Variables

```bash
# Datastore
export DATASTORE_DIR=./datastore

# Cache
export CACHE_TTL_HOURS=1          # Fixed at 1 hour
export CACHE_MAX_SIZE=100

# REMOVED:
# DOCUMENT_TTL_HOURS - No longer used
```

## Testing Strategy

### Unit Tests

```typescript
// test/datastore-manager.test.ts
describe('DatastoreManager', () => {
  test('stores document with metadata', async () => {
    const ds = new DatastoreManager('./test-datastore');
    await ds.initialize();
    
    const id = await ds.storeDocument(content, 'yaml', {
      filename: 'test.yaml',
      name: 'Test API',
      tags: ['test'],
      organization: 'TestOrg'
    });
    
    const doc = await ds.getDocument(id);
    expect(doc).toBeDefined();
    expect(doc.metadata.name).toBe('Test API');
    expect(doc.metadata.tags).toContain('test');
  });
  
  test('searches documents by tags', async () => {
    const results = ds.searchDocuments({ tags: ['retail'] });
    expect(results.length).toBeGreaterThan(0);
  });
  
  test('tracks version history', async () => {
    // Upload v1
    const v1Id = await ds.storeDocument(v1Content, 'yaml', { filename: 'api-v1.yaml' });
    
    // Update to v2
    await ds.updateDocument(v1Id, v2Content, 'yaml', { filename: 'api-v2.yaml' });
    
    // Check versions
    const v1 = await ds.getDocument(v1Id);
    expect(v1.metadata.isLatest).toBe(false);
  });
});
```

### Integration Tests

Update `tests/test-tools.bats` to include:

```bash
@test "list_documents returns all documents" {
  # Upload multiple documents
  # Call list_documents MCP tool
  # Verify results
}

@test "search_datastore filters by tags" {
  # Upload docs with different tags
  # Search by tag
  # Verify only matching docs returned
}

@test "version history is tracked" {
  # Upload document
  # Update document
  # Get version history
  # Verify both versions present
}
```

## Rollout Plan

### Development Phase (Weeks 1-2)
- [ ] Implement DatastoreManager class
- [ ] Update configuration system
- [ ] Add new MCP tools
- [ ] Write unit tests

### Testing Phase (Week 3)
- [ ] Update integration tests
- [ ] Test migration from cache mode
- [ ] Performance testing
- [ ] Documentation updates

### Beta Deployment (Week 4)
- [ ] Deploy to staging environment
- [ ] Gather feedback
- [ ] Fix bugs
- [ ] Performance tuning

### Production Release (Week 5)
- [ ] Migration guide for existing users
- [ ] Release notes
- [ ] Deploy to production
- [ ] Monitor metrics

## Success Metrics

### Functional Metrics
- ✅ 100% of uploaded documents persisted
- ✅ Version history maintained for all updates
- ✅ Search queries return results in <100ms
- ✅ Zero data loss during migration

### Performance Metrics
- ✅ Upload latency <500ms (for files <10MB)
- ✅ Query latency <100ms
- ✅ Storage overhead <2x document size
- ✅ Memory usage <500MB for 1000 documents

### Quality Metrics
- ✅ All existing MCP tools continue to work
- ✅ 100% test coverage for new code
- ✅ Zero regressions in existing functionality

## Documentation Updates

### Files to Update
- `README.md` - Update architecture description
- `ARCHITECTURE.md` - Add datastore layer diagram
- `docs/QUICKSTART.md` - Update upload examples
- `AGENTS.md` - Update for AI agents
- `CHANGELOG.md` - Document breaking changes

### New Documentation
- `docs/DATASTORE.md` - Datastore usage guide
- `docs/MIGRATION.md` - Migration from cache to datastore
- `docs/VERSIONING.md` - Version management guide

## Security Considerations

### Data Protection
- Checksums prevent corruption
- File permissions restrict access
- Optional encryption at rest (future)

### Access Control
- Currently: No authentication (single-process)
- Future: API keys, OAuth, RBAC

### Audit Trail
- Upload timestamps tracked
- Update history maintained
- Optional audit log (future)

## Architecture Decision Records

### ADR-001: Cache/Datastore Separation

**Decision:** Separate cache (1h TTL, in-memory) from datastore (permanent, disk)

**Rationale:**
- Enables moving datastore to separate process/storage later
- Clear separation of concerns (performance vs persistence)
- Cache can be replaced with Redis without changing datastore
- Datastore can be replaced with DB without changing cache

**Trade-offs:**
- More complexity than single-layer
- Need to coordinate writes/invalidations
- Two layers to monitor/debug

**Alternatives considered:**
- Single cache layer with optional persistence → Tightly coupled
- Always read from disk → Performance issues

### ADR-002: 1-Hour Cache TTL (Not Configurable)

**Decision:** Cache TTL fixed at 1 hour (not configurable)

**Rationale:**
- Simplifies configuration (one less knob)
- 1 hour balances memory usage vs reload frequency
- Avoids confusion with old 24-hour documentTtlHours
- Cache is transparent (reload from datastore if needed)

**Trade-offs:**
- Less flexible for specific use cases
- Can't tune per environment

**Alternatives considered:**
- Configurable TTL → More complexity, confusion with old config
- No TTL → Memory unbounded growth

### ADR-003: File-Based Datastore (MVP)

**Decision:** Use JSON files for datastore (not database)

**Rationale:**
- No external dependencies (PostgreSQL, etc.)
- Easy to inspect/debug (files are human-readable)
- Simple backup (copy directory)
- Good for MVP, small-medium scale

**Trade-offs:**
- Not suitable for high-concurrency writes
- No ACID transactions
- Manual locking needed for concurrent access

**Alternatives considered:**
- SQLite → Adds dependency, but better for concurrency
- PostgreSQL → Requires setup, overkill for MVP

**Future:** Can switch to database by implementing IDatastoreManager interface

## Resolved Design Decisions

### ✅ 1. Backup Strategy
**Decision:** No automated backup scripts in MVP
- Users can backup manually: `cp -r ./datastore ./datastore.backup`
- Future: Can add `npm run backup` script if needed
- Documentation will include backup best practices

### ✅ 2. Storage Quota
**Decision:** 10GB default quota (configurable)
- Config: `datastoreQuotaGB: 10`
- Warning at 80% (8GB), error at 100% (10GB)
- Upload rejected when quota exceeded
- Stats endpoint shows current usage

### ✅ 3. Version Retention
**Decision:** Manual cleanup via script (not automatic)
- Provide `npm run cleanup:versions` script
- Script options:
  - `--dry-run` - Show what would be deleted
  - `--keep=N` - Keep last N versions per document (default: 10)
  - `--older-than=30d` - Delete versions older than 30 days
  - `--non-latest` - Only delete non-latest versions
- Example: `npm run cleanup:versions -- --keep=5 --dry-run`
- Users run manually to control retention

### ✅ 4. Cache Warming
**Decision:** Cache starts empty on startup
- No pre-loading of documents
- First request for document loads from datastore
- Cache fills naturally as documents are accessed
- Trade-off accepted: Slower first access, faster startup

### Open Question (Deferred to Implementation)
**Conflict Resolution**: How to handle concurrent updates?
- **MVP Decision:** Last-write-wins
- File system operations are atomic (rename is atomic on most systems)
- Future enhancement: Optimistic locking with version numbers

## Conclusion

This design transforms the OpenAPI Analysis MCP Server from a temporary cache into a **hybrid cache + persistent datastore architecture**. Key benefits:

### Architecture Benefits
✅ **Performance:** In-memory cache (1h TTL) for frequently accessed documents  
✅ **Persistence:** All documents stored permanently in datastore  
✅ **Separation:** Cache and datastore are architecturally independent  
✅ **Flexibility:** Datastore can be moved to separate process/storage/database later  
✅ **Versioning:** Full version history tracking  
✅ **Search:** Rich metadata and search capabilities  

### Design Principles
1. **Cache and datastore are distinct layers** (enables future separation)
2. **Cache is performance-only** (1h TTL, in-memory, LRU eviction)
3. **Datastore is persistence-only** (no TTL, permanent storage)
4. **Coordinator orchestrates** (cache-aside, write-through patterns)
5. **Single process MVP** (but architecture supports distribution)

### Migration Path
- Simple migration from existing `./uploads` to `./datastore`
- Minimal breaking changes (config property renamed)
- All existing MCP tools continue to work

### Future Flexibility
The cache/datastore separation enables:
- Moving datastore to separate service (gRPC/REST API)
- Replacing file storage with database (PostgreSQL, MongoDB)
- Moving datastore to cloud storage (S3, Azure Blob)
- Sharing cache across instances (Redis)
- Independent scaling of cache vs storage

**Next Steps:**
1. ✅ Review and confirm design decisions
2. Resolve open questions (backup strategy, storage limits, etc.)
3. Create implementation tasks breakdown
4. Begin Phase 1: Implement DatastoreManager, DocumentCache, DocumentCoordinator
5. Set up test environment
6. Write migration tool

---

**Document History:**
- 2025-11-20: Initial draft (v1.0) - Single datastore layer
- 2025-11-20: Major revision (v2.0) - Hybrid cache + datastore architecture
