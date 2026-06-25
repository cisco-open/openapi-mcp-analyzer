## Version 0.13.0 - 2026-04-09


MINOR release with 3 new features.

- **Breaking Changes**: 0
- **New**: 3 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.

### Summary

#### Tools (3)

**New:**
- [Tool `lint_document`](#lint_document): parameter `ruleOverrides` added
- [Tool `create_batch`](#create_batch): parameter `ruleOverridesByRuleset` added
- [Tool `get_lint_reproduce`](#get_lint_reproduce): added

---

### Detailed Changes

#### Tools

##### `lint_document`

- parameter `ruleOverrides` added

  - **After**: {
  "required": false,
  "type": "object",
  "additionalProperties": {
    "type": "string",
    "enum": [
      "off",
      "error",
      "warn",
      "info",
      "hint"
    ]
  },
  "description": "Override rule severities or disable rules without modifying the ruleset. Keys are rule IDs, values are severity levels. Use \"off\" to exclude a rule entirely. Max 200 rules. Example: { \"oas3-api-servers\": \"off\", \"operation-description\": \"warn\" }"
}


##### `create_batch`

- parameter `ruleOverridesByRuleset` added

  - **After**: {
  "required": false,
  "type": "object",
  "additionalProperties": {
    "type": "object",
    "additionalProperties": {
      "type": "string",
      "enum": [
        "off",
        "error",
        "warn",
        "info",
        "hint"
      ]
    }
  },
  "description": "Override rule severities per ruleset. Use \"all\" as key to apply to every ruleset. Per-ruleset entries take precedence over \"all\". Max 200 rules per ruleset. Example: { \"all\": { \"info-contact\": \"off\" }, \"pubhub\": { \"pubhub-servers\": \"off\" } }"
}


##### `get_lint_reproduce`

- added

  - **After**: {
  "name": "get_lint_reproduce",
  "description": "Purpose: Generate Spectral CLI reproduction instructions for a completed lint job.\n\nReturns step-by-step Markdown instructions to reproduce the lint results using only the native Spectral CLI (without Spectify). Useful for:\n- Troubleshooting lint failures locally\n- Sharing reproducible lint steps with team members\n- Fixing OpenAPI documents before re-submitting to Spectify\n\nRequires the job to be in a terminal state (completed, failed, timeout).\nWhen rule overrides were applied, instructions include a Spectral override wrapper ruleset.\n\nWorkflow: lint_document → get_lint_status (wait for completion) → get_lint_reproduce",
  "inputSchema": {
    "type": "object",
    "properties": {
      "jobId": {
        "type": "string",
        "description": "The job ID from lint_document (must be in a terminal state: completed, failed, or timeout)"
      }
    },
    "required": [
      "jobId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}

