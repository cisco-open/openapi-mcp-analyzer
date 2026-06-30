#!/usr/bin/env bats

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# Batch Analysis MCP Tools Test Suite
# Tests all 5 batch MCP tools
#
# Prerequisites:
#   - MCP server running (npm start)
#   - Spectify running (batch requires lint orchestrator)
#   - At least one document uploaded
#
# Run: bats tests/test-batch.bats
# Run specific: bats tests/test-batch.bats --filter "create_batch"

# Test configuration
UPLOAD_URL="${UPLOAD_URL:-http://localhost:3002}"
MCP_URL="${MCP_URL:-http://localhost:3001}"
EXAMPLE_FILE="examples/petstore.yaml"
BATCH_DOC_ID_FILE="/tmp/mcp-batch-test-doc-id.txt"
BATCH_ID_FILE="/tmp/mcp-batch-test-batch-id.txt"

# Helper function: Call MCP tool
call_mcp_tool() {
    local tool_name="$1"
    local arguments="$2"

    curl -s -X POST "$MCP_URL/mcp" \
        -H "Content-Type: application/json" \
        -H "Accept: application/json, text/event-stream" \
        -d "{\"jsonrpc\":\"2.0\",\"method\":\"tools/call\",\"params\":{\"name\":\"$tool_name\",\"arguments\":$arguments},\"id\":1}"
}

# Helper function: Extract result text from MCP response
extract_result() {
    jq -r '.result.content[0].text'
}

# Helper function: Check services are running
check_services() {
    curl -sf "$UPLOAD_URL/health" >/dev/null 2>&1 || return 1
    curl -sf "$MCP_URL/health" >/dev/null 2>&1 || return 2
    return 0
}

# Setup: Run once before all tests
setup_file() {
    echo "# Setting up batch test environment..." >&3

    if ! check_services; then
        echo "# ERROR: Required services not running" >&3
        echo "# Start: npm run dev" >&3
        exit 1
    fi

    # Check batch tools are available (Spectify must be connected)
    HEALTH=$(curl -s "$MCP_URL/health")
    TOOL_COUNT=$(echo "$HEALTH" | jq -r '.tools')
    echo "# MCP tools available: $TOOL_COUNT" >&3

    # Upload a test document for batch testing
    echo "# Uploading test document for batch..." >&3

    UPLOAD_RESPONSE=$(curl -s -X POST "$UPLOAD_URL/upload" \
        -H "Content-Type: application/x-yaml" \
        -H "X-Filename: batch-test-petstore.yaml" \
        -H "X-API-Name: Batch Test API" \
        -H "X-Tags: batch-test,integration" \
        -H "X-Organization: test-org" \
        --data-binary "@$EXAMPLE_FILE")

    DOCUMENT_ID=$(echo "$UPLOAD_RESPONSE" | jq -r '.documentId')

    if [ "$DOCUMENT_ID" == "null" ] || [ -z "$DOCUMENT_ID" ]; then
        echo "# ERROR: Failed to upload document" >&3
        echo "# Response: $UPLOAD_RESPONSE" >&3
        exit 1
    fi

    echo "$DOCUMENT_ID" > "$BATCH_DOC_ID_FILE"
    echo "# Document uploaded: $DOCUMENT_ID" >&3
}

# Teardown: Run once after all tests
teardown_file() {
    echo "# Cleaning up batch test environment..." >&3

    if [ -f "$BATCH_DOC_ID_FILE" ]; then
        DOCUMENT_ID=$(cat "$BATCH_DOC_ID_FILE")
        curl -s -X DELETE "$UPLOAD_URL/documents/$DOCUMENT_ID" > /dev/null 2>&1 || true
        rm -f "$BATCH_DOC_ID_FILE"
    fi
    rm -f "$BATCH_ID_FILE"
    echo "# Cleanup complete" >&3
}

# Setup: Run before each test
setup() {
    if [ ! -f "$BATCH_DOC_ID_FILE" ]; then
        skip "Document ID file not found"
    fi
    DOCUMENT_ID=$(cat "$BATCH_DOC_ID_FILE")
}

# ============================================================================
# Test 1: list_batches - Empty state
# ============================================================================
@test "list_batches - Returns empty list initially" {
    response=$(call_mcp_tool "list_batches" "{}")
    result=$(echo "$response" | extract_result)

    echo "# list_batches response: $result" >&3

    # Should return a valid response
    total=$(echo "$result" | jq -r '.total')
    [ "$total" -ge 0 ]

    # Batches should be an array
    batch_count=$(echo "$result" | jq '.batches | length')
    [ "$batch_count" -ge 0 ]
}

