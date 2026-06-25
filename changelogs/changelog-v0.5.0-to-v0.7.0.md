## Version 0.7.0 - 2025-12-21


MAJOR release with 13 breaking changes, 3 new features.

### Summary

- **Breaking Changes**: 13
- **New**: 3 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on backward-incompatible changes and requires migration planning.

### Breaking Changes



- **[resources]** Resource 'spectify-test.yaml' was removed
- **[resources]** Resource 'osapi-gw.json' was removed
- **[resources]** Resource 'pmservice.json' was removed
- **[resources]** Resource 'topologyservice.json' was removed
- **[resources]** Resource 'torch-service.json' was removed
- **[resources]** Resource 'ui-service.json' was removed
- **[resources]** Resource 'inventoryservice.json' was removed
- **[resources]** Resource 'devicemanager.json' was removed
- **[resources]** Resource 'nbi-service.json' was removed
- **[resources]** Resource 'circuitservice.json' was removed
- **[resources]** Resource 'alarmservice.json' was removed
- **[resources]** Resource 'openapi-spec' was removed
- **[resources]** Resource 'petstore.json' was removed


### New

- **[tools]** Added new tool: tools[get_upload_history]
- **[tools]** Added new tool: tools[get_upload_details]













- **[resources]** Added new resource: yaml]



---

#### Detailed Changes

##### Breaking Changes

**[resources] Resource: resources[spectify-test.yaml]**
- **What changed**: Resource 'spectify-test.yaml' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "spectify-test.yaml",
  "uri": "openapi://8c3d0857-d8bd-41b4-9aea-e8f70b693227",
  "description": "Uploaded 12/16/2025, 11:19:06 AM (2KB)",
  "mimeType": "application/x-yaml"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[osapi-gw.json]**
- **What changed**: Resource 'osapi-gw.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "osapi-gw.json",
  "uri": "openapi://86615b14-22d2-4347-8de5-689d1e676c06",
  "description": "Uploaded 12/15/2025, 3:45:49 PM (733KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[pmservice.json]**
- **What changed**: Resource 'pmservice.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "pmservice.json",
  "uri": "openapi://1af5170d-ee12-4d32-b6dd-acb1c84d1c5f",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (246KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[topologyservice.json]**
- **What changed**: Resource 'topologyservice.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "topologyservice.json",
  "uri": "openapi://8e15642e-22c5-4902-8f1a-3e7e6e7d4a0d",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (107KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[torch-service.json]**
- **What changed**: Resource 'torch-service.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "torch-service.json",
  "uri": "openapi://1433ec91-5f69-49e6-9ed3-d79c23a20435",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (188KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[ui-service.json]**
- **What changed**: Resource 'ui-service.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "ui-service.json",
  "uri": "openapi://0b23eef3-1315-4f84-bd12-f558dd7f6f0a",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (869KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[inventoryservice.json]**
- **What changed**: Resource 'inventoryservice.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "inventoryservice.json",
  "uri": "openapi://e26e15da-222b-4797-b62d-39af4f221822",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (213KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[devicemanager.json]**
- **What changed**: Resource 'devicemanager.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "devicemanager.json",
  "uri": "openapi://56417155-61f8-4121-973a-ff24c4c5003d",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (206KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[nbi-service.json]**
- **What changed**: Resource 'nbi-service.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "nbi-service.json",
  "uri": "openapi://40f9a818-c7f2-489e-a4e6-e0a38f999621",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (1310KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[circuitservice.json]**
- **What changed**: Resource 'circuitservice.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "circuitservice.json",
  "uri": "openapi://4290d4f5-f3da-4c7d-8365-f69fa9a0662c",
  "description": "Uploaded 12/15/2025, 3:36:02 PM (358KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[alarmservice.json]**
- **What changed**: Resource 'alarmservice.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "alarmservice.json",
  "uri": "openapi://8b33e428-8d6a-4ebf-96e1-7d2c331a28b2",
  "description": "Uploaded 12/15/2025, 3:35:49 PM (285KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[openapi-spec]**
- **What changed**: Resource 'openapi-spec' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "openapi-spec",
  "uri": "openapi://9122e55f-a154-4452-b158-45f84d5e47a5",
  "description": "Uploaded 11/20/2025, 3:06:11 PM (3KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[petstore.json]**
- **What changed**: Resource 'petstore.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "petstore.json",
  "uri": "openapi://d8b16804-1969-43f3-b6a8-aa67d212f112",
  "description": "Uploaded 11/20/2025, 2:49:06 PM (4KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing


##### New Features

**[tools] Tool: tools[get_upload_history]**
- **Description**: Added new tool: tools[get_upload_history]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "get_upload_history",
  "description": "Get complete upload history for a document (audit trail of all uploads). Shows who uploaded, when, from which source, and with what context.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "documentId": {
        "type": "string",
        "description": "The document ID"
      },
      "limit": {
        "type": "number",
        "description": "Max results (default: 50)"
      },
      "offset": {
        "type": "number",
        "description": "Pagination offset (default: 0)"
      }
    },
    "required": [
      "documentId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}

**[tools] Tool: tools[get_upload_details]**
- **Description**: Added new tool: tools[get_upload_details]
- **Reason**: Old clients don't know about new tools and will continue using existing ones. New clients can discover via tools/list.
- **Details**: {
  "name": "get_upload_details",
  "description": "Get details of a specific upload event by uploadId. Returns metadata about who uploaded, from where, and any associated context.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "uploadId": {
        "type": "string",
        "description": "The upload ID from upload response or history"
      }
    },
    "required": [
      "uploadId"
    ],
    "additionalProperties": false,
    "$schema": "http://json-schema.org/draft-07/schema#"
  },
  "execution": {
    "taskSupport": "forbidden"
  }
}

**[resources] Resource: resources[test-api.yaml]**
- **Description**: Added new resource: yaml]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "test-api.yaml",
  "uri": "openapi://17603f7f-f92c-4e4d-adb7-31b6450a5a69",
  "description": "Uploaded 12/18/2025, 2:53:50 PM (2KB)",
  "mimeType": "application/x-yaml"
}



