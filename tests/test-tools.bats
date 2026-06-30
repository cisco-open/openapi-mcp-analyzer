#!/usr/bin/env bats

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# MCP Tools Test Suite
# Tests all 9 MCP tools independently with shared upload setup
#
# Install Bats: npm install -g bats
# Or: brew install bats-core (macOS)
# Or: sudo apt-get install bats (Ubuntu/Debian)
#
# Run all tests: bats tests/mcp-tools.bats
# Run specific test: bats tests/mcp-tools.bats --filter "get_document_info"
# TAP output: bats tests/mcp-tools.bats --tap
# JUnit output: bats tests/mcp-tools.bats --formatter junit

# Test configuration
UPLOAD_URL="${UPLOAD_URL:-http://localhost:3002}"
MCP_URL="${MCP_URL:-http://localhost:3001}"
EXAMPLE_FILE="examples/petstore.yaml"
DOCUMENT_ID_FILE="/tmp/mcp-test-document-id.txt"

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

# Setup: Run once before all tests (upload document)
setup_file() {
    echo "# Setting up test environment..." >&3
    
    # Check if servers are running
    if ! curl -s "$UPLOAD_URL/health" > /dev/null 2>&1; then
        echo "# ERROR: Upload server not running on $UPLOAD_URL" >&3
        echo "# Please start the server with: npm run dev" >&3
        exit 1
    fi
    
    if ! curl -s "$MCP_URL/health" > /dev/null 2>&1; then
        echo "# ERROR: MCP server not running on $MCP_URL" >&3
        echo "# Please start the server with: npm run dev" >&3
        exit 1
    fi
    
    # Upload example document (only once for all tests)
    echo "# Uploading test document..." >&3
    
    UPLOAD_RESPONSE=$(curl -s -X POST "$UPLOAD_URL/upload" \
        -H "Content-Type: application/x-yaml" \
        -H "X-Filename: petstore.yaml" \
        --data-binary "@$EXAMPLE_FILE")
    
    DOCUMENT_ID=$(echo "$UPLOAD_RESPONSE" | jq -r '.documentId')
    
    if [ "$DOCUMENT_ID" == "null" ] || [ -z "$DOCUMENT_ID" ]; then
        echo "# ERROR: Failed to upload document" >&3
        echo "# Response: $UPLOAD_RESPONSE" >&3
        exit 1
    fi
    
    # Save document ID for all tests
    echo "$DOCUMENT_ID" > "$DOCUMENT_ID_FILE"
    echo "# Document uploaded successfully: $DOCUMENT_ID" >&3
}

# Teardown: Run once after all tests
teardown_file() {
    echo "# Cleaning up test environment..." >&3
    
    # Optional: Delete test document
    if [ -f "$DOCUMENT_ID_FILE" ]; then
        DOCUMENT_ID=$(cat "$DOCUMENT_ID_FILE")
        curl -s -X DELETE "$UPLOAD_URL/documents/$DOCUMENT_ID" > /dev/null 2>&1 || true
        rm -f "$DOCUMENT_ID_FILE"
        echo "# Cleanup complete" >&3
    fi
}

# Setup: Run before each test
setup() {
    # Load document ID
    if [ ! -f "$DOCUMENT_ID_FILE" ]; then
        skip "Document ID file not found"
    fi
    DOCUMENT_ID=$(cat "$DOCUMENT_ID_FILE")
}

# ============================================================================
# Test 1: get_upload_instructions
# ============================================================================
@test "Tool 1: get_upload_instructions - Returns workflow instructions" {
    response=$(call_mcp_tool "get_upload_instructions" "{}")
    
    # Check response is valid JSON
    echo "$response" | jq empty
    
    # Extract text content
    content=$(echo "$response" | extract_result)
    
    # Verify content contains key information
    [[ "$content" == *"OpenAPI Analysis Workflow"* ]]
    [[ "$content" == *"Step 1"* ]]
    [[ "$content" == *"documentId"* ]]
    [[ "$content" == *"list_operations"* ]]
}

