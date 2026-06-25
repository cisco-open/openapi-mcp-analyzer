## Version 0.4.1 - 2025-12-16


MINOR release with 4 new features.

### Summary

- **Breaking Changes**: 0
- **New**: 4 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.


### New

- **[tools]** Added new tool: tools[list_documents]
- **[tools]** Added new tool: tools[search_datastore]
- **[resources]** Added new resource: resources[openapi-spec]
- **[resources]** Added new resource: json]



---

#### Detailed Changes


##### New Features

**[tools] Tool: tools[list_documents]**
- **Description**: Added new tool: tools[list_documents]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "list_documents",
  "description": "List all stored OpenAPI documents with metadata (name, version, tags, organization, etc.). Supports pagination and sorting.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "limit": {
        "type": "number",
        "description": "Max results (default: 50)"
      },
      "offset": {
        "type": "number",
        "description": "Pagination offset (default: 0)"
      },
      "sortBy": {
        "type": "string",
        "enum": [
          "name",
          "uploadedAt",
          "updatedAt"
        ],
        "description": "Sort field (default: uploadedAt)"
      },
      "sortOrder": {
        "type": "string",
        "enum": [
          "asc",
          "desc"
        ],
        "description": "Sort order (default: desc)"
      }
    },
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[tools] Tool: tools[search_datastore]**
- **Description**: Added new tool: tools[search_datastore]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "search_datastore",
  "description": "Search for OpenAPI documents by name, tags, organization, or version. Returns matching document metadata.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string",
        "description": "API name (partial match, case-insensitive)"
      },
      "tags": {
        "type": "array",
        "items": {
          "type": "string"
        },
        "description": "Filter by tags (matches if any tag matches)"
      },
      "organization": {
        "type": "string",
        "description": "Filter by organization (partial match)"
      },
      "version": {
        "type": "string",
        "description": "Filter by version (exact match)"
      },
      "isLatest": {
        "type": "boolean",
        "description": "Only latest versions (default: all versions)"
      }
    },
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  }
}

**[resources] Resource: resources[openapi-spec]**
- **Description**: Added new resource: resources[openapi-spec]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "openapi-spec",
  "uri": "openapi://9122e55f-a154-4452-b158-45f84d5e47a5",
  "description": "Uploaded 11/20/2025, 3:06:11 PM (3KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[petstore.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "petstore.json",
  "uri": "openapi://d8b16804-1969-43f3-b6a8-aa67d212f112",
  "description": "Uploaded 11/20/2025, 2:49:06 PM (4KB)",
  "mimeType": "application/json"
}



