## Version 0.8.1 - 2026-03-03


PATCH release with 6 changes.

- **Breaking Changes**: 0
- **New**: 0 features added
- **Updates**: 6 features changed
- **Deleted**: 0 features removed

This release focuses on maintenance and improvements.

### Summary

#### Tools (6)

**Updates:**
- [Tool `extract_operations`](#extract_operations): description changed
- [Tool `lint_document`](#lint_document): description changed
- [Tool `get_lint_status`](#get_lint_status): description changed
- [Tool `get_lint_results`](#get_lint_results): description changed
- [Tool `create_batch`](#create_batch): description changed
- [Tool `get_batch_results`](#get_batch_results): description changed

---

### Detailed Changes

#### Tools

##### `extract_operations`

- description changed

  | Before | After |
  |--------|-------|
  | Extract detailed operation information from an OpenAPI document with pagination support. Returns comprehensive metadata about each API operation including summary, description, operationId, parameters, request body, responses, tags, and deprecation status. Useful for LLMs to evaluate API summaries using smaller, paginated datasets. Supports both OpenAPI 3.x and Swagger 2.0. | Purpose: Extract detailed operation metadata from an OpenAPI document with pagination and filtering. Returns comprehensive info per operation (summary, operationId, parameters, request body, responses, tags, deprecation). Supports OpenAPI 3.x and Swagger 2.0.<br><br>Use when:<br>- You need full operation details beyond what list_operations provides<br>- Paginating through a large API to evaluate operations in batches<br>- Filtering operations by method, tag, or deprecation status<br><br>Behavior:<br>- Paginated: page starts at 1, page_size defaults to 50 (max 200)<br>- Filters (method, tag, deprecated) are applied before pagination<br>- Without filters, uses optimized built-in pagination; with filters, paginates filtered results<br><br>Returns:<br>- operations array with full metadata per operation<br>- Pagination envelope: page, page_size, total_pages, total_operations, has_next_page, has_previous_page |


##### `lint_document`

- description changed

  | Before | After |
  |--------|-------|
  | Submit an OpenAPI document for asynchronous linting analysis using Spectify. Returns a job ID for polling status and results. Linting may take 30-60 seconds for large documents. | Purpose: Submit an OpenAPI document for asynchronous linting. Returns a job ID to poll with get_lint_status, then retrieve results with get_lint_results.<br><br>Use when:<br>- Linting a single document against a specific or default ruleset<br>- You need the job ID for status polling<br><br>Behavior:<br>- Asynchronous: returns immediately with a job ID; linting runs in background (30-60s for large docs)<br>- Cached: identical requests return the cached job ID unless options.forceRun=true<br>- Capacity: under high load, returns error "ServerAtCapacity" with retryAfter (seconds). Wait and resubmit.<br>- For bulk linting (>5 documents), prefer create_batch which manages concurrency and retries internally.<br><br>Returns:<br>- jobId, status, rulesetName, rulesetVersion on success<br>- ServerAtCapacity error with retryAfter, activeJobs, maxJobs under load |


##### `get_lint_status`

- description changed

  | Before | After |
  |--------|-------|
  | Get the current status and progress of a lint job. Use this to poll job completion after submitting with lint_document. | Purpose: Check the progress of a lint job submitted via lint_document.<br><br>Use when:<br>- Polling after lint_document returns a jobId<br>- Waiting for job completion before calling get_lint_results<br><br>Behavior:<br>- Returns current status: queued, running, completed, or failed<br>- Poll every 5-10 seconds for large documents<br>- Once status is "completed", call get_lint_results to retrieve findings<br><br>Returns:<br>- jobId, status, progress percentage, timestamps |


##### `get_lint_results`

- description changed

  | Before | After |
  |--------|-------|
  | Retrieve the complete results of a completed lint job. Call this after get_lint_status shows status "completed". | Purpose: Retrieve lint findings for a completed job. Final step in the lint workflow: lint_document → get_lint_status → get_lint_results.<br><br>Use when:<br>- get_lint_status shows status "completed"<br>- You need the full issue list, a summary, or just the issues<br><br>Behavior:<br>- Only works on completed jobs; returns error if job is still running<br>- format="summary" for high-level counts, "issues-only" for just findings, "full" (default) for everything<br><br>Returns:<br>- Full: jobId, status, summary, issues array with severity/path/message<br>- Summary: jobId, status, aggregated counts<br>- Issues-only: jobId, issues array |


##### `create_batch`

- description changed

  | Before | After |
  |--------|-------|
  | Create and start a batch lint analysis across multiple OpenAPI documents. Resolves documents by explicit IDs or search filters (tags, organization, name). Returns a batchId for polling status/results. ⚠️ Batch state is in-memory only — lost on server restart. Re-submit if batchNotFound. | Purpose: Create and start a batch lint analysis across multiple OpenAPI documents. Resolves documents by explicit IDs or search filters. Returns a batchId for polling with get_batch_status / get_batch_results.<br><br>Use when:<br>- Linting more than 5 documents at once (prefer this over repeated lint_document calls)<br>- Linting all documents matching a filter (tags, organization, name, date range)<br><br>Behavior:<br>- Resolves documents: provide documentIds explicitly, OR use filter params (tags, organization, name, isLatest, uploadedAfter/Before)<br>- Manages concurrency and retries internally (handles Spectify capacity limits)<br>- continueOnError=true (default): partial results available even if some documents fail<br>- In-memory only: batch state is lost on server restart. Re-submit if batchNotFound.<br><br>Returns:<br>- batchId, status, documentCount, progress on creation<br>- Use get_batch_status to poll, get_batch_results for findings |


##### `get_batch_results`

- description changed

  | Before | After |
  |--------|-------|
  | Get results of a batch lint job. Use format="summary" for aggregated overview, "full" for all document results, or "per-document" for paginated results. ⚠️ Batch state is in-memory only. | Purpose: Retrieve lint results for a completed or partially completed batch. Supports multiple output formats and per-document pagination.<br><br>Use when:<br>- get_batch_status shows progress or completion<br>- You need aggregated findings or per-document drill-down<br><br>Behavior:<br>- format="summary" (default): aggregated issue counts across all documents<br>- format="full": complete results for every document in one response<br>- format="per-document": paginated results (use page/pageSize), or filter to one document with documentId<br>- In-memory only: batch state is lost on server restart<br><br>Returns:<br>- Summary: batchId, aggregated counts by severity, per-document pass/fail<br>- Full: batchId + full lint results array<br>- Per-document: paginated document results with lint findings |

