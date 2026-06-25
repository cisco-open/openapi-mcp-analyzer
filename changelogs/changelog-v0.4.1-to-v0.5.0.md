## Version 0.5.0 - 2025-12-16


MINOR release with 16 new features.

### Summary

- **Breaking Changes**: 0
- **New**: 16 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.


### New

- **[tools]** Added new tool: tools[lint_document]
- **[tools]** Added new tool: tools[get_lint_status]
- **[tools]** Added new tool: tools[get_lint_results]
- **[tools]** Added new tool: tools[list_rulesets]
- **[tools]** Added new tool: tools[invalidate_lint_cache]
- **[resources]** Added new resource: yaml]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: json]



---

#### Detailed Changes


##### New Features

**[tools] Tool: tools[lint_document]**
- **Description**: Added new tool: tools[lint_document]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "lint_document",
  "description": "Submit an OpenAPI document for asynchronous linting analysis using Spectify. Returns a job ID for polling status and results. Linting may take 30-60 seconds for large documents.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "documentId": {
        "type": "string",
        "description": "The document ID from upload (UUID format)"
      },
      "rulesetName": {
        "type": "string",
        "description": "Ruleset to use (e.g., \"pubhub\", \"spectral-oas\"). Omit for default."
      },
      "rulesetVersion": {
        "type": "string",
        "description": "Specific ruleset version (e.g., \"1.0.0\"). Defaults to latest."
      },
      "options": {
        "type": "object",
        "properties": {
          "forceRun": {
            "type": "boolean",
            "description": "Bypass cache and force a new lint run (default: false)"
          },
          "failOnError": {
            "type": "boolean",
            "description": "Whether to fail job on first error (default: false)"
          },
          "severity": {
            "type": "string",
            "enum": [
              "error",
              "warn",
              "info",
              "hint"
            ],
            "description": "Minimum severity to report (default: \"hint\")"
          }
        },
        "additionalProperties": false,
        "description": "Additional linting options"
      }
    },
    "required": [
      "documentId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[tools] Tool: tools[get_lint_status]**
- **Description**: Added new tool: tools[get_lint_status]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "get_lint_status",
  "description": "Get the current status and progress of a lint job. Use this to poll job completion after submitting with lint_document.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "jobId": {
        "type": "string",
        "description": "The job ID returned from lint_document"
      }
    },
    "required": [
      "jobId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[tools] Tool: tools[get_lint_results]**
- **Description**: Added new tool: tools[get_lint_results]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "get_lint_results",
  "description": "Retrieve the complete results of a completed lint job. Call this after get_lint_status shows status \"completed\".",
  "inputSchema": {
    "type": "object",
    "properties": {
      "jobId": {
        "type": "string",
        "description": "The job ID returned from lint_document"
      },
      "format": {
        "type": "string",
        "enum": [
          "full",
          "summary",
          "issues-only"
        ],
        "description": "Result format (default: \"full\")"
      }
    },
    "required": [
      "jobId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[tools] Tool: tools[list_rulesets]**
- **Description**: Added new tool: tools[list_rulesets]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "list_rulesets",
  "description": "List all available rulesets that can be used for linting OpenAPI documents. Shows ruleset metadata including available versions.",
  "inputSchema": {
    "type": "object",
    "properties": {},
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[tools] Tool: tools[invalidate_lint_cache]**
- **Description**: Added new tool: tools[invalidate_lint_cache]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "invalidate_lint_cache",
  "description": "Invalidate cached lint results for a document. Use this after updating a document to force re-linting.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "documentId": {
        "type": "string",
        "description": "The document ID to invalidate cache for"
      }
    },
    "required": [
      "documentId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[resources] Resource: resources[spectify-test.yaml]**
- **Description**: Added new resource: yaml]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "spectify-test.yaml",
  "uri": "openapi://8c3d0857-d8bd-41b4-9aea-e8f70b693227",
  "description": "Uploaded 12/16/2025, 11:19:06 AM (2KB)",
  "mimeType": "application/x-yaml"
}

**[resources] Resource: resources[osapi-gw.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "osapi-gw.json",
  "uri": "openapi://86615b14-22d2-4347-8de5-689d1e676c06",
  "description": "Uploaded 12/15/2025, 3:45:49 PM (733KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[pmservice.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "pmservice.json",
  "uri": "openapi://1af5170d-ee12-4d32-b6dd-acb1c84d1c5f",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (246KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[topologyservice.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "topologyservice.json",
  "uri": "openapi://8e15642e-22c5-4902-8f1a-3e7e6e7d4a0d",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (107KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[torch-service.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "torch-service.json",
  "uri": "openapi://1433ec91-5f69-49e6-9ed3-d79c23a20435",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (188KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[ui-service.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "ui-service.json",
  "uri": "openapi://0b23eef3-1315-4f84-bd12-f558dd7f6f0a",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (869KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[inventoryservice.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "inventoryservice.json",
  "uri": "openapi://e26e15da-222b-4797-b62d-39af4f221822",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (213KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[devicemanager.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "devicemanager.json",
  "uri": "openapi://56417155-61f8-4121-973a-ff24c4c5003d",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (206KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[nbi-service.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "nbi-service.json",
  "uri": "openapi://40f9a818-c7f2-489e-a4e6-e0a38f999621",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (1310KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[circuitservice.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "circuitservice.json",
  "uri": "openapi://4290d4f5-f3da-4c7d-8365-f69fa9a0662c",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (358KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[alarmservice.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "alarmservice.json",
  "uri": "openapi://8b33e428-8d6a-4ebf-96e1-7d2c331a28b2",
  "description": "Uploaded 12/15/2025, 3:35:49 PM (285KB)",
  "mimeType": "application/json"
}



