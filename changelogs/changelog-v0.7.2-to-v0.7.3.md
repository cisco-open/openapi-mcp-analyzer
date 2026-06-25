## Version 0.7.3 - 2026-01-10


MAJOR release with 3 breaking changes.

### Summary

- **Breaking Changes**: 3
- **New**: 0 features added
- **Updates**: 0 features changed
- **Deleted**: 0 features removed

This release focuses on backward-incompatible changes and requires migration planning.

### Breaking Changes

- **[resources]** Resource 'ai-defense-management-api.json' was removed
- **[resources]** Resource 'openapi-spec' was removed
- **[resources]** Resource 'test-api.yaml' was removed




---

#### Detailed Changes

##### Breaking Changes

**[resources] Resource: resources[ai-defense-management-api.json]**
- **What changed**: Resource 'ai-defense-management-api.json' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "ai-defense-management-api.json",
  "uri": "openapi://7b9ef332-9034-46b8-9e87-20f67239521e",
  "description": "Uploaded 1/6/2026, 11:11:35 AM (147KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[openapi-spec]**
- **What changed**: Resource 'openapi-spec' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "openapi-spec",
  "uri": "openapi://6c4cff29-ae6a-42ef-9447-95dbe0984778",
  "description": "Uploaded 1/5/2026, 5:52:56 PM (942KB)",
  "mimeType": "application/json"
}

- **Migration**: Deprecate first before removing

**[resources] Resource: resources[test-api.yaml]**
- **What changed**: Resource 'test-api.yaml' was removed
- **Why**: Clients requesting the removed resource will get errors
- **Impact**: 🔴 high - All users of this capability
- **Before**: {
  "name": "test-api.yaml",
  "uri": "openapi://17603f7f-f92c-4e4d-adb7-31b6450a5a69",
  "description": "Uploaded 12/18/2025, 2:53:50 PM (2KB)",
  "mimeType": "application/x-yaml"
}

- **Migration**: Deprecate first before removing




