# MCP Server Compatibility Best Practices

This document outlines backward compatibility guidelines for Model Context Protocol (MCP) servers. Use this as a reference when making changes to ensure you don't break existing clients.

## Table of Contents
- [Overview](#overview)
- [Semantic Versioning for MCP](#semantic-versioning-for-mcp)
- [Backward Compatible Changes](#backward-compatible-changes)
- [Breaking Changes](#breaking-changes)
- [Compatibility Checklist](#compatibility-checklist)
- [Migration Strategies](#migration-strategies)
- [Testing Compatibility](#testing-compatibility)

## Overview

MCP clients discover server capabilities dynamically through:
1. **`initialize` response** - Returns server name and version
2. **`tools/list`** - Returns available tools and their schemas
3. **Runtime behavior** - How tools respond to requests

Unlike traditional APIs with explicit versioning in URLs (e.g., `/v1/`, `/v2/`), MCP uses a single connection where clients must adapt to available tools. This makes backward compatibility critical.

### Key Principle
**Clients should continue to work without modification when servers are updated, unless explicitly opting into new behavior.**

## Semantic Versioning for MCP

Follow [Semantic Versioning 2.0.0](https://semver.org/):

- **MAJOR (x.0.0)** - Breaking changes that require client updates
- **MINOR (0.x.0)** - New features that are backward compatible
- **PATCH (0.0.x)** - Bug fixes and non-functional improvements

### Version Number Location
Update version in two places:
```json
// package.json
{
  "version": "0.2.0"
}
```

```typescript
// src/mcp-streamable-server.ts (or equivalent)
const server = new McpServer({
  name: 'your-server-name',
  version: '0.2.0',
});
```

## Backward Compatible Changes

These changes **DO NOT** break existing clients and can be released as MINOR or PATCH versions.

### ✅ 1. Adding New Tools

**What:** Register new tools without removing existing ones.

**Example:**
```typescript
// v0.1.0: 8 tools
server.registerTool('get_document_info', ...);
server.registerTool('list_operations', ...);

// v0.2.0: Added new tool (10 tools total)
server.registerTool('analyze_complexity', {
  description: 'Analyze API complexity metrics',
  inputSchema: { /* ... */ }
}, async (args) => { /* ... */ });
```

**Why Compatible:**
- Old clients: Don't know about new tool, continue using existing tools
- New clients: Can discover and use new tool via `tools/list`

**Version Bump:** MINOR (0.x.0)

---

### ✅ 2. Adding Optional Parameters

**What:** Add new parameters with default values or make them optional.

**Example:**
```typescript
// v0.1.0
inputSchema: {
  type: 'object',
  properties: {
    documentId: { type: 'string', description: 'Document ID' }
  },
  required: ['documentId']
}

// v0.2.0: Added optional parameter
inputSchema: {
  type: 'object',
  properties: {
    documentId: { type: 'string', description: 'Document ID' },
    includeExamples: { 
      type: 'boolean', 
      description: 'Include example values',
      default: false  // Default value
    }
  },
  required: ['documentId']  // Still only documentId required
}
```

**Why Compatible:**
- Old clients: Send only `documentId`, server uses default for new param
- New clients: Can optionally send `includeExamples`

**Version Bump:** MINOR (0.x.0)

---

### ✅ 3. Adding Fields to Response

**What:** Include additional data in responses without removing existing fields.

**Example:**
```typescript
// v0.1.0
return {
  path: '/pets',
  method: 'GET',
  summary: 'List all pets'
};

// v0.2.0: Added new fields
return {
  path: '/pets',
  method: 'GET',
  summary: 'List all pets',
  deprecated: false,           // NEW
  security: ['apiKey'],        // NEW
  servers: ['https://api...']  // NEW
};
```

**Why Compatible:**
- Old clients: Ignore unknown fields, use only fields they expect
- New clients: Can leverage additional information

**Version Bump:** MINOR (0.x.0)

---

### ✅ 4. Improving Tool Descriptions

**What:** Update descriptions, summaries, or documentation without changing behavior.

**Example:**
```typescript
// v0.1.0
description: 'List all endpoints'

// v0.2.0
description: 'List all API operations from an OpenAPI document with details (path, method, summary, parameters, etc.). Requires a documentId from a previously uploaded document.'
```

**Why Compatible:**
- Descriptions are informational only
- Tool behavior unchanged

**Version Bump:** PATCH (0.0.x)

---

### ✅ 5. Adding New Prompts or Resources

**What:** Add entries to `prompts/list` or `resources/list`.

**Example:**
```typescript
// v0.2.0: Add new prompt
server.registerPrompt('security-analysis-template', {
  description: 'Template for security analysis reports'
}, async () => { /* ... */ });
```

**Why Compatible:**
- Clients only use prompts/resources they know about
- New additions are ignored by old clients

**Version Bump:** MINOR (0.x.0)

---

### ✅ 6. Bug Fixes

**What:** Fix incorrect behavior, improve error messages, or optimize performance.

**Examples:**
- Fixing a calculation error
- Correcting response format that was documented but not implemented correctly
- Performance optimizations
- Memory leak fixes
- Clearer error messages

**Why Compatible:**
- Makes behavior match documentation
- Clients benefit automatically

**Version Bump:** PATCH (0.0.x)

---

### ✅ 7. Relaxing Validation

**What:** Accept more input formats than before.

**Example:**
```typescript
// v0.1.0: Only accepts UUID format
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(documentId)) {
  throw new Error('Invalid document ID format');
}

// v0.2.0: Accepts any non-empty string
if (!documentId || documentId.trim().length === 0) {
  throw new Error('Document ID required');
}
```

**Why Compatible:**
- Previously valid inputs still work
- Additional inputs now accepted
- More permissive = backward compatible

**Version Bump:** MINOR (0.x.0)

---

## Breaking Changes

These changes **WILL BREAK** existing clients and require a MAJOR version bump.

### ❌ 1. Renaming Tools

**What:** Changing the name of an existing tool.

**Example:**
```typescript
// v0.1.0
server.registerTool('list_endpoints', ...);

// v0.2.0 - BREAKING!
server.registerTool('list_operations', ...);
```

**Why Breaking:**
- Client calls `list_endpoints` → Server returns "tool not found"
- Client code must be updated to use new name

**Mitigation:** Support both names temporarily (see [Migration Strategies](#migration-strategies))

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 2. Removing Tools

**What:** Removing a tool entirely without replacement.

**Example:**
```typescript
// v0.1.0: 8 tools including 'validate_structure'
server.registerTool('validate_structure', ...);

// v0.2.0: Removed validate_structure (7 tools)
// Tool registration removed
```

**Why Breaking:**
- Clients calling removed tool get errors
- Functionality no longer available

**Mitigation:** Deprecate first, remove later

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 3. Renaming Parameters

**What:** Changing parameter names in tool schemas.

**Example:**
```typescript
// v0.1.0
inputSchema: {
  properties: {
    documentId: { type: 'string' }
  }
}

// v0.2.0 - BREAKING!
inputSchema: {
  properties: {
    docId: { type: 'string' }  // Renamed parameter
  }
}
```

**Why Breaking:**
- Old clients send `{ documentId: "..." }`
- Server expects `{ docId: "..." }`
- Request fails validation

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 4. Making Parameters Required

**What:** Changing optional parameters to required.

**Example:**
```typescript
// v0.1.0
inputSchema: {
  properties: {
    documentId: { type: 'string' },
    method: { type: 'string' }  // Optional
  },
  required: ['documentId']
}

// v0.2.0 - BREAKING!
inputSchema: {
  properties: {
    documentId: { type: 'string' },
    method: { type: 'string' }
  },
  required: ['documentId', 'method']  // Now required!
}
```

**Why Breaking:**
- Old clients don't send `method` parameter
- Server rejects requests due to missing required field

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 5. Removing Response Fields

**What:** Removing fields from tool responses.

**Example:**
```typescript
// v0.1.0
return {
  path: '/pets',
  method: 'GET',
  operationId: 'listPets',  // This field
  summary: 'List all pets'
};

// v0.2.0 - BREAKING!
return {
  path: '/pets',
  method: 'GET',
  // operationId removed
  summary: 'List all pets'
};
```

**Why Breaking:**
- Clients expecting `operationId` field get `undefined`
- Code that accesses `result.operationId` breaks

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 6. Changing Response Structure

**What:** Restructuring response data format.

**Example:**
```typescript
// v0.1.0: Returns array directly
return [
  { path: '/pets', method: 'GET' },
  { path: '/pets', method: 'POST' }
];

// v0.2.0 - BREAKING!
return {
  operations: [
    { path: '/pets', method: 'GET' },
    { path: '/pets', method: 'POST' }
  ],
  total: 2
};
```

**Why Breaking:**
- Old clients expect array, get object
- Indexing `result[0]` fails
- Iteration breaks

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 7. Changing Parameter Types

**What:** Changing the data type of a parameter.

**Example:**
```typescript
// v0.1.0
inputSchema: {
  properties: {
    limit: { type: 'number' }
  }
}

// v0.2.0 - BREAKING!
inputSchema: {
  properties: {
    limit: { type: 'string' }  // Changed type
  }
}
```

**Why Breaking:**
- Old clients send number: `{ limit: 10 }`
- Schema validation fails: expected string, got number

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 8. Stricter Validation

**What:** Rejecting inputs that were previously accepted.

**Example:**
```typescript
// v0.1.0: Accepts any string
if (!documentId) {
  throw new Error('Document ID required');
}

// v0.2.0 - BREAKING!
if (!documentId || !/^[0-9a-f-]{36}$/.test(documentId)) {
  throw new Error('Document ID must be a valid UUID');
}
```

**Why Breaking:**
- Previously valid inputs now rejected
- Clients using non-UUID IDs suddenly fail

**Version Bump:** MAJOR (x.0.0)

---

### ❌ 9. Changing Error Response Format

**What:** Changing how errors are structured or reported.

**Example:**
```typescript
// v0.1.0
throw new Error('Document not found');

// v0.2.0 - BREAKING if clients parse errors!
throw {
  code: 'DOCUMENT_NOT_FOUND',
  message: 'Document not found',
  details: { documentId }
};
```

**Why Breaking (sometimes):**
- If clients parse error messages for specific strings
- If clients expect Error objects

**Note:** Standard JSON-RPC error format should be preserved

**Version Bump:** MAJOR (x.0.0) if error contract changes

---

## Compatibility Checklist

Use this checklist when making changes:

| Change Type | Compatible? | Version | Notes |
|-------------|-------------|---------|-------|
| **Tools** |
| Add new tool | ✅ Yes | Minor (0.x.0) | Clients ignore unknown tools |
| Remove tool | ❌ No | Major (x.0.0) | Deprecate first |
| Rename tool | ❌ No | Major (x.0.0) | Support both names temporarily |
| **Parameters** |
| Add optional parameter | ✅ Yes | Minor (0.x.0) | Must have default value |
| Add required parameter | ❌ No | Major (x.0.0) | Breaks old clients |
| Rename parameter | ❌ No | Major (x.0.0) | Support both temporarily |
| Remove parameter | ✅ Yes | Minor (0.x.0) | If unused, ignored by server |
| Change parameter type | ❌ No | Major (x.0.0) | Type mismatch breaks validation |
| Make optional → required | ❌ No | Major (x.0.0) | Old clients don't send it |
| Make required → optional | ✅ Yes | Minor (0.x.0) | More permissive |
| **Responses** |
| Add response field | ✅ Yes | Minor (0.x.0) | Clients ignore unknown fields |
| Remove response field | ❌ No | Major (x.0.0) | Clients expect it |
| Change response structure | ❌ No | Major (x.0.0) | Array ↔ Object, wrapping, etc. |
| Change field type | ❌ No | Major (x.0.0) | String → Number breaks parsing |
| **Validation** |
| Stricter validation | ❌ No | Major (x.0.0) | Rejects previously valid inputs |
| Relaxed validation | ✅ Yes | Minor (0.x.0) | Accepts more inputs |
| **Other** |
| Update descriptions | ✅ Yes | Patch (0.0.x) | Informational only |
| Bug fix | ✅ Yes | Patch (0.0.x) | Corrects behavior |
| Performance improvement | ✅ Yes | Patch (0.0.x) | No functional change |
| Add prompt/resource | ✅ Yes | Minor (0.x.0) | Optional features |
| Remove prompt/resource | ❌ No | Major (x.0.0) | If clients depend on it |

---

## Migration Strategies

### Strategy 1: Deprecation Period (Recommended)

For breaking changes like renaming tools, support both versions temporarily:

```typescript
// v0.2.0: Support both old and new names
server.registerTool('list_endpoints', {
  description: '⚠️ DEPRECATED: Use list_operations instead. This tool will be removed in v0.3.0.',
  inputSchema: listOperationsSchema
}, async (args) => {
  // Log deprecation warning
  console.warn('list_endpoints is deprecated, use list_operations');
  // Delegate to new implementation
  return handleListOperations(args);
});

server.registerTool('list_operations', {
  description: 'List all API operations from an OpenAPI document...',
  inputSchema: listOperationsSchema
}, handleListOperations);
```

**Timeline:**
- **v0.2.0**: Both tools available, old one marked deprecated
- **v0.3.0**: Remove old tool

**Benefits:**
- Gives clients time to migrate
- Clear migration path
- No immediate breakage

---

### Strategy 2: Version Namespace

For major changes, create versioned tools:

```typescript
// v1.0.0
server.registerTool('v1_list_endpoints', ...);
server.registerTool('v2_list_operations', ...);
```

**Pros:** Clear versioning
**Cons:** Clutters tool namespace

---

### Strategy 3: Feature Detection

Use tool descriptions to indicate capabilities:

```typescript
server.registerTool('list_operations', {
  description: 'List API operations. [SUPPORTS: filtering by method, excluding deprecated]',
  inputSchema: { /* ... */ }
});
```

Clients can parse capabilities from description.

---

## Testing Compatibility

### 1. Test Matrix

Test new versions against old client behavior:

```typescript
// Test: Old client calling old tool name
describe('Backward Compatibility', () => {
  it('should support deprecated tool names in v0.2.0', async () => {
    const result = await client.callTool('list_endpoints', {
      documentId: 'test-id'
    });
    expect(result).toBeDefined();
  });
  
  it('should warn when using deprecated tools', async () => {
    // Check for deprecation warning in logs
  });
});
```

### 2. Schema Validation

Ensure old requests still validate:

```typescript
// Old request format
const oldRequest = {
  documentId: 'abc-123'
};

// Should still work with new schema
const newSchema = {
  documentId: { type: 'string', required: true },
  includeExamples: { type: 'boolean' }  // New optional param
};

validate(oldRequest, newSchema); // Should pass
```

### 3. Response Validation

Ensure responses contain expected fields:

```typescript
const response = await callTool();

// Old fields must still exist
expect(response.path).toBeDefined();
expect(response.method).toBeDefined();

// New fields are optional
expect(response.deprecated).toBeDefined(); // v0.2.0+
```

---

## Best Practices Summary

1. **Always consider existing clients** - Assume clients can't be updated immediately
2. **Use deprecation periods** - Give clients time to migrate (at least one major version)
3. **Add, don't remove** - Favor adding optional parameters over changing required ones
4. **Document breaking changes** - Use CHANGELOG.md to list all breaking changes
5. **Test compatibility** - Write tests that verify old client behavior still works
6. **Version thoughtfully** - Follow semantic versioning strictly
7. **Communicate clearly** - Use tool descriptions to indicate deprecation
8. **Provide migration guides** - Document how to update client code

---

## Example: Real-World Breaking Change

**Scenario:** You want to rename `list_endpoints` to `list_operations` for better OpenAPI terminology.

### ❌ Bad Approach (Immediate Break)
```typescript
// v0.2.0 - Breaks all existing clients!
server.registerTool('list_operations', ...);
// list_endpoints removed
```

### ✅ Good Approach (Deprecation Period)
```typescript
// v0.2.0 - Both available
server.registerTool('list_endpoints', {
  description: '⚠️ DEPRECATED: Use list_operations. Removal planned for v0.3.0.',
  ...
}, delegateToListOperations);

server.registerTool('list_operations', {
  description: 'List all API operations...',
  ...
}, handleListOperations);

// CHANGELOG.md
## v0.2.0
### Deprecated
- `list_endpoints` - Use `list_operations` instead
- `search_endpoints` - Use `search_operations` instead

### Added
- `list_operations` - Renamed from list_endpoints for correct OpenAPI terminology
- `search_operations` - Renamed from search_endpoints

// v0.3.0 - Safe to remove old names
server.registerTool('list_operations', ...);
// list_endpoints removed - clients had full version to migrate
```

---

## Conclusion

Backward compatibility in MCP servers is about **respecting existing clients** while allowing the server to evolve. When in doubt:
- **Err on the side of compatibility** - Add, don't remove
- **Communicate changes clearly** - CHANGELOG + deprecation warnings
- **Give time for migration** - Minimum one major version cycle

This ensures a smooth evolution of your MCP server while maintaining trust with consumers.
