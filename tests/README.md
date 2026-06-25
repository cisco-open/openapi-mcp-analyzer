# MCP Tools Test Suite

Comprehensive test suite for all 25 MCP tools using Bats (Bash Automated Testing System). 50 tests across three test files.

## Test Framework: Bats

**Why Bats?**
- ✅ Native Bash testing - Familiar syntax for shell scripts
- ✅ TAP (Test Anything Protocol) output - Industry standard
- ✅ Isolated tests - Each test runs independently  
- ✅ Setup/Teardown hooks - Shared setup, independent execution
- ✅ CI/CD friendly - Works with GitHub Actions, Jenkins, etc.
- ✅ Rich assertions - Clear pass/fail with helpful error messages
- ✅ Widely used - Standard for CLI tools (Docker, Homebrew, etc.)

## Installation

### Option 1: Via npm (Recommended)
```bash
npm install
```

### Option 2: System Package Manager

**macOS:**
```bash
brew install bats-core
```

**Ubuntu/Debian:**
```bash
sudo apt-get install bats
```

**Manual install:**
```bash
git clone https://github.com/bats-core/bats-core.git
cd bats-core
sudo ./install.sh /usr/local
```

## Running Tests

### Prerequisites
Start the MCP server in another terminal:
```bash
npm run dev
```

### Run All Tests (no orchestrator needed)
```bash
npm run test:integration
# or, if server already running:
npm run test:base && npm run test:oasdiff
```

### Run All Tests (with orchestrator)
```bash
npm run test:integration+orchestrator
# or, if full stack already running:
npm run test:all
```

### Run Individual Suites
```bash
bats tests/test-tools.bats                         # 14 base tests
bats tests/test-orchestrator-integration.bats      # 22 orchestrator tests
bats tests/test-oasdiff-integration.bats           # 14 oasdiff tests
```

### Run Specific Test
```bash
bats tests/test-tools.bats --filter "get_document_info"
bats tests/test-tools.bats --filter "extract_operations"
```

### Output Formats

**Standard (human-readable):**
```bash
npm test
```

**TAP (Test Anything Protocol):**
```bash
npm run test:tap
```

**JUnit XML (for CI/CD):**
```bash
npm run test:junit
# Creates test-results.xml
```

## Test Structure

### Setup Phase (Runs Once)
1. **`setup_file()`** - Uploads test document once for all tests
   - Checks servers are running
   - Uploads `examples/petstore.yaml`
   - Saves documentId for all tests
   
### Independent Tests

**`test-tools.bats` — 14 base tests:**
Each test runs independently and can be executed in any order:

1. **Tool 1: get_upload_instructions** - Returns workflow instructions
2. **Tool 2: get_document_info** - Returns API title and version
3. **Tool 3: list_operations** - Lists all operations
4. **Tool 3b: list_operations (filter)** - Filters by GET method
5. **Tool 4: search_operations** - Finds operations by query
6. **Tool 5: extract_operations** - Extracts with default pagination
7. **Tool 5b: extract_operations (paginated)** - Paginates with page_size=2
8. **Tool 5c: extract_operations (filtered)** - Filters by deprecated=true
9. **Tool 6: get_security_schemes** - Returns security definitions
10. **Tool 7: get_schemas** - Returns data models
11. **Tool 8: validate_structure** - Validates OpenAPI document
12. **Tool 9: get_statistics** - Returns API statistics
13. **Error Handling: Invalid document ID** - Tests error responses
14. **Error Handling: Invalid page number** - Tests pagination errors

**`test-orchestrator-integration.bats` — 22 orchestrator tests:**
- lint_document: submit, status, message, invalid doc handling
- get_lint_status: job status, progress, invalid job id
- get_lint_results: completed results, summary format, issues-only format
- invalidate_lint_cache: success confirmation
- End-to-end workflow, performance (<10s), concurrent jobs, error responses
- Requires `npm run start+orchestrator`

**`test-oasdiff-integration.bats` — 14 oasdiff tests:**
- compare_documents: markdown/json/text formats, same-doc (no changes), error cases
- detect_breaking_changes: json/markdown formats, same-doc, failOn=WARN, specific change types, error cases
- Requires oasdiff binary on PATH

### Teardown Phase (Runs Once)
1. **`teardown_file()`** - Cleans up test document

## Test Output Example

