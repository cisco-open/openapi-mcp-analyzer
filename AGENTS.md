# AGENTS.md

This file provides context and instructions for AI coding agents working on the OpenAPI Analysis MCP Server project.

## Project Overview

This is a Model Context Protocol (MCP) server that analyzes large OpenAPI/Swagger documents (100K-1M+ lines). It uses a **hybrid cache + persistent datastore architecture**:

- **HTTP Upload API** (port 3002) - Accepts file uploads with metadata headers, returns document IDs
- **MCP Server** (port 3001) - StreamableHTTP transport with `/mcp` endpoint
- **DocumentCoordinator** - Orchestrates cache and datastore interactions
- **DocumentCache** - In-memory performance layer (1h TTL, max 100 docs, LRU eviction)
- **DatastoreManager** - Persistent storage layer (./datastore/, 10GB quota, no TTL)
- **Analyzer** - Performs OpenAPI analysis (operations, schemas, security, etc.)
- **Extractor** - Paginated operation extraction with filtering

**Key Design Principles**:
1. LLMs never see raw OpenAPI documents - only structured analysis results
2. All documents systematically persisted to disk (no automatic expiry)
3. Cache and datastore architecturally separated (enables future migration to external DB)
4. Write-through pattern (cache + datastore updated together)
5. Cache-aside pattern (cache miss → reload from datastore)

**Transport Architecture**: 
- Uses StreamableHTTP transport (stateless pattern with concurrent connections)
- Allows server to run independently from AI agents
- Built with McpServer high-level API (SDK recommended pattern)

**Linting Orchestrator Integration (v0.6.1+):**
- Graceful degradation: MCP starts with or without the orchestrator daemon (`spectifyd`)
- Auto-reconnection every 30 seconds
- Lint tools return 503 when the orchestrator is unavailable
- Other MCP features unaffected (upload, search, analysis)
- See `docs/maintainers/GRACEFUL_DEGRADATION.md` for architecture details

