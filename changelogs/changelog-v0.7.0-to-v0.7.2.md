## Version 0.7.2 - 2026-01-09


MINOR release with 3 new features.

### Summary

- **Breaking Changes**: 0
- **New**: 3 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on new capabilities and enhancements.


### New

- **[serverInfo]** CORS detection was added in new dump
- **[resources]** Added new resource: json]
- **[resources]** Added new resource: resources[openapi-spec]



---

#### Detailed Changes


##### New Features

**[serverInfo] Server: dumpDetails.dumpExecution.corsSupport**
- **Description**: CORS detection was added in new dump
- **Reason**: Additional metadata, does not affect compatibility
- **Details**: {
  "browserReady": true,
  "responseHeaders": {},
  "preflight": {
    "tested": true,
    "status": 204,
    "accessControlAllowOrigin": "http://localhost:3000",
    "accessControlAllowMethods": [
      "GET",
      "HEAD",
      "PUT",
      "PATCH",
      "POST",
      "DELETE"
    ],
    "accessControlAllowHeaders": [
      "Content-Type",
      "Mcp-Session-Id"
    ]
  }
}

**[resources] Resource: resources[ai-defense-management-api.json]**
- **Description**: Added new resource: json]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "ai-defense-management-api.json",
  "uri": "openapi://7b9ef332-9034-46b8-9e87-20f67239521e",
  "description": "Uploaded 1/6/2026, 11:11:35 AM (147KB)",
  "mimeType": "application/json"
}

**[resources] Resource: resources[openapi-spec]**
- **Description**: Added new resource: resources[openapi-spec]
- **Reason**: Clients only use resources they know about
- **Details**: {
  "name": "openapi-spec",
  "uri": "openapi://6c4cff29-ae6a-42ef-9447-95dbe0984778",
  "description": "Uploaded 1/5/2026, 5:52:56 PM (942KB)",
  "mimeType": "application/json"
}



