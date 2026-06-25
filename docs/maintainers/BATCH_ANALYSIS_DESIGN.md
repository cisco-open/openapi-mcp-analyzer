# Batch Analysis Feature - Design Document

**Version:** 0.2.0  
**Date:** March 2, 2026  
**Status:** Design Approved  
**Target Release:** v0.8.0

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Use Cases](#use-cases)
3. [Architecture Decision: MCP Owns Batch (ADR)](#architecture-decision-mcp-owns-batch-adr)
4. [Proposed Design](#proposed-design)
5. [New MCP Tools](#new-mcp-tools)
6. [Batch Lifecycle](#batch-lifecycle)
7. [Internal Architecture](#internal-architecture)
8. [Configuration](#configuration)
9. [Error Handling & Resilience](#error-handling--resilience)
10. [Implementation Plan](#implementation-plan)
11. [Design Decisions Log](#design-decisions-log)

---

## Problem Statement

### The Pain Today

When reviewing large APIs with dozens or thousands of OpenAPI documents, a coding assistant must:

1. **Discover** documents (1 tool call via `list_documents` or `search_datastore`)
2. **For each document**, submit lint jobs (1 `lint_document` call per document per ruleset)
3. **Poll each job** for completion (3-10 `get_lint_status` calls per job)
4. **Collect results** when ready (1 `get_lint_results` call per completed job)
5. **Repeat** for additional analysis types (`validate_structure`, `get_statistics`, etc.)
6. **Aggregate** results manually across all documents

**Scale illustration:**  
For 50 documents × 2 rulesets × 5 poll cycles = **500+ tool calls** just for linting.  
Add structural validation + statistics = **650+ tool calls**.  
For 500 documents = **6,500+ tool calls**.

This forces coding assistants to write custom scripts, which:
- Are brittle and need refinement
- Don't handle concurrency well
- Miss edge cases (timeouts, partial failures, retries)
- Take long to develop and debug
- Are not reusable across sessions

### The Goal

Provide a native batch analysis capability in the MCP server that reduces the above to **3-5 tool calls** regardless of document count:

1. `create_batch` → Submit batch job (select documents + analyses)
2. `get_batch_status` → Poll once (server handles all per-document orchestration)
3. `get_batch_results` → Get aggregated results

---

## Use Cases

### UC-1: Organization-Wide Lint Audit
> "Lint all documents from organization 'Platform' using the oas-recommended ruleset"

- Select: all documents where `organization = 'Platform'`
- Lint: ruleset `oas-recommended`
- Output: aggregated pass/fail per document, top issues across all docs

### UC-2: Multi-Ruleset Quality Gate
> "Run oas-recommended and custom-ruleset rulesets against our 3 latest API specs"

- Select: 3 specific document IDs
- Lint: rulesets `oas-recommended` AND `custom-ruleset` (2 separate batches, or future multi-ruleset support)
- Output: per-document issue count per ruleset

### UC-3: Tag-Based Lint Review
> "Lint all APIs tagged 'v2-migration' to check readiness"

- Select: documents where tags include `v2-migration`
- Lint: default ruleset
- Output: per-document lint results, aggregate summary

### UC-4: Regression Check
> "Re-lint all documents that were uploaded in the last 24 hours"

- Select: documents where `uploadedAt > now - 24h`
- Lint: with `forceRun=true` to bypass cache
- Output: any regressions or new issues

### UC-5: Portfolio Lint Health
> "Give me a lint overview of all 200 APIs in our catalog"

- Select: all documents (latest versions only)
- Lint: default ruleset
- Output: aggregate dashboard (pass rate, top issues, error/warning distribution)

---

## Architecture Decision: MCP Owns Batch (ADR)

**Decision:** MCP server owns all batch orchestration. Spectify receives no batch-related changes — not now, not in the future.

**Status:** Decided  
**Date:** March 2, 2026

### Context

Batch analysis involves three concerns:
1. **Document selection** — choosing which documents to include
2. **Analysis orchestration** — running analyses (lint, validate, etc.) across documents
3. **Result aggregation** — combining results into useful summaries

The question was whether Spectify (the lint orchestrator) should handle batch orchestration, or whether MCP should own it entirely.

### Decision: MCP Owns Everything, Spectify Unchanged

MCP submits individual `POST /lint` calls to Spectify for each document — the same API it uses today. No bulk submission endpoint, no batch-aware Spectify APIs.

### Rationale

#### 1. Spectify is a linting engine, not a workflow orchestrator

Spectify's core competency is well-scoped: receive a documentId, load rules, execute lint, return results. Adding batch awareness (document selection, cross-job coordination, aggregated progress) would blur its single responsibility.

#### 2. Spectify doesn't know about documents

Spectify receives a documentId and resolves the document via shared filesystem. It has no search, filtering, or metadata capabilities. A batch endpoint would require it to either (a) duplicate MCP's document selection logic, or (b) accept pre-resolved document lists — which is exactly what MCP already does by submitting N jobs.

#### 3. The "bulk submission" optimization is negligible

A hypothetical `POST /lint/batch` endpoint would save N-1 HTTP calls. But HTTP overhead is ~5-10ms per call, while lint execution is 30-60s per document. For 50 documents, bulk submission saves ~250ms out of ~10 minutes total execution — a <0.05% improvement. The optimization isn't worth the architectural coupling.

#### 4. Spectify's worker pool already provides natural backpressure

When MCP submits 50 individual jobs, Spectify's job queue absorbs them and its 4-10 workers process at their own pace. A batch endpoint wouldn't make workers go faster — it just changes how jobs enter the queue.

#### 5. Coupling risk

If Spectify owned batch state, changes to batch lifecycle (adding analysis types, changing aggregation logic, cancellation semantics) would require coordinated changes across two services. With batch fully in MCP, it's a single-service concern.

#### 6. Graceful degradation stays simple

MCP already handles "Spectify unavailable" cleanly. With batch in MCP, a Spectify failure during batch means lint tasks fail while other analyses may succeed (in future versions). If batch was in Spectify, the entire batch feature goes down with Spectify.

#### 7. Simpler testing

Batch logic can be tested independently without Spectify running. Mock the SpectifyClient, test the orchestration.

### Consequences

- MCP makes N individual HTTP calls to Spectify (acceptable overhead)
- All batch-related code lives in MCP (single repository, single service)
- Spectify team has zero awareness of the batch feature
- Future batch enhancements (recurring schedules, templates, etc.) are purely MCP concerns

### Rejected Alternative: Spectify Batch Endpoint

A `POST /lint/batch` endpoint was considered for future optimization. It was rejected because:
- The performance benefit is negligible (~250ms for 50 docs)
- It introduces cross-service coupling for batch lifecycle
- Spectify's existing job queue already handles concurrent submissions efficiently
- The marginal benefit doesn't justify the architectural cost

---

### Responsibility Matrix

| Responsibility | Owner | Rationale |
|---|---|---|
| Document selection | MCP | MCP owns datastore and metadata |
| Batch lifecycle management | MCP | Batch is a user-facing workflow |
| Parallel lint submission | MCP | MCP decides concurrency, Spectify processes |
| Individual lint execution | Spectify | Core Spectify competency (unchanged) |
| Lint job polling | MCP | MCP polls Spectify's existing APIs |
| Result aggregation | MCP | MCP combines results for client |
| Batch state storage | MCP | In-memory, MCP-managed |
| Batch cancellation | MCP | MCP stops submitting, Spectify unaware |

---

## Proposed Design

### Core Concepts

#### Batch
A named, persistent job that runs one or more **analyses** against a **set of documents**.

```typescript
interface Batch {
  batchId: string;             // UUID
  name?: string;               // Optional human-readable name
  status: BatchStatus;         // 'created' | 'running' | 'completed' | 'failed' | 'cancelled' | 'partial'
  createdAt: string;           // ISO timestamp
  startedAt?: string;
  completedAt?: string;
  
  // What to lint
  documentIds: string[];        // Resolved at creation time from selection criteria
  rulesetName?: string;
  rulesetVersion?: string;
  lintOptions?: LintOptions;
  
  // Execution config
  concurrency: number;
  continueOnError: boolean;
  
  // Progress
  progress: BatchProgress;
  
  // Results (populated as lint jobs complete)
  results: Map<string, DocumentResult>;
}
```

#### Document Selection
Filter criteria to select which documents to include in the batch.

```typescript
interface DocumentSelection {
  // Explicit selection
  documentIds?: string[];       // Specific document IDs
  
  // Filter-based selection
  tags?: string[];              // Match documents with any of these tags
  organization?: string;        // Match by organization
  name?: string;                // Partial name match
  isLatest?: boolean;           // Only latest versions (default: true)
  
  // Time-based selection
  uploadedAfter?: string;       // ISO timestamp
  uploadedBefore?: string;      // ISO timestamp
  
  // Resolved at creation time
  // Server resolves filters → concrete document IDs when batch is created
}
```

#### Analysis Specification
What analyses to run on each document.

**v0.8.0 scope: Lint only.** Other analysis types (validate, stats, etc.) may be added in future versions but are not part of the initial release. Linting is the primary pain point that motivates this feature — it's the only async, long-running analysis that requires orchestration. Sync analyses like `validate_structure` or `get_statistics` are fast enough that MCP clients can call them individually without pain.

```typescript
type AnalysisType = 'lint';    // v0.8.0: lint only

// Future expansion (not in initial release):
// | 'validate_structure'
// | 'get_statistics'  
// | 'get_document_info'
// | 'get_security_schemes'
// | 'get_schemas'

interface AnalysisSpec {
  type: AnalysisType;
  
  // Lint-specific options
  rulesetName?: string;        // Which ruleset (default: server default)
  rulesetVersion?: string;     // Version
  lintOptions?: {
    forceRun?: boolean;        // Bypass cache
    severity?: 'error' | 'warn' | 'info' | 'hint';
  };
}
```

#### Batch Progress
Tracks overall and per-document lint progress.

```typescript
interface BatchProgress {
  totalDocuments: number;
  completedDocuments: number;
  failedDocuments: number;
  runningDocuments: number;
  pendingDocuments: number;
  
  percentage: number;          // 0-100
  estimatedTimeRemaining?: number; // milliseconds
  
  // Per-document status (compact, for includeDocumentDetails=true)
  documents?: DocumentTaskStatus[];
}

interface DocumentTaskStatus {
  documentId: string;
  documentName: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  jobId?: string;              // Spectify job ID (once submitted)
  error?: string;
}
```

#### Batch Results
Aggregated lint results across all documents.

```typescript
interface BatchResults {
  summary: BatchSummary;
  documents: DocumentResult[];
}

interface BatchSummary {
  totalDocuments: number;
  successfulDocuments: number;
  failedDocuments: number;
  
  // Lint summary
  lint: {
    totalIssues: number;
    errors: number;
    warnings: number;
    info: number;
    hints: number;
    topIssues: Array<{           // Most frequent issues across all docs
      code: string;
      message: string;
      severity: string;
      count: number;             // How many documents have this issue
    }>;
    passRate: number;            // % of documents with 0 errors
  };
}

interface DocumentResult {
  documentId: string;
  documentName: string;
  status: 'success' | 'failed';
  lint?: LintJobResult;          // Lint results (from Spectify)
  error?: string;                // Error message if failed
}
```

---

## New MCP Tools

> **Important: Ephemeral Batch State**  
> Batch state is held **in-memory only**. If the MCP server restarts or crashes, all active batches are lost. MCP clients must handle this gracefully — if a `get_batch_status` call returns "batch not found", the client should re-submit the batch. This is an intentional design choice: the datastore is reserved for document storage, and batch jobs are transient workflow artifacts, not persistent records.

### Tool 1: `create_batch`

Create and start a batch lint job.

```
create_batch(
  // Document selection (at least one required)
  documentIds?: string[],         // Specific IDs
  tags?: string[],                // Filter by tags
  organization?: string,          // Filter by org
  name?: string,                  // Filter by name (partial match)
  isLatest?: boolean,             // Latest versions only (default: true)
  uploadedAfter?: string,         // ISO timestamp filter
  uploadedBefore?: string,        // ISO timestamp filter
  
  // Lint configuration
  rulesetName?: string,           // Ruleset to use (default: server default)
  rulesetVersion?: string,        // Specific version
  lintOptions?: {
    forceRun?: boolean,           // Bypass cache
    severity?: 'error' | 'warn' | 'info' | 'hint'
  },
  
  // Options
  batchName?: string,             // Human-readable name
  concurrency?: number,           // Max parallel docs (default: 5)
  continueOnError?: boolean,      // Don't stop on failures (default: true)
) → {
  batchId: string,
  status: 'running',
  documentCount: number,          // How many documents matched
  estimatedDuration: string,
  message: string,
  note: string                    // "Batch state is in-memory only. Re-submit if server restarts."
}
```

**Example call:**
```json
{
  "organization": "Platform",
  "isLatest": true,
  "rulesetName": "oas-recommended",
  "batchName": "Platform Q1 2026 Audit"
}
```

### Tool 2: `get_batch_status`

Poll batch progress. Designed for efficient status checking.

> If the batch is not found (e.g., after a server restart), returns an error with `batchNotFound`. MCP clients should handle this by re-submitting the batch.

```
get_batch_status(
  batchId: string,
  includeDocumentDetails?: boolean  // Include per-doc status (default: false)
) → {
  batchId: string,
  batchName?: string,
  status: BatchStatus,
  progress: {
    percentage: number,
    completedDocuments: number,
    totalDocuments: number,
    failedDocuments: number,
    estimatedTimeRemaining?: number
  },
  // Only if includeDocumentDetails=true
  documents?: DocumentTaskStatus[]
}
```

### Tool 3: `get_batch_results`

Retrieve results after batch completes (or partial results while running).

```
get_batch_results(
  batchId: string,
  format?: 'summary' | 'full' | 'per-document',  // default: 'summary'
  documentId?: string,            // Get results for specific document
  page?: number,                  // Pagination for per-document results
  pageSize?: number
) → BatchResults
```

**Format options:**
- `summary` — Aggregate lint stats only (default, best for initial review)
- `full` — Summary + all per-document lint details (can be large)
- `per-document` — Paginated per-document lint results

### Tool 4: `list_batches`

List active and recent batches.

```
list_batches(
  status?: BatchStatus,           // Filter by status
  limit?: number,                 // Default: 20
  offset?: number
) → {
  batches: Array<{
    batchId: string,
    batchName?: string,
    status: BatchStatus,
    createdAt: string,
    completedAt?: string,
    documentCount: number,
    rulesetName?: string,
    progress: { percentage: number }
  }>,
  total: number
}
```

### Tool 5: `cancel_batch`

Cancel a running batch. Already-completed tasks are preserved.

```
cancel_batch(
  batchId: string
) → {
  batchId: string,
  status: 'cancelled',
  completedDocuments: number,
  cancelledDocuments: number,
  message: string
}
```

---

## Batch Lifecycle

```
                    create_batch()
                         │
                         ▼
                  ┌──────────────┐
                  │   CREATED    │  Documents resolved, tasks queued
                  └──────┬───────┘
                         │ Immediately transitions
                         ▼
                  ┌──────────────┐
             ┌───▶│   RUNNING    │◀─── get_batch_status() 
             │    └──┬───────┬───┘
             │       │       │
             │       │       │ All tasks done
             │       │       ▼
             │       │  ┌──────────────┐
             │       │  │  COMPLETED   │──── get_batch_results()
             │       │  └──────────────┘
             │       │
             │       │ Some tasks failed
             │       ▼
             │  ┌──────────────┐
             │  │   PARTIAL    │──── get_batch_results() (partial)
             │  └──────────────┘
             │
             │  cancel_batch()
             └─── ┌──────────────┐
                  │  CANCELLED   │──── get_batch_results() (partial)
                  └──────────────┘
                  
                  ┌──────────────┐
                  │   FAILED     │  All tasks failed / critical error
                  └──────────────┘
```

### Execution Flow (Internal)

```
create_batch() called
 │
 ├─ 1. Resolve document selection → concrete list of documentIds
 │     (query datastore with filters)
 │
 ├─ 2. Validate: Spectify available? If not → error (lint requires Spectify)
 │
 ├─ 3. Create batch record (in-memory Map)
 │
 ├─ 4. Start batch executor (background, non-blocking)
 │     │
 │     ├─ Process documents in parallel (up to concurrency limit)
 │     │   │
 │     │   └─ For each document:
 │     │       ├─ Submit lint job to Spectify (POST /lint)
 │     │       ├─ Poll lint status until completed (GET /lint/:jobId)
 │     │       └─ Collect lint results (GET /lint/:jobId/results)
 │     │
 │     ├─ Update batch progress (continuously)
 │     │
 │     └─ Finalize: compute aggregated lint summary
 │
 └─ 5. Return batchId to caller (immediately, before lint jobs finish)
```

---

## Internal Architecture

### New Components

```
src/
├── batch-manager.ts            # Batch lifecycle management + execution
│   ├── BatchManager class      # Create, track, cancel, execute batches  
│   └── BatchAggregator         # Computes lint summaries from per-doc results
```

**No new persistence layer.** Batch state lives in a `Map<string, Batch>` inside `BatchManager`. This is intentional:
- The datastore is architecturally reserved for document storage
- Batch jobs are transient workflow artifacts, not persistent records
- If the server restarts, MCP clients re-submit (communicated via tool descriptions)

### BatchManager Class (Core)

```typescript
class BatchManager {
  private batches: Map<string, Batch> = new Map();
  
  constructor(
    coordinator: DocumentCoordinator,
    spectifyClient: SpectifyClient,
    config: BatchConfig
  )
  
  // Lifecycle
  createBatch(spec: CreateBatchRequest): Promise<BatchInfo>
  getBatchStatus(batchId: string): BatchStatusResponse | null
  getBatchResults(batchId: string, options: ResultOptions): BatchResults | null
  listBatches(filter?: BatchFilter): BatchSummary[]
  cancelBatch(batchId: string): CancelResult | null
  
  // Internal (private)
  private executeBatch(batch: Batch): Promise<void>
  private lintDocument(docId: string, rulesetName?: string, options?: LintOptions): Promise<DocumentResult>
  private pollLintJob(jobId: string, timeout: number): Promise<LintJobResult>
  private aggregateResults(results: DocumentResult[]): BatchSummary
}
```

### Concurrency Model

```
Batch with 50 documents, concurrency=5:

Time ─────────────────────────────────────────────▶

Doc 1:  [===submit lint===][===poll===][done]
Doc 2:  [===submit lint===][===poll========][done]
Doc 3:  [===submit lint===][===poll===][done]
Doc 4:  [===submit lint===][===poll======][done]
Doc 5:  [===submit lint===][===poll===][done]
                                        │
Doc 6:  starts when any of 1-5 finishes ◀─┘
Doc 7:  ...
...
Doc 50: ...

Lint submission is fast (~10ms per HTTP call).
Lint execution is async (~30-60s per document).
Total time ≈ (50/5) × 60s = ~10 minutes for all 50.
```

### State Management (In-Memory)

Batch state lives in a `Map<string, Batch>` inside `BatchManager`:

```typescript
// In-memory batch storage
private batches: Map<string, Batch> = new Map();
```

**Lifecycle:**
- Created when `create_batch` is called
- Updated continuously as lint jobs complete
- Retained after completion (for result retrieval)
- Cleaned up after `resultRetention` period (default: 1 hour)
- **Lost on server restart** (by design)

**Memory considerations:**
- Each batch stores lint results per document
- For 500 documents with full lint results: ~10-50MB
- `maxActiveBatches` (default: 10) limits total memory usage
- Completed batch results auto-purged after retention period

---

## Configuration

### config.yaml additions

```yaml
# Batch analysis configuration
batch:
  enabled: true                    # Enable batch analysis tools
  maxDocumentsPerBatch: 500       # Safety limit
  maxConcurrency: 10              # Max parallel document processing
  defaultConcurrency: 5           # Default if not specified
  resultRetention: 3600000        # How long to keep completed batch results in memory (ms, default: 1h)
  maxActiveBatches: 10            # Max concurrent running batches
  lintPollInterval: 5000          # ms between lint status polls
  lintPollTimeout: 600000         # Max time to wait for a lint job (10 min)
```

### Environment variables

```
BATCH_ENABLED=true
BATCH_MAX_DOCUMENTS=500
BATCH_MAX_CONCURRENCY=10
BATCH_DEFAULT_CONCURRENCY=5
```

---

## Error Handling & Resilience

### Per-Document Failure Isolation

Individual document lint failures don't kill the batch (when `continueOnError=true`, which is the default):

```
Batch: 50 documents × lint
  ✅ Doc 1: lint completed (12 issues)
  ✅ Doc 2: lint completed (3 issues)
  ❌ Doc 3: lint failed (Spectify timeout)    ← recorded, batch continues
  ✅ Doc 4: lint completed (0 issues)
  ...
  ✅ Doc 50: lint completed (7 issues)

Status: PARTIAL (49/50 succeeded)
Results: Available for all 49 successful documents + error details for Doc 3
```

### Spectify Unavailability

Batch lint requires Spectify. Behavior:
- If Spectify is unavailable **at batch creation time** → `create_batch` returns error immediately
- If Spectify goes down **during batch execution** → in-flight lint polls fail, remaining documents marked as failed, batch completes as `partial`
- If Spectify recovers mid-batch → subsequently scheduled documents may succeed (depends on timing)

### Server Restart (In-Memory State)

All batch state is lost on server restart. This is **by design**:
- Tool descriptions clearly state: _"Batch state is in-memory only. If the server restarts, re-submit the batch."_
- MCP clients should handle `batchNotFound` errors from `get_batch_status` by re-submitting
- Lint results already completed before the restart remain available in Spectify's cache (if applicable)

### Concurrency Limits

Multiple protections prevent resource exhaustion:
- `maxActiveBatches` (default: 10) — max running batches at once
- `maxConcurrency` (default: 10, actual default: 5) — max parallel document lint jobs per batch
- `maxDocumentsPerBatch` (default: 500) — max documents in a single batch
- Spectify's own worker pool — natural backpressure on lint throughput
- `resultRetention` (default: 1h) — auto-cleanup of completed batch results from memory

---

## Implementation Plan

### Phase 1: Core Batch Engine + All 5 MCP Tools (v0.8.0)

1. **Types** — `BatchConfig`, `Batch`, `BatchProgress`, `BatchResults`, etc.
2. **Config** — Add `batch` section to `AppConfig`, `config.yaml`, env vars
3. **batch-manager.ts** — Core class: create, execute, poll, aggregate, cancel, list
4. **MCP tools** — Register all 5: `create_batch`, `get_batch_status`, `get_batch_results`, `list_batches`, `cancel_batch`
5. **Integration** — Wire BatchManager into `createMcpServerInstance()`
6. **Tests** — Bats integration tests for batch tools

**Components in detail:**

| File | What | Complexity |
|------|------|-----------|
| `src/config.ts` | Add `batch` config block | Low |
| `src/batch-manager.ts` | New file: BatchManager class | High |
| `src/mcp-streamable-server.ts` | Register 5 new tools | Medium |
| `config.yaml` | Add batch defaults | Low |
| `tests/test-batch.bats` | New test file | Medium |

**Estimated effort:** 4-6 days

### Phase 2: Polish & Edge Cases (v0.8.1)

1. **Auto-cleanup** — Timer to purge completed batches after retention period
2. **Better progress estimation** — Track per-document lint times for ETA calculation
3. **Result pagination** — Handle large result sets efficiently
4. **Lint-specific optimizations** — Deduplicate identical documents, cache awareness

**Estimated effort:** 2-3 days

### Phase 3: Future Enhancements (v0.9.0+)

1. **Additional analysis types** — Add validate_structure, get_statistics to batch
2. **Batch templates** — Saved configurations for recurring audits
3. **Export** — CSV/JSON export of batch results
4. **Scheduling** — Cron-like recurring batch execution
5. **Streaming progress** — SSE/notifications for real-time updates

---

## Design Decisions Log

All design decisions made during the design phase, with rationale.

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| D1 | Batch orchestration ownership | MCP server (no Spectify changes, ever) | Batch spans document selection + orchestration + aggregation. Spectify only knows linting. See [ADR](#architecture-decision-mcp-owns-batch-adr) for full reasoning. |
| D2 | State storage | In-memory only | Datastore is architecturally reserved for document storage. Batch jobs are transient workflow artifacts. Clients re-submit on server restart. |
| D3 | Analysis types (v0.8.0) | Lint only | Linting is the primary pain point — it's the only async, long-running analysis requiring orchestration. Sync analyses (validate, stats) are fast enough for individual tool calls. |
| D4 | MCP tools scope | All 5 tools | `list_batches` and `cancel_batch` are essential for production use with long-running batches. |
| D5 | Result format | Summary default, paginated drill-down | LLMs naturally work overview-first. Full results for 200+ docs would be overwhelming. Pagination via `get_batch_results(format='per-document')`. |
| D6 | Concurrency default | 5 parallel, max 10 | Conservative default. Spectify's worker pool (4-10 workers) provides natural backpressure. |
| D7 | Error handling | Continue on failure, report partial | Individual document failures shouldn't block the whole batch. `continueOnError=true` by default. |
| D8 | Spectify availability check | At batch creation time | Fail fast if Spectify is unavailable. Don't start a batch that can't run. |

---

## Summary

| Aspect | Decision |
|--------|----------|
| **Ownership** | MCP server owns all batch orchestration |
| **Spectify changes** | None (not now, not ever — see ADR) |
| **New MCP tools** | 5 tools: create_batch, get_batch_status, get_batch_results, list_batches, cancel_batch |
| **State storage** | In-memory only (lost on restart, by design) |
| **Analysis types** | Lint only (v0.8.0); extensible for future |
| **Concurrency** | Default 5, max 10 parallel documents |
| **Error handling** | Continue on failure, report partial results |
| **Result format** | Summary default, paginated drill-down |

### Tool Call Reduction

| Scenario | Before (Manual) | After (Batch) | Reduction |
|----------|-----------------|---------------|-----------|
| 50 docs × 1 lint | ~300 calls | 3 calls | **99%** |
| 50 docs × 2 rulesets | ~600 calls | 3 calls | **99.5%** |
| 500 docs × 1 lint | ~3,000 calls | 3 calls | **99.9%** |