📖 **[Linting Orchestrator README](https://github.com/cisco-open/linting-orchestrator#readme)** — binaries, deployment modes, and port conventions

**Integration Overview:**
- MCP Port: `3001` (MCP protocol for AI agents)
- Upload Port: `3002` (document upload/storage API)
- Orchestrator Port: `3004` (spectifyd companion mode default; standalone default is `3003`)
- Documents uploaded to MCP, linted by the orchestrator
- MCP manages datastore, orchestrator accesses via filesystem

## Setup Commands

```bash
# Clone MCP repository
git clone https://github.com/cisco-open/openapi-mcp-analyzer.git
cd openapi-mcp-analyzer

# Clone orchestrator monorepo next to MCP (used by local file dependency)
git clone https://github.com/cisco-open/linting-orchestrator.git ../linting-orchestrator

# Build document-store package first
cd ../linting-orchestrator
npm install
npm run build --workspace=@cisco-open/linting-document-store

# Install dependencies
cd ../openapi-mcp-analyzer
npm install

# Build TypeScript
npm run build

# Start MCP (works with or without the orchestrator)
npm start

# Or use automated orchestrator launcher
npm run start+orchestrator

# Development mode (watch and auto-reload)
npm run dev

# Production mode (run built app)
npm start
```

## Project Structure

```
/
├── src/                        # Source code
│   ├── index.ts                # Main entry point - MCP + HTTP server startup
│   ├── upload-server.ts        # Fastify HTTP API for file uploads (metadata headers)
│   ├── document-coordinator.ts # Orchestration layer (cache + datastore)
│   ├── document-cache.ts       # In-memory cache (1h TTL, LRU eviction)
│   ├── datastore-manager.ts    # Persistent storage (quota, versioning, search)
│   ├── analyzer.ts             # OpenAPI analysis logic
│   ├── extractor.ts            # Paginated operation extraction with filtering
│   ├── config.ts               # Configuration management (CLI, env, YAML)
│   ├── logger.ts               # Structured logging with context prefixes
│   ├── cleanup-versions.ts     # Version management script
│   └── mcp-streamable-server.ts # StreamableHTTP transport implementation (McpServer)
│
├── docs/                       # Documentation
│   ├── QUICKSTART.md           # Quick start guide for users
│   ├── PROJECT_SUMMARY.md      # Project summary
│   ├── MCP_COMPATIBILITY.md    # Compatibility expectations
│   ├── PAGINATION_CONFIG.md    # User-facing pagination settings
│   ├── maintainers/            # Design/implementation references
│   │   ├── ARCHITECTURE.md
│   │   ├── OPENAPI_DATASTORE.md
│   │   └── STREAMABLE_HTTP_BEST_PRACTICES.md
│   └── dust/                   # Historical planning/obsolete notes
│       ├── CHANGELOG_DISCOVERY.md
│       └── COMPARISON.md
│
├── tests/                      # Testing scripts
│   ├── test-tools.bats         # Comprehensive test suite (14 tests, 11 MCP tools)
│   ├── test-upload.sh          # Quick smoke test for HTTP upload API
│   ├── upload.sh               # Helper: upload OpenAPI files
│   └── README.md               # Test documentation
│
├── examples/                   # Sample OpenAPI documents
│   ├── petstore.yaml           # Example Pet Store API (YAML)
│   └── petstore.json           # Example Pet Store API (JSON)
│
├── datastore/                  # Persistent storage directory (gitignored)
│   ├── documents/              # Stored OpenAPI documents
│   ├── metadata.json           # Document metadata index
│   └── search-index.json       # Search optimization index
│
├── build/                      # Compiled JavaScript output (generated)
├── node_modules/               # Dependencies (generated)
├── package.json                # NPM package configuration
├── tsconfig.json               # TypeScript configuration
├── config.yaml                 # Runtime configuration (optional)
├── mcp-config.example.json     # Example MCP client configurations
├── CHANGELOG.md                # Version history and release notes
├── AGENTS.md                   # This file - AI agent instructions (root for discoverability)
└── README.md                   # Main project documentation
```

## Document Store Package

This project consumes the document-store library from the linting orchestrator monorepo as a local package dependency.

**Dependency**: `@cisco-open/linting-document-store`  
**Resolution mode**: `file:../spectify/packages/document-store` _(TODO: update to `file:../linting-orchestrator/packages/document-store` once local repo is renamed)_  
**Repository**: https://github.com/cisco-open/linting-orchestrator

**Key Integration Points:**
- `DocumentCoordinator` - Orchestrates cache and datastore operations
- `DocumentCache` - In-memory LRU cache (1h TTL, max 100 docs)
- `DatastoreManager` - Persistent storage with versioning and quota

**Local package update workflow:**

```bash
# Rebuild document-store after changes in orchestrator repo
cd ../linting-orchestrator
npm run build --workspace=@cisco-open/linting-document-store

# Re-install in MCP if package metadata changed
cd ../openapi-mcp-analyzer
npm install
```

**Import Examples:**
```typescript
import { DocumentCoordinator } from '@cisco-open/linting-document-store';
```

**Important Notes:**
- Import from `@cisco-open/linting-document-store` package exports, not relative build paths
- Rebuild the package in `../linting-orchestrator` after pulling updates to document-store
- Keep MCP and orchestrator checkouts side-by-side unless you also update the `file:` dependency path

## Code Style & Conventions

- **TypeScript**: Strict mode enabled, ES2022 target
- **Module System**: ES modules (`.js` extensions in imports required)
- **Async/Await**: Prefer over callbacks or raw promises
- **Error Handling**: Throw descriptive errors, catch at boundaries
- **Naming**: 
  - camelCase for variables/functions
  - PascalCase for classes/interfaces
  - UPPER_CASE for constants
- **Comments**: Document public APIs and complex logic only

## Testing Instructions

```bash
# Comprehensive test suite (all 11 MCP tools, 14 test cases)
npm test

# Quick smoke test (HTTP upload API only)
./tests/test-upload.sh

# Cleanup old versions
node build/cleanup-versions.js --dry-run --keep=5

# Manual testing workflow:
# Terminal 1: Start server
npm run dev

# Terminal 2: Upload and test
./tests/upload.sh examples/petstore.yaml
curl http://localhost:3002/health        # Upload server
curl http://localhost:3001/health        # MCP server (shows mode: stateless)
curl http://localhost:3002/documents     # List uploaded documents with metadata
curl http://localhost:3002/stats         # Datastore and cache statistics
```

**Test Framework: Bats (Bash Automated Testing System)**
- 14 independent test cases covering all 11 MCP tools
- TAP output format for CI/CD integration
# Run orchestrator integration tests (requires spectifyd running)
npx bats tests/test-orchestrator-integration.bats --filter "list_rulesets"
- See `tests/README.md` for detailed test documentation

**What to test when making changes:**
- Upload various OpenAPI formats (JSON, YAML, OpenAPI 3.0/3.1, Swagger 2.0)
- Test metadata headers (X-API-Name, X-Tags, X-Organization, etc.)
- Verify datastore persistence (restart server, check documents still exist)
- Test cache behavior (document cached for 1h, then reloaded from datastore)
- Verify quota enforcement (upload until 10GB limit)
- Test new MCP tools: list_documents, search_datastore
- Test concurrent uploads/queries

## Adding New Analysis Features

### 1. Add analyzer method (src/analyzer.ts)

```typescript
export class OpenAPIAnalyzer {
  // Add your analysis method
  analyzeYourFeature(doc: StoredDocument): YourResultType {
    const description = doc.content;
    // Your analysis logic
    return results;
  }
}
```

### 2. Register MCP tool (src/index.ts)

In `ListToolsRequestSchema` handler, add:

```typescript
{
  name: 'your_tool_name',
  description: 'Clear description of what this tool does',
  inputSchema: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        description: 'The document ID'
      },
      // Add other parameters
    },
    required: ['documentId']
  }
}
```

### 3. Handle tool call (src/index.ts)

In `CallToolRequestSchema` handler, add case:

```typescript
case 'your_tool_name': {
  const result = analyzer.analyzeYourFeature(doc);
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
  };
}
```

### 4. Rebuild and test

```bash
npm run build
npm run dev
# Test via MCP client or curl
```

## Common Pitfalls

### Import Extensions Required
❌ `import { foo } from './module'`  
✅ `import { foo } from './module.js'`

ESM requires `.js` extensions even for `.ts` files.

### Async Server Startup
The HTTP server and MCP server start in parallel. HTTP must be ready before MCP tools can use document store.

```typescript
// Correct order in src/index.ts:
await documentStore.initialize();
const uploadServer = await createUploadServer(...);
await server.connect(transport);
```

### Document TTL Management
Documents auto-expire after 24h. Don't assume IDs are permanent. Consider adding persistence for production.

### Large File Handling
Files >1MB are written to disk (`uploads/` directory). Ensure sufficient disk space and cleanup.

### MCP Error Responses
Always return structured errors in MCP tool responses:

```typescript
return {
  content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
  isError: true
};
```

## Environment Variables

- `UPLOAD_PORT` - HTTP upload server port (default: 3002)
- `MCP_PORT` - MCP server port (default: 3001)
- `DATASTORE_DIR` - Persistent storage directory (default: ./datastore)
- `DATASTORE_QUOTA_GB` - Storage quota in GB (default: 10)
- `CACHE_MAX_SIZE` - Max documents in cache (default: 100)
- `DEFAULT_PAGE_SIZE` - Default page size for all pagination (default: 50)
- `LOG_LEVEL` - Logging level (DEBUG, INFO, WARN, ERROR)
- `NODE_ENV` - Set to 'production' for production mode

## Dependencies to Know

- `@modelcontextprotocol/sdk` - MCP protocol implementation
- `fastify` - HTTP server framework
- `yaml` - YAML parser for OpenAPI files
- `ajv` - JSON schema validation (currently unused, ready for advanced validation)

## Security Considerations

**Current State (Development):**
- No authentication on HTTP API
- No rate limiting
- Documents stored on disk without encryption
- No automatic expiry (persistent storage by design)
- 10GB quota enforced (configurable)

**For Production:**
- Add authentication (API keys, OAuth)
- Implement rate limiting per user
- Encrypt sensitive documents at rest
- Add audit logging
- Use Redis for distributed caching
- Consider S3/object storage for large files

## Performance Notes

- **Memory Usage**: Proportional to number and size of uploaded documents
- **Parsing**: YAML parsing is slower than JSON (encourage JSON uploads)
- **Caching Strategy**: Small docs (<1MB) in memory only, large docs written to disk
- **Concurrent Requests**: Fastify handles concurrency well, but document store is not currently optimized for high concurrency

## Debugging Tips

### Enable verbose logging
```typescript
// In src/upload-server.ts, change:
const fastify = Fastify({
  logger: {
    level: 'debug' // or 'trace'
  }
});
```

### Check MCP communication
MCP uses HTTP-based transports. You can test the endpoints directly:

```bash
# Check MCP server health (shows transport type)
curl http://localhost:3001/health

# Test StreamableHTTP connection
curl -X POST http://localhost:3001/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0.0"}}}'
```

### Inspect stored documents
```typescript
// Add to document-store.ts for debugging:
debugDump() {
  console.error('Stored documents:', Array.from(this.documents.keys()));
}
```

### Test MCP tools without LLM
Use the MCP Inspector or write a simple client:

```bash
# Install MCP inspector
npm install -g @modelcontextprotocol/inspector

# Run inspector
mcp-inspector node build/index.js
```

## Git Workflow

- Main branch: `main`
- Feature branches: `feature/your-feature-name`
- Bug fixes: `fix/issue-description`

### Before committing:
```bash
npm run build             # Ensure it compiles
npm test                  # Run comprehensive test suite
git status                # Check what you're committing
```

### Commit message format:
```
<type>: <description>

<optional body>

Types: feat, fix, docs, style, refactor, test, chore
```

Examples:
- `feat: add operation filtering by tags`
- `fix: handle malformed YAML gracefully`
- `docs: update AGENTS.md with debugging tips`

## Versioning and Changelog

This project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

### When to Update Version and CHANGELOG

**ALWAYS update both `package.json` version and `CHANGELOG.md` when:**
1. Adding/removing/changing MCP tools
2. Changing MCP tool parameters or response formats
3. Adding new features (analysis capabilities, APIs, etc.)
4. Fixing bugs that affect users
5. Making breaking changes

### Version Number Selection

**Ask the project maintainer to confirm version number before committing!**

Provide the following information:
1. **List of changes** (added features, fixes, breaking changes)
2. **Suggested version number** with reasoning
3. **Backward compatibility analysis**

#### Semantic Versioning Rules:

**MAJOR version (x.0.0) - Breaking changes:**
- Removing or renaming MCP tools
- Changing existing tool parameter names or types (required → optional is OK)
- Changing response structure in incompatible ways
- Removing or changing API endpoints

**Example MAJOR change:**
```
v0.2.0 → v1.0.0 or v0.3.0
- Renamed: list_endpoints → list_operations (breaking!)
```

**MINOR version (0.x.0) - New features (backward compatible):**
- Adding new MCP tools
- Adding optional parameters to existing tools
- Adding new fields to responses (existing fields unchanged)
- Adding new API endpoints

**Example MINOR change:**
```
v0.2.0 → v0.3.0
- Added: extract_operations tool (new feature, backward compatible)
```

**PATCH version (0.0.x) - Bug fixes:**
- Fixing bugs without changing API
- Documentation updates
- Internal refactoring
- Performance improvements

**Example PATCH change:**
```
v0.2.0 → v0.2.1
- Fixed: JSON upload parsing (bug fix, no API change)
```

### CHANGELOG.md Format

Follow [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) format:

```markdown
## [X.Y.Z] - YYYY-MM-DD

### Added
- New MCP tool `tool_name` with description
- New feature description

### Changed
- Changes to existing functionality (if backward compatible)

### Changed - BREAKING
- Breaking changes with migration guide

### Fixed
- Bug fixes

### Documentation
- Documentation updates

### Migration Guide (X.Y.Z → X.Y.Z)
- How users should update their code
```

### Example Workflow

```bash
# 1. Make changes (add new tool, fix bug, etc.)
vim src/analyzer.ts

# 2. Update version in package.json
vim package.json  # Update "version": "0.x.0"

# 3. Update CHANGELOG.md
vim CHANGELOG.md  # Add new section at top

# 4. Build and test
npm run build
npm test

# 5. Commit with descriptive message
git add .
git commit -m "feat: add extract_operations tool with pagination

- Added new MCP tool for detailed operation extraction
- Supports pagination (page, page_size up to 200)
- Supports filtering (method, tag, deprecated)
- Version bump: 0.2.0 → 0.3.0 (MINOR - new feature)"

# 6. Push
git push origin feature/extract-operations
```

### Checklist for MCP Tool Changes

When adding/modifying/removing MCP tools:
- [ ] Update `src/mcp-streamable-server.ts` (tool registration)
- [ ] Update analyzer/extractor logic if needed
- [ ] Write tests in `tests/test-tools.bats`
- [ ] Run `npm test` to verify all tests pass
- [ ] **Update `package.json` version number**
- [ ] **Update `CHANGELOG.md` with changes**
- [ ] Update `README.md` "Available MCP Tools" section
- [ ] Update `AGENTS.md` if developer workflow changes
- [ ] Consult with maintainer on version number
- [ ] Commit with clear message including version bump reasoning

## Deployment Notes

### Running in Production

1. Build and start:
```bash
npm run build
npm start
# or with environment variables:
NODE_ENV=production npm start
```

2. Use a process manager:
```bash
# With PM2
pm2 start build/index.js --name openapi-mcp

# With systemd
# Create /etc/systemd/system/openapi-mcp.service
```

3. Configure reverse proxy (nginx/caddy) for HTTP API

4. Set appropriate `UPLOAD_PORT` via environment

### Docker (if needed)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY build/ ./build/
EXPOSE 3002
CMD ["node", "build/index.js"]
```

## Extending for Custom OpenAPI Analysis

This server is designed to be extended. Common extensions:

1. **Custom Linters**: Add lint rules in analyzer.ts
2. **Breaking Change Detection**: Compare two document IDs
3. **Code Generation**: Generate clients from OpenAPI documents
4. **Documentation Generation**: Create markdown from documents
5. **API Testing**: Generate test cases from examples

See `src/analyzer.ts` for the base implementation.

## Related Documentation

All documentation is organized in the `docs/` folder:

- `README.md` (root) - User-facing documentation
- `AGENTS.md` (root) - This file - AI agent instructions
- `docs/QUICKSTART.md` - Quick start guide for users
- `docs/maintainers/ARCHITECTURE.md` - System design and architecture
- `docs/dust/COMPARISON.md` - Design decision rationale
- `docs/maintainers/STREAMABLE_HTTP_BEST_PRACTICES.md` - Transport implementation best practices
- `docs/maintainers/WORKFLOW_DISCOVERY.md` - How agents discover the upload workflow
- `docs/PROJECT_SUMMARY.md` - Project summary

All test scripts are in the `tests/` folder:
- `tests/test-tools.bats` - Comprehensive test suite (14 tests, 9 MCP tools)
- `tests/test-upload.sh` - Quick smoke test (HTTP upload API)
- `tests/upload.sh` - Upload helper script
- `tests/README.md` - Detailed test documentation

## Questions?

This is agent-focused documentation. For human-readable docs, see README.md.

For MCP protocol details: https://modelcontextprotocol.io  
For OpenAPI specifications: https://spec.openapis.org/oas/latest
