## Version 0.11.0 - 2026-03-14


MINOR release with 2 new features.

- **Breaking Changes**: 0
- **New**: 2 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.

### Summary

#### Tools (2)

**New:**
- [Tool `compare_documents`](#compare_documents): added
- [Tool `detect_breaking_changes`](#detect_breaking_changes): added

---

### Detailed Changes

#### Tools

##### `compare_documents`

- added

  - **After**: {
  "name": "compare_documents",
  "description": "Purpose: Compare two revisions of an OpenAPI document and generate a changelog of all changes (additions, modifications, removals, deprecations) across endpoints, schemas, parameters, and security.\n\nUse when:\n- Comparing two uploaded documents (e.g., v1 vs v2 of the same API)\n- Generating a human-readable changelog between API versions\n- Reviewing what changed before or after an API update\n\nBehavior:\n- Uses oasdiff CLI (250+ change checks) to produce a structured diff\n- Input: Two document IDs (base = older version, revision = newer version)\n- Output format: markdown (readable summary), json (structured for programmatic use), or text (plain)\n- Includes breaking and non-breaking changes at all severity levels\n- Documents must already be uploaded (use get_upload_instructions if needed)\n\nReturns: Formatted changelog between the two documents",
  "inputSchema": {
    "type": "object",
    "properties": {
      "baseDocumentId": {
        "type": "string",
        "description": "The document ID of the base (older) document"
      },
      "revisionDocumentId": {
        "type": "string",
        "description": "The document ID of the revision (newer) document"
      },
      "format": {
        "type": "string",
        "enum": [
          "markdown",
          "json",
          "text"
        ],
        "description": "Output format (default: markdown)"
      }
    },
    "required": [
      "baseDocumentId",
      "revisionDocumentId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}


##### `detect_breaking_changes`

- added

  - **After**: {
  "name": "detect_breaking_changes",
  "description": "Purpose: Detect breaking changes between two revisions of an OpenAPI document. Returns only backward-incompatible changes that would break existing API consumers.\n\nUse when:\n- Checking if a new API version introduces breaking changes\n- Validating backward compatibility before release\n- CI/CD gatekeeping for API contract changes\n\nBehavior:\n- Uses oasdiff's catalog of 250+ breaking change checks\n- Checks for: removed endpoints, required new parameters, response schema changes, authentication changes, type narrowing, enum value removal, and many more\n- Each change is classified with an ID, severity level (ERR or WARN), and description\n- Input: Two document IDs (base = older version, revision = newer version)\n- Output format: json (structured list of breaking changes, default), markdown (readable), or text\n- failOn option: Set to 'ERR' for errors only or 'WARN' to include warnings\n\nReturns: List of breaking changes with IDs, severities, and descriptions. Empty list = backward compatible.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "baseDocumentId": {
        "type": "string",
        "description": "The document ID of the base (older) document"
      },
      "revisionDocumentId": {
        "type": "string",
        "description": "The document ID of the revision (newer) document"
      },
      "format": {
        "type": "string",
        "enum": [
          "markdown",
          "json",
          "text"
        ],
        "description": "Output format (default: json)"
      },
      "failOn": {
        "type": "string",
        "enum": [
          "ERR",
          "WARN"
        ],
        "description": "Severity level to consider as \"breaking\" (default: ERR). WARN includes warnings too."
      }
    },
    "required": [
      "baseDocumentId",
      "revisionDocumentId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}