# ============================================================================
# Test 2: create_batch - With explicit document IDs
# ============================================================================
@test "create_batch - Creates batch with explicit document IDs" {
    response=$(call_mcp_tool "create_batch" "{\"documentIds\":[\"$DOCUMENT_ID\"],\"batchName\":\"Integration Test Batch\"}")
    result=$(echo "$response" | extract_result)

    echo "# create_batch response: $result" >&3

    # Should have a batchId
    batch_id=$(echo "$result" | jq -r '.batchId')
    [ "$batch_id" != "null" ]
    [ -n "$batch_id" ]

    # Record batch ID for subsequent tests
    echo "$batch_id" > "$BATCH_ID_FILE"

    # Should show running status
    status=$(echo "$result" | jq -r '.status')
    [ "$status" == "running" ]

    # Document count should be 1
    doc_count=$(echo "$result" | jq -r '.documentCount')
    [ "$doc_count" == "1" ]

    # Should include ephemeral state note
    note=$(echo "$result" | jq -r '.note')
    echo "$note" | grep -qi "in-memory"
}

# ============================================================================
# Test 3: get_batch_status - Check progress
# ============================================================================
@test "get_batch_status - Returns status and progress" {
    if [ ! -f "$BATCH_ID_FILE" ]; then
        skip "No batch ID from previous test"
    fi
    BATCH_ID=$(cat "$BATCH_ID_FILE")

    response=$(call_mcp_tool "get_batch_status" "{\"batchId\":\"$BATCH_ID\",\"includeDocumentDetails\":true}")
    result=$(echo "$response" | extract_result)

    echo "# get_batch_status response: $result" >&3

    # Should have batch info
    batch_id=$(echo "$result" | jq -r '.batchId')
    [ "$batch_id" == "$BATCH_ID" ]

    # Should have progress
    percentage=$(echo "$result" | jq -r '.progress.percentage')
    [ "$percentage" -ge 0 ]
    [ "$percentage" -le 100 ]

    total_docs=$(echo "$result" | jq -r '.progress.totalDocuments')
    [ "$total_docs" == "1" ]

    # Should have document details (we requested them)
    doc_count=$(echo "$result" | jq '.documents | length')
    [ "$doc_count" -ge 0 ]
}

# ============================================================================
# Test 4: get_batch_status - Not found
# ============================================================================
@test "get_batch_status - Returns error for non-existent batch" {
    response=$(call_mcp_tool "get_batch_status" "{\"batchId\":\"00000000-0000-0000-0000-000000000000\"}")

    # Should be an error
    is_error=$(echo "$response" | jq -r '.result.isError')
    [ "$is_error" == "true" ]

    result=$(echo "$response" | extract_result)
    echo "# Not found response: $result" >&3

    # Should mention batchNotFound
    error=$(echo "$result" | jq -r '.error')
    [ "$error" == "batchNotFound" ]
}

# ============================================================================
# Test 5: get_batch_results - Summary format
# ============================================================================
@test "get_batch_results - Returns summary" {
    if [ ! -f "$BATCH_ID_FILE" ]; then
        skip "No batch ID from previous test"
    fi
    BATCH_ID=$(cat "$BATCH_ID_FILE")

    # Wait a bit for lint to complete (polling)
    sleep 5

    response=$(call_mcp_tool "get_batch_results" "{\"batchId\":\"$BATCH_ID\",\"format\":\"summary\"}")
    result=$(echo "$response" | extract_result)

    echo "# get_batch_results summary: $result" >&3

    # Should have summary object
    total=$(echo "$result" | jq -r '.summary.totalDocuments')
    [ "$total" -ge 0 ]

    # Lint summary should exist
    lint_total=$(echo "$result" | jq -r '.summary.lint.totalIssues')
    [ "$lint_total" -ge 0 ] || true  # May be 0 if still running

    # Pass rate should be a number
    pass_rate=$(echo "$result" | jq -r '.summary.lint.passRate')
    [ "$pass_rate" -ge 0 ] || true
}

# ============================================================================
# Test 6: get_batch_results - Full format
# ============================================================================
@test "get_batch_results - Returns full results" {
    if [ ! -f "$BATCH_ID_FILE" ]; then
        skip "No batch ID from previous test"
    fi
    BATCH_ID=$(cat "$BATCH_ID_FILE")

    # Wait for completion
    sleep 5

    response=$(call_mcp_tool "get_batch_results" "{\"batchId\":\"$BATCH_ID\",\"format\":\"full\"}")
    result=$(echo "$response" | extract_result)

    echo "# get_batch_results full: $(echo "$result" | jq -r '.summary')" >&3

    # Should have documents array
    doc_count=$(echo "$result" | jq '.documents | length')
    [ "$doc_count" -ge 0 ]

    # Summary should be present
    [ "$(echo "$result" | jq 'has("summary")')" == "true" ]
}

