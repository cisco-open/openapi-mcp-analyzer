# Logging Configuration

The OpenAPI Analysis MCP Server includes a comprehensive logging system with configurable log levels.

## Log Levels

The following log levels are supported (from most to least verbose):

- **DEBUG** - Detailed diagnostic information for development and troubleshooting
- **INFO** - General informational messages about application progress
- **WARN** - Warning messages for potentially problematic situations
- **ERROR** - Error messages for serious problems

## Configuration Methods

Log levels can be configured in three ways, with the following priority (highest to lowest):

### 1. Command-Line Arguments (Highest Priority)

```bash
node build/index.js --log-level=info
node build/index.js --log-level=debug
node build/index.js --log-level=warn
node build/index.js --log-level=error
```

### 2. Environment Variables

```bash
export LOG_LEVEL=info
node build/index.js

# Or inline:
LOG_LEVEL=debug node build/index.js
```

### 3. Configuration File (`config.yaml`)

Create or edit `config.yaml` in the project root:

```yaml
# Logging configuration
logLevel: DEBUG  # or INFO, WARN, ERROR
```

### 4. Default Value

If no configuration is provided, the default log level is **DEBUG**.

## Other Configuration Options

The `config.yaml` file and command-line arguments also support:

```yaml
# config.yaml
logLevel: DEBUG
uploadPort: 3002        # HTTP upload API port
mcpPort: 3001          # MCP server port
storageDir: ./uploads  # Document storage directory
documentTtlHours: 24   # Document time-to-live in hours
```

Command-line equivalents:
```bash
node build/index.js \
  --log-level=info \
  --upload-port=3002 \
  --mcp-port=3001 \
  --storage-dir=./uploads \
  --ttl-hours=24
```

## Log Format

All log messages follow this format:

```
[timestamp] [LEVEL] [component] message [optional data]
```

Example:
```
[2025-10-23T08:10:23.890Z] [INFO]  [main] Server ready! 🚀
[2025-10-23T08:10:23.894Z] [DEBUG] [upload] Upload server bound to port 3002
```

## Components

Log messages are tagged with the following components:

- **main** - Main application startup and coordination
- **upload-server** - HTTP upload API operations
- **mcp-server** - MCP protocol server operations
- **document-store** - Document storage and retrieval

## Examples

### Development Mode (Verbose)
```bash
# Show all debug information
npm run dev
# or
node build/index.js --log-level=debug
```

### Production Mode (Quiet)
```bash
# Show only important messages
node build/index.js --log-level=info
# or even quieter
node build/index.js --log-level=warn
```

### Troubleshooting
```bash
# Full debug output
LOG_LEVEL=debug node build/index.js
```

## Testing Logging

Run the test script to see logging at different levels:

```bash
./tests/test-logging.sh
```

## Configuration Priority Example

If you have:
- `config.yaml` with `logLevel: INFO`
- Environment variable `LOG_LEVEL=warn`
- Command-line arg `--log-level=debug`

The effective log level will be **DEBUG** (command-line has highest priority).