# ============================================================================
# Test 2: get_document_info
# ============================================================================
@test "Tool 2: get_document_info - Returns API title and version" {
    response=$(call_mcp_tool "get_document_info" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    # Extract and parse result
    result=$(echo "$response" | extract_result | jq .)
    
    # Verify document info
    title=$(echo "$result" | jq -r '.title')
    version=$(echo "$result" | jq -r '.version')
    openapi=$(echo "$result" | jq -r '.openApiVersion')
    
    [ "$title" = "Sample Pet Store API" ]
    [ "$version" = "1.0.0" ]
    [[ "$openapi" == 3.* ]]
}

# ============================================================================
# Test 3: list_operations
# ============================================================================
@test "Tool 3: list_operations - Lists all operations" {
    response=$(call_mcp_tool "list_operations" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    # Extract and parse result
    result=$(echo "$response" | extract_result | jq .)
    
    # Verify we got operations
    operation_count=$(echo "$result" | jq 'length')
    [ "$operation_count" -eq 4 ]
    
    # Verify first operation structure
    first_op=$(echo "$result" | jq '.[0]')
    path=$(echo "$first_op" | jq -r '.path')
    method=$(echo "$first_op" | jq -r '.method')
    
    [ "$path" = "/pets" ]
    [ "$method" = "GET" ]
}

# ============================================================================
# Test 4: list_operations with method filter
# ============================================================================
@test "Tool 3b: list_operations - Filters by GET method" {
    response=$(call_mcp_tool "list_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"method\":\"GET\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    operation_count=$(echo "$result" | jq 'length')
    
    # Should only return GET operations
    [ "$operation_count" -eq 2 ]
    
    # Verify all are GET
    methods=$(echo "$result" | jq -r '.[].method' | sort -u)
    [ "$methods" = "GET" ]
}

# ============================================================================
# Test 5: search_operations
# ============================================================================
@test "Tool 4: search_operations - Finds operations by query" {
    response=$(call_mcp_tool "search_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"query\":\"pet\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    operation_count=$(echo "$result" | jq 'length')
    
    # Should find operations with "pet" in path or summary
    [ "$operation_count" -ge 1 ]
    
    # Verify results contain "pet"
    first_result=$(echo "$result" | jq -r '.[0] | .path + " " + .summary' | tr '[:upper:]' '[:lower:]')
    [[ "$first_result" == *"pet"* ]]
}

# ============================================================================
# Test 6: extract_operations (default pagination)
# ============================================================================
@test "Tool 5: extract_operations - Extracts with default pagination" {
    response=$(call_mcp_tool "extract_operations" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Verify pagination info
    total_operations=$(echo "$result" | jq -r '.total_operations')
    page=$(echo "$result" | jq -r '.page')
    page_size=$(echo "$result" | jq -r '.page_size')
    
    [ "$total_operations" -eq 4 ]
    [ "$page" -eq 1 ]
    [ "$page_size" -eq 50 ]
    
    # Verify operation details
    first_op=$(echo "$result" | jq '.operations[0]')
    has_request_body=$(echo "$first_op" | jq -r '.has_request_body')
    [ "$has_request_body" = "false" ]
}

# ============================================================================
# Test 7: extract_operations with pagination
# ============================================================================
@test "Tool 5b: extract_operations - Paginates with page_size=2" {
    # Page 1
    response=$(call_mcp_tool "extract_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"page\":1,\"page_size\":2}")
    result=$(echo "$response" | extract_result | jq .)
    
    total_pages=$(echo "$result" | jq -r '.total_pages')
    has_next_page=$(echo "$result" | jq -r '.has_next_page')
    operations_count=$(echo "$result" | jq '.operations | length')
    
    [ "$total_pages" -eq 2 ]
    [ "$has_next_page" = "true" ]
    [ "$operations_count" -eq 2 ]
    
    # Page 2
    response2=$(call_mcp_tool "extract_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"page\":2,\"page_size\":2}")
    result2=$(echo "$response2" | extract_result | jq .)
    
    has_previous_page=$(echo "$result2" | jq -r '.has_previous_page')
    has_next_page2=$(echo "$result2" | jq -r '.has_next_page')
    
    [ "$has_previous_page" = "true" ]
    [ "$has_next_page2" = "false" ]
}

# ============================================================================
# Test 8: extract_operations with filters
# ============================================================================
@test "Tool 5c: extract_operations - Filters by deprecated=true" {
    response=$(call_mcp_tool "extract_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"deprecated\":true}")
    
    result=$(echo "$response" | extract_result | jq .)
    total_operations=$(echo "$result" | jq -r '.total_operations')
    
    # Pet store has 1 deprecated operation (DELETE /pets/{petId})
    [ "$total_operations" -eq 1 ]
    
    # Verify it's the DELETE operation
    method=$(echo "$result" | jq -r '.operations[0].method')
    deprecated=$(echo "$result" | jq -r '.operations[0].deprecated')
    
    [ "$method" = "DELETE" ]
    [ "$deprecated" = "true" ]
}

# ============================================================================
# Test 9: get_security_schemes
# ============================================================================
@test "Tool 6: get_security_schemes - Returns security definitions" {
    response=$(call_mcp_tool "get_security_schemes" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Pet store has 2 security schemes (apiKey and oauth2)
    scheme_count=$(echo "$result" | jq 'length')
    [ "$scheme_count" -eq 2 ]
    
    # Verify apiKey exists (check array for object with name="apiKey")
    has_apikey=$(echo "$result" | jq '[.[] | select(.name == "apiKey")] | length > 0')
    [ "$has_apikey" = "true" ]
    
    # Verify oauth2 exists (check array for object with name="oauth2")
    has_oauth2=$(echo "$result" | jq '[.[] | select(.name == "oauth2")] | length > 0')
    [ "$has_oauth2" = "true" ]
}

# ============================================================================
# Test 10: get_schemas
# ============================================================================
@test "Tool 7: get_schemas - Returns data models" {
    response=$(call_mcp_tool "get_schemas" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Pet store has schemas (Pet, PetList)
    schema_count=$(echo "$result" | jq 'length')
    [ "$schema_count" -ge 2 ]
    
    # Verify Pet schema exists (check array for object with name="Pet")
    has_pet=$(echo "$result" | jq '[.[] | select(.name == "Pet")] | length > 0')
    [ "$has_pet" = "true" ]
    
    # Verify Pet schema has properties
    pet_properties=$(echo "$result" | jq '.[] | select(.name == "Pet") | .properties')
    [ "$pet_properties" -ge 3 ]
}

# ============================================================================
# Test 11: validate_structure
# ============================================================================
@test "Tool 8: validate_structure - Validates OpenAPI document" {
    response=$(call_mcp_tool "validate_structure" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Verify validation passed
    valid=$(echo "$result" | jq -r '.valid')
    [ "$valid" = "true" ]
    
    # Check for errors array
    errors=$(echo "$result" | jq '.errors')
    [ "$errors" != "null" ]
}

# ============================================================================
# Test 12: get_statistics
# ============================================================================
@test "Tool 9: get_statistics - Returns API statistics" {
    response=$(call_mcp_tool "get_statistics" "{\"documentId\":\"$DOCUMENT_ID\"}")
    
    result=$(echo "$response" | extract_result | jq .)
    
    # Verify statistics
    total_operations=$(echo "$result" | jq -r '.totalOperations')
    total_schemas=$(echo "$result" | jq -r '.totalSchemas')
    deprecated_operations=$(echo "$result" | jq -r '.deprecatedOperations')
    
    [ "$total_operations" -eq 4 ]
    [ "$total_schemas" -eq 2 ]
    [ "$deprecated_operations" -eq 1 ]
    
    # Verify operations by method
    get_count=$(echo "$result" | jq -r '.operationsByMethod.GET')
    post_count=$(echo "$result" | jq -r '.operationsByMethod.POST')
    delete_count=$(echo "$result" | jq -r '.operationsByMethod.DELETE')
    
    [ "$get_count" -eq 2 ]
    [ "$post_count" -eq 1 ]
    [ "$delete_count" -eq 1 ]
}

# ============================================================================
# Test 13: Error handling - Invalid document ID
# ============================================================================
@test "Error Handling: Invalid document ID returns error" {
    response=$(call_mcp_tool "get_document_info" "{\"documentId\":\"invalid-id-12345\"}")
    
    result=$(echo "$response" | extract_result)
    
    # Should return error message
    [[ "$result" == *"Error"* ]]
    [[ "$result" == *"not found"* ]]
}

# ============================================================================
# Test 14: Error handling - Invalid page number
# ============================================================================
@test "Error Handling: extract_operations with invalid page returns error" {
    response=$(call_mcp_tool "extract_operations" "{\"documentId\":\"$DOCUMENT_ID\",\"page\":999}")
    
    result=$(echo "$response" | extract_result)
    
    # Should return error about invalid page
    [[ "$result" == *"Error"* ]]
    [[ "$result" == *"page"* ]]
}