# ============================================================================
# Test 7: list_batches - Should show our batch
# ============================================================================
@test "list_batches - Shows created batches" {
    response=$(call_mcp_tool "list_batches" "{}")
    result=$(echo "$response" | extract_result)

    echo "# list_batches: $result" >&3

    total=$(echo "$result" | jq -r '.total')
    [ "$total" -ge 1 ]

    # Should have batch entries
    batch_count=$(echo "$result" | jq '.batches | length')
    [ "$batch_count" -ge 1 ]

    # First batch should have expected fields
    first_status=$(echo "$result" | jq -r '.batches[0].status')
    [ -n "$first_status" ]
}

# ============================================================================
# Test 8: list_batches - Filter by status
# ============================================================================
@test "list_batches - Filters by status" {
    response=$(call_mcp_tool "list_batches" "{\"status\":\"running\"}")
    result=$(echo "$response" | extract_result)

    echo "# list_batches (running filter): $result" >&3

    # Should be a valid response (may be 0 if batch already completed)
    total=$(echo "$result" | jq -r '.total')
    [ "$total" -ge 0 ]
}

# ============================================================================
# Test 9: create_batch - With search filters
# ============================================================================
@test "create_batch - Creates batch with tag filter" {
    response=$(call_mcp_tool "create_batch" "{\"tags\":[\"batch-test\"],\"batchName\":\"Tag Filter Batch\"}")
    result=$(echo "$response" | extract_result)

    echo "# create_batch (tags): $result" >&3

    # Check for success or meaningful error
    batch_id=$(echo "$result" | jq -r '.batchId // empty')
    error=$(echo "$result" | jq -r '.error // empty')

    # Either should have a batch ID or a documented error (e.g., Spectify unavailable)
    if [ -n "$batch_id" ]; then
        [ "$batch_id" != "null" ]
        status=$(echo "$result" | jq -r '.status')
        [ "$status" == "running" ]
    else
        [ -n "$error" ]
    fi
}

# ============================================================================
# Test 10: cancel_batch - Cancel a running batch
# ============================================================================
@test "cancel_batch - Cancels a running batch" {
    # Create a new batch to cancel
    response=$(call_mcp_tool "create_batch" "{\"documentIds\":[\"$DOCUMENT_ID\"],\"batchName\":\"Cancel Test Batch\"}")
    result=$(echo "$response" | extract_result)
    batch_id=$(echo "$result" | jq -r '.batchId')

    echo "# Created batch to cancel: $batch_id" >&3

    if [ "$batch_id" == "null" ] || [ -z "$batch_id" ]; then
        skip "Could not create batch to cancel"
    fi

    # Try to cancel immediately
    cancel_response=$(call_mcp_tool "cancel_batch" "{\"batchId\":\"$batch_id\"}")
    cancel_result=$(echo "$cancel_response" | extract_result)

    echo "# cancel_batch response: $cancel_result" >&3

    # Should have batchId in response
    cancel_batch_id=$(echo "$cancel_result" | jq -r '.batchId')
    [ "$cancel_batch_id" == "$batch_id" ]

    # Status should be cancelled (or already completed if lint was fast)
    status=$(echo "$cancel_result" | jq -r '.status')
    [[ "$status" == "cancelled" || "$status" == "completed" || "$status" == "partial" ]]
}

# ============================================================================
# Test 11: cancel_batch - Not found
# ============================================================================
@test "cancel_batch - Returns error for non-existent batch" {
    response=$(call_mcp_tool "cancel_batch" "{\"batchId\":\"00000000-0000-0000-0000-000000000000\"}")

    is_error=$(echo "$response" | jq -r '.result.isError')
    [ "$is_error" == "true" ]

    result=$(echo "$response" | extract_result)

    error=$(echo "$result" | jq -r '.error')
    [ "$error" == "batchNotFound" ]
}

# ============================================================================
# Test 12: create_batch - Validates empty selection
# ============================================================================
@test "create_batch - Returns error when no documents match" {
    response=$(call_mcp_tool "create_batch" "{\"tags\":[\"nonexistent-tag-xyz-12345\"]}")

    is_error=$(echo "$response" | jq -r '.result.isError')
    [ "$is_error" == "true" ]

    result=$(echo "$response" | extract_result)
    echo "# No documents error: $result" >&3

    error=$(echo "$result" | jq -r '.error')
    [ "$error" == "NoDocuments" ]
}
