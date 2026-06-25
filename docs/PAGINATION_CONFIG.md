# Global Pagination Configuration Feature

## Summary

Added a global `defaultPageSize` configuration option that controls the default page size for all pagination features across the MCP server. This makes pagination behavior consistent and easily configurable without code changes.

## Changes Made

### 1. Configuration System ([config.ts](src/config.ts))
- Added `defaultPageSize: number` to `AppConfig` interface
- Set default value to `50` in `DEFAULT_CONFIG`
- Added CLI argument parsing: `--default-page-size=N`
- Added environment variable support: `DEFAULT_PAGE_SIZE=N`
- Added YAML config file support: `defaultPageSize: N`

### 2. OpenAPI Extractor ([extractor.ts](src/extractor.ts))
- Added `defaultPageSize` property to `OpenAPIExtractor` class
- Updated constructor to accept `defaultPageSize` parameter (default: 50)
- Modified `extractOperationsPaginated()` to use `this.defaultPageSize` instead of hardcoded 50

### 3. MCP Server ([mcp-streamable-server.ts](src/mcp-streamable-server.ts))
- Added `defaultPageSize` parameter to `createMcpServerInstance()`
- Added `defaultPageSize` parameter to `createStreamableHTTPMCPServer()`
- Updated all pagination logic to use the configured default:
  - `extract_operations` tool: Uses `defaultPageSize` instead of hardcoded 50
  - `list_documents` tool: Uses `defaultPageSize` instead of hardcoded 50
  - `get_upload_history` tool: Description updated to reflect configurable default
- Updated tool descriptions to show configurable defaults dynamically

### 4. Main Entry Point ([index.ts](src/index.ts))
- Pass `config.defaultPageSize` to `OpenAPIExtractor` constructor
- Pass `config.defaultPageSize` to `createStreamableHTTPMCPServer()`
- Added pagination info to startup logs
- Added `defaultPageSize` to configuration debug logging

### 5. Configuration Files
- **[config.yaml](config.yaml)**: Added `defaultPageSize: 50` with documentation
- **[config-pagination-10.yaml](config-pagination-10.yaml)**: Example config with `defaultPageSize: 10` for testing

### 6. Documentation
- **[README.md](README.md)**: 
  - Updated tool descriptions to mention configurable defaults
  - Added `defaultPageSize` to configuration options
  - Added examples for CLI, environment variables, and config.yaml
- **[AGENTS.md](AGENTS.md)**: Added `DEFAULT_PAGE_SIZE` to environment variables section

## Usage Examples

### 1. Using Environment Variable (Recommended for Development)
```bash
export DEFAULT_PAGE_SIZE=10
npm start
```

### 2. Using Command-Line Argument
```bash
node build/index.js --default-page-size=10
```

### 3. Using Configuration File
```yaml
# config.yaml
defaultPageSize: 10
```

```bash
npm start
# or
CONFIG_FILE=config-pagination-10.yaml npm start
```

### 4. Testing Different Page Sizes
```bash
# Large datasets (fewer pages, better performance)
DEFAULT_PAGE_SIZE=100 npm start

# Small datasets (more pages, easier testing)
DEFAULT_PAGE_SIZE=10 npm start

# Default behavior (balanced)
npm start  # Uses defaultPageSize: 50
```

## Impact on MCP Tools

All pagination-related MCP tools now respect the configured default:

| Tool | Parameter | Default Behavior |
|------|-----------|------------------|
| `extract_operations` | `page_size` | Uses `defaultPageSize` if not specified (max: 200) |
| `list_documents` | `limit` | Uses `defaultPageSize` if not specified |
| `get_upload_history` | `limit` | Uses `defaultPageSize` if not specified |

**Note**: Users can still override the default on a per-request basis by explicitly providing the parameter value.

## Configuration Priority

Configuration follows this priority order (highest to lowest):
1. **Command-line arguments** (`--default-page-size=N`)
2. **Environment variables** (`DEFAULT_PAGE_SIZE=N`)
3. **Configuration file** (`config.yaml` or `CONFIG_FILE` env var)
4. **Default value** (50)

## Benefits

1. **Consistency**: All pagination features use the same default
2. **Flexibility**: Easy to change without modifying code
3. **Testing**: Can set to 10 for easier testing with smaller result sets
4. **Performance**: Can set to 100+ for better performance with large datasets
5. **Environment-specific**: Different values for dev (10), staging (50), prod (100)

## Backward Compatibility

✅ **Fully backward compatible**
- Default value remains 50 (existing behavior)
- All tools continue to work without configuration changes
- Users can explicitly specify page sizes to override defaults

## Example Server Output

When starting the server with `DEFAULT_PAGE_SIZE=10`:

```
[INFO ] Starting OpenAPI Datastore Server...
[DEBUG] Configuration loaded {
  logLevel: 'DEBUG',
  uploadPort: 3002,
  mcpPort: 3001,
  datastoreDir: './datastore',
  datastoreQuotaGB: 10,
  cacheMaxSize: 100,
  defaultPageSize: 10,
  ...
}
...
[INFO ] Pagination:
[INFO ]   - Default page size: 10 items
[INFO ]   - Override: Set DEFAULT_PAGE_SIZE env var or --default-page-size CLI arg
```

## Testing

To test the new feature:

```bash
# Build the project
npm run build

# Test with default (50)
npm start

# Test with custom value (10)
DEFAULT_PAGE_SIZE=10 npm start

# Test with config file
CONFIG_FILE=config-pagination-10.yaml npm start

# Run test suite
npm test
```

## Related Files

- `src/config.ts` - Configuration system
- `src/extractor.ts` - OpenAPI extractor with pagination
- `src/mcp-streamable-server.ts` - MCP server with tools
- `src/index.ts` - Main entry point
- `config.yaml` - Default configuration
- `config-pagination-10.yaml` - Example with defaultPageSize=10
- `README.md` - User documentation
- `AGENTS.md` - Developer documentation
