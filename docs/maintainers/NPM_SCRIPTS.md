# NPM Scripts Reference

Quick reference for all available npm scripts in the MCP OpenAPI Analysis server.

## Development

```bash
# Build TypeScript (compile to build/)
npm run build

# Start the server (production mode)
npm start

# Development mode (watch & auto-reload)
npm run dev
```

## Testing

```bash
# Run all tests (base + spectify integration)
npm test
# ✓ 14 base MCP tools tests
# ✓ 22 Spectify integration tests
# Total: 36 tests

# Run only base MCP tools tests
npm run test:base
# Tests: get_document_info, list_operations, extract_operations, etc.

# Run only Spectify integration tests
npm run test:spectify
# Tests: lint_document, get_lint_status, get_lint_results, etc.

# Run all tests explicitly
npm run test:all
# Same as npm test

# TAP format output (for CI/CD parsing)
npm run test:tap

# JUnit XML output (for CI/CD reporting)
npm run test:junit
# Generates: test-results.xml, test-spectify-results.xml
```

## Utilities

```bash
# Dump MCP contract (server must be running)
npm run dump
# Requires: mcpcontract CLI tool
# Output: dumps/contract-XXX.yaml

# Cleanup old document versions
npm run cleanup-versions
# Options: --dry-run, --keep=N
```

## Prerequisites

### For Base Tests
- MCP server running on port 3001
- Upload server running on port 3002

### For Spectify Integration Tests
- MCP server running on port 3001
- Upload server running on port 3002
- **Spectify service running on port 3003**

### Starting Services

```bash
# Terminal 1: Start MCP + Upload Server
npm start

# Terminal 2: Start orchestrator daemon (for integration tests)
spectifyd
```

## Test Output Examples

### Success (all passing)
```
$ npm test

> openapi-analysis-mcp@0.4.1 test
> bats tests/test-tools.bats && bats tests/test-spectify-integration.bats

1..14
ok 1 Tool 1: get_upload_instructions - Returns workflow instructions
ok 2 Tool 2: get_document_info - Returns API title and version
...
ok 14 Error Handling: extract_operations with invalid page returns error

1..22
ok 1 spectify integration shows as available in health check
ok 2 mcp server reports 13 tools when spectify enabled
...
ok 22 lint tools return structured error responses
```

### Partial Failure
```
$ npm run test:spectify

not ok 20 can submit multiple lint jobs concurrently
# (in test file tests/test-spectify-integration.bats, line 391)
# [ "$job1" != "$job2" ]' failed
```

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Tests
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '20'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Build
        run: npm run build
      
      - name: Start MCP Server
        run: npm start &
        
      - name: Wait for server
        run: sleep 5
      
      - name: Run base tests
        run: npm run test:base
      
      - name: Start orchestrator daemon
        run: spectifyd &
        
      - name: Wait for orchestrator
        run: sleep 5
      
      - name: Run orchestrator integration tests
        run: npm run test:spectify
      
      - name: Generate test report
        if: always()
        run: npm run test:junit
      
      - name: Upload test results
        if: always()
        uses: actions/upload-artifact@v3
        with:
          name: test-results
          path: test-*.xml
```

## Troubleshooting

### Tests Fail: "Services are not running"

```bash
# Check MCP server
curl http://localhost:3001/health

# Check Upload server
curl http://localhost:3002/health

# Check Spectify (for integration tests)
curl http://localhost:3003/health

# Restart if needed
npm start
```

### Build Errors

```bash
# Clean build directory
rm -rf build/

# Rebuild
npm run build

# Check TypeScript errors
npx tsc --noEmit
```

### Test Timeouts

```bash
# Run with trace to see where it hangs
npx bats tests/test-spectify-integration.bats --trace

# Check service logs
tail -f /tmp/mcp-server.log
tail -f /tmp/spectify.log
```

## Related Documentation

- [QUICKSTART.md](./QUICKSTART.md) - Getting started guide
- [ARCHITECTURE.md](./ARCHITECTURE.md) - System architecture
- [ORCHESTRATOR_INTEGRATION_TESTING.md](./ORCHESTRATOR_INTEGRATION_TESTING.md) - Detailed test documentation
- [tests/README.md](../tests/README.md) - Test suite documentation