```
 ✓ Tool 1: get_upload_instructions - Returns workflow instructions
 ✓ Tool 2: get_document_info - Returns API title and version
 ✓ Tool 3: list_operations - Lists all operations
 ✓ Tool 3b: list_operations - Filters by GET method
 ✓ Tool 4: search_operations - Finds operations by query
 ✓ Tool 5: extract_operations - Extracts with default pagination
 ✓ Tool 5b: extract_operations - Paginates with page_size=2
 ✓ Tool 5c: extract_operations - Filters by deprecated=true
 ✓ Tool 6: get_security_schemes - Returns security definitions
 ✓ Tool 7: get_schemas - Returns data models
 ✓ Tool 8: validate_structure - Validates OpenAPI document
 ✓ Tool 9: get_statistics - Returns API statistics
 ✓ Error Handling: Invalid document ID returns error
 ✓ Error Handling: extract_operations with invalid page returns error

14 tests, 0 failures

# With npm run test:integration+orchestrator (all three suites):
50 tests, 0 failures, 1 skipped
```

## Test Configuration

Environment variables (optional):
```bash
export UPLOAD_URL=http://localhost:3002
export MCP_URL=http://localhost:3001
npm test
```

## Continuous Integration

### GitHub Actions Example
```yaml
name: Test MCP Tools
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '18'
      - run: npm install
      - run: npm run build
      - run: npm run dev &
      - run: sleep 5  # Wait for server to start
      - run: npm run test:junit
      - uses: actions/upload-artifact@v3
        with:
          name: test-results
          path: test-results.xml
```

## Debugging Tests

### Verbose output:
```bash
bats tests/test-tools.bats --verbose-run
```

### Run single test with debug:
```bash
bats tests/test-tools.bats --filter "get_document_info" --verbose-run
```

### Check setup output:
```bash
bats tests/test-tools.bats --show-output-of-passing-tests
```

## Test Coverage

| Tool | Test Coverage |
|------|---------------|
| get_upload_instructions | ✅ Basic functionality |
| get_document_info | ✅ API metadata extraction |
| list_operations | ✅ List all + filter by method |
| search_operations | ✅ Search by query string |
| extract_operations | ✅ Pagination + Filters + Error handling |
| get_security_schemes | ✅ Security definitions |
| get_schemas | ✅ Data model extraction |
| validate_structure | ✅ Document validation |
| get_statistics | ✅ Statistics calculation |
| Error Handling | ✅ Invalid IDs + Invalid pagination |

## Writing New Tests

Add new test to `tests/test-tools.bats`:

```bash
@test "Tool X: my_new_tool - Does something" {
    response=$(call_mcp_tool "my_new_tool" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Assertions
    [ "$(echo "$result" | jq -r '.field')" = "expected_value" ]
}
```

## Troubleshooting

### Server not running
```
ERROR: Upload server not running on http://localhost:3002
```
**Solution:** Start server with `npm run dev`

### Document upload fails
```
ERROR: Failed to upload document
```
**Solution:** Check `examples/petstore.yaml` exists

### Test hangs
**Solution:** Check server logs for errors, ensure ports 3001/3002 are free

### jq not found
```
bash: jq: command not found
```
**Solution:** Install jq: `brew install jq` or `sudo apt-get install jq`

## Benefits of This Approach

1. **Independent Tests** - Each test can run alone or with others
2. **Shared Setup** - Upload happens once, not per test (faster)
3. **TAP Output** - Standard format for CI/CD pipelines
4. **Selective Running** - Test only what you're working on
5. **Clear Failures** - Helpful error messages show exactly what failed
6. **No Dependencies** - Pure Bash, works everywhere
7. **CI/CD Ready** - JUnit XML output for build systems

## Test File Organization

- **`test-tools.bats`** - Base test suite (14 tests, base MCP tools) ← **You are here**
- **`test-orchestrator-integration.bats`** - Linting workflow tests (22 tests)
- **`test-oasdiff-integration.bats`** - Document comparison tests (14 tests)
- **`test-upload.sh`** - Quick smoke test for HTTP upload API only
- **`upload.sh`** - Manual upload helper script

Use `npm test` to run the comprehensive Bats test suite.  
Use `./tests/test-upload.sh` for a quick smoke test of just the upload API.  
Use `./tests/upload.sh <file>` to manually upload files and get document IDs.
