## Version 0.8.0 - 2026-03-02


MINOR release with 5 new features.

- **Breaking Changes**: 0
- **New**: 5 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.

### Summary

#### Tools (5)

**New:**
- [Tool `create_batch`](#create_batch): added
- [Tool `get_batch_status`](#get_batch_status): added
- [Tool `get_batch_results`](#get_batch_results): added
- [Tool `list_batches`](#list_batches): added
- [Tool `cancel_batch`](#cancel_batch): added

---

### Detailed Changes

#### Tools

##### `create_batch`

- added

  - **After**: {
  "name": "create_batch",
  "description": "Create and start a batch lint analysis across multiple OpenAPI documents. Resolves documents by explicit IDs or search filters (tags, organization, name). Returns a batchId for polling status/results. ⚠️ Batch state is in-memory only — lost on server restart. Re-submit if batchNotFound.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "documentIds": {
        "type": "array",
        "items": {
          "type": "string"
        },
        "description": "Explicit document IDs to lint. If omitted, uses filter parameters below."
      },
      "tags": {
        "type": "array",
        "items": {
          "type": "string"
        },
        "description": "Filter documents by tags (matches if any tag matches)"
      },
      "organization": {
        "type": "string",
        "description": "Filter by organization (partial match)"
      },
      "name": {
        "type": "string",
        "description": "Filter by API name (partial match)"
      },
      "isLatest": {
        "type": "boolean",
        "description": "Only latest document versions (default: true when using filters)"
      },
      "uploadedAfter": {
        "type": "string",
        "description": "Only documents uploaded after this date (ISO 8601)"
      },
      "uploadedBefore": {
        "type": "string",
        "description": "Only documents uploaded before this date (ISO 8601)"
      },
      "rulesetName": {
        "type": "string",
        "description": "Ruleset to use for linting (e.g., \"pubhub\", \"spectral-oas\"). Omit for default."
      },
      "rulesetVersion": {
        "type": "string",
        "description": "Specific ruleset version. Defaults to latest."
      },
      "lintOptions": {
        "type": "object",
        "properties": {
          "forceRun": {
            "type": "boolean",
            "description": "Bypass cache and force new lint run"
          },
          "severity": {
            "type": "string",
            "enum": [
              "error",
              "warn",
              "info",
              "hint"
            ],
            "description": "Minimum severity to report"
          }
        },
        "additionalProperties": false,
        "description": "Additional linting options"
      },
      "batchName": {
        "type": "string",
        "description": "Human-readable name for this batch"
      },
      "concurrency": {
        "type": "number",
        "description": "Number of concurrent lint jobs (default: from config)"
      },
      "continueOnError": {
        "type": "boolean",
        "description": "Continue processing if individual documents fail (default: true)"
      }
    },
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `get_batch_status`

- added

  - **After**: {
  "name": "get_batch_status",
  "description": "Get the current status and progress of a batch lint job. Poll this after create_batch. ⚠️ Batch state is in-memory only — if batchNotFound, re-submit with create_batch.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "batchId": {
        "type": "string",
        "description": "The batch ID returned from create_batch"
      },
      "includeDocumentDetails": {
        "type": "boolean",
        "description": "Include per-document status breakdown (default: false)"
      }
    },
    "required": [
      "batchId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `get_batch_results`

- added

  - **After**: {
  "name": "get_batch_results",
  "description": "Get results of a batch lint job. Use format=\"summary\" for aggregated overview, \"full\" for all document results, or \"per-document\" for paginated results. ⚠️ Batch state is in-memory only.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "batchId": {
        "type": "string",
        "description": "The batch ID returned from create_batch"
      },
      "format": {
        "type": "string",
        "enum": [
          "summary",
          "full",
          "per-document"
        ],
        "description": "Result format: summary (default), full, or per-document with pagination"
      },
      "documentId": {
        "type": "string",
        "description": "Get results for a specific document within the batch"
      },
      "page": {
        "type": "number",
        "description": "Page number for per-document format (starts at 1, default: 1)"
      },
      "pageSize": {
        "type": "number",
        "description": "Results per page for per-document format (default: 20)"
      }
    },
    "required": [
      "batchId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `list_batches`

- added

  - **After**: {
  "name": "list_batches",
  "description": "List active and recent batch lint jobs. Returns batch metadata, status, and progress. ⚠️ Batch state is in-memory only — list is empty after server restart.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "status": {
        "type": "string",
        "enum": [
          "created",
          "running",
          "completed",
          "failed",
          "cancelled",
          "partial"
        ],
        "description": "Filter by batch status"
      },
      "limit": {
        "type": "number",
        "description": "Max results (default: 20)"
      },
      "offset": {
        "type": "number",
        "description": "Pagination offset (default: 0)"
      }
    },
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `cancel_batch`

- added

  - **After**: {
  "name": "cancel_batch",
  "description": "Cancel a running batch lint job. Already-completed document results are preserved. ⚠️ Batch state is in-memory only.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "batchId": {
        "type": "string",
        "description": "The batch ID returned from create_batch"
      }
    },
    "required": [
      "batchId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}

