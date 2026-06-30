#!/usr/bin/env bats

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# Integration tests for oasdiff document comparison tools
# Tests compare_documents and detect_breaking_changes MCP tools
#
# Prerequisites:
#   - MCP server running (port 3001)
#   - Upload server running (port 3002)
#   - oasdiff installed (https://www.oasdiff.com/)
#
# Run: bats tests/test-oasdiff-integration.bats
# Filter: bats tests/test-oasdiff-integration.bats --filter "compare_documents"

# Test configuration
MCP_URL="${MCP_URL:-http://localhost:3001}"
UPLOAD_URL="${UPLOAD_URL:-http://localhost:3002}"

# File paths for test fixtures
PETSTORE_V1="examples/petstore.yaml"
PETSTORE_V2="examples/petstore-v2.yaml"

# Persistent document IDs for test session
BASE_DOC_ID_FILE="/tmp/oasdiff-test-base-doc-id.txt"
REV_DOC_ID_FILE="/tmp/oasdiff-test-rev-doc-id.txt"

# ============================================
# Helper Functions
# ============================================

# Call an MCP tool and return the raw response
call_mcp_tool() {
  local tool_name="$1"
  local args="$2"

  curl -s -X POST "${MCP_URL}/mcp" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"${tool_name}\",\"arguments\":${args}}}"
}

# Extract the text content from an MCP response
extract_text() {
  jq -r '.result.content[0].text'
}

# Upload a document and return its ID
upload_document() {
  local file="$1"
  local filename="$2"
  local tags="$3"

  curl -s -X POST "${UPLOAD_URL}/upload" \
    -H "Content-Type: application/x-yaml" \
    -H "X-Filename: ${filename}" \
    -H "X-API-Name: oasdiff-test-${filename}" \
    -H "X-Tags: test,oasdiff-test,${tags}" \
    --data-binary "@${file}" \
    | jq -r '.documentId'
}

# ============================================
# Setup / Teardown
# ============================================

setup_file() {
  echo "# Setting up oasdiff test environment..." >&3

  # Check MCP server
  if ! curl -s "${MCP_URL}/health" > /dev/null 2>&1; then
    echo "# ERROR: MCP server not running on ${MCP_URL}" >&3
    echo "# Start with: npm start" >&3
    exit 1
  fi

  # Check upload server
  if ! curl -s "${UPLOAD_URL}/health" > /dev/null 2>&1; then
    echo "# ERROR: Upload server not running on ${UPLOAD_URL}" >&3
    exit 1
  fi

  # Check oasdiff availability via health endpoint
  local health=$(curl -s "${MCP_URL}/health")
  local oasdiff_status=$(echo "$health" | jq -r '.integrations.oasdiff.status // "missing"')
  if [ "$oasdiff_status" != "available" ]; then
    echo "# ERROR: oasdiff not available (status: ${oasdiff_status})" >&3
    echo "# Install: brew install oasdiff" >&3
    exit 1
  fi
  echo "# oasdiff status: ${oasdiff_status}" >&3

  # Upload base document (petstore v1)
  if [ -f "$BASE_DOC_ID_FILE" ]; then
    BASE_DOC_ID=$(cat "$BASE_DOC_ID_FILE")
    # Verify it still exists
    local exists=$(curl -s "${UPLOAD_URL}/documents/${BASE_DOC_ID}" | jq -r '.id // empty')
    if [ -z "$exists" ]; then
      BASE_DOC_ID=""
    fi
  fi

  if [ -z "$BASE_DOC_ID" ]; then
    echo "# Uploading base document (petstore v1)..." >&3
    BASE_DOC_ID=$(upload_document "$PETSTORE_V1" "petstore-v1.yaml" "v1,base")
    echo "$BASE_DOC_ID" > "$BASE_DOC_ID_FILE"
  fi
  echo "# Base document ID: ${BASE_DOC_ID}" >&3

  # Upload revision document (petstore v2)
  if [ -f "$REV_DOC_ID_FILE" ]; then
    REV_DOC_ID=$(cat "$REV_DOC_ID_FILE")
    local exists=$(curl -s "${UPLOAD_URL}/documents/${REV_DOC_ID}" | jq -r '.id // empty')
    if [ -z "$exists" ]; then
      REV_DOC_ID=""
    fi
  fi

  if [ -z "$REV_DOC_ID" ]; then
    echo "# Uploading revision document (petstore v2)..." >&3
    REV_DOC_ID=$(upload_document "$PETSTORE_V2" "petstore-v2.yaml" "v2,revision")
    echo "$REV_DOC_ID" > "$REV_DOC_ID_FILE"
  fi
  echo "# Revision document ID: ${REV_DOC_ID}" >&3

  # Export for use in tests
  export BASE_DOC_ID
  export REV_DOC_ID
}

setup() {
  # Read document IDs from files (bats runs each test in a separate process)
  BASE_DOC_ID=$(cat "$BASE_DOC_ID_FILE" 2>/dev/null)
  REV_DOC_ID=$(cat "$REV_DOC_ID_FILE" 2>/dev/null)
}

# ==============================================================================
# Test 1: Health Check — oasdiff shows in health endpoint
# ==============================================================================

@test "oasdiff integration shows as available in health check" {
  local health=$(curl -s "${MCP_URL}/health")

  # Check oasdiff is in integrations
  local status=$(echo "$health" | jq -r '.integrations.oasdiff.status')
  [ "$status" = "available" ]

  # Check version is present
  local version=$(echo "$health" | jq -r '.integrations.oasdiff.version')
  [ "$version" != "null" ]
  [ -n "$version" ]

  # Check tools are listed
  local tool_count=$(echo "$health" | jq '.integrations.oasdiff.tools | length')
  [ "$tool_count" -eq 2 ]

  # Check tool names
  local tools=$(echo "$health" | jq -r '.integrations.oasdiff.tools[]')
  echo "$tools" | grep -q "compare_documents"
  echo "$tools" | grep -q "detect_breaking_changes"
}

@test "oasdiff tools appear in health endpoint tool list" {
  local health=$(curl -s "${MCP_URL}/health")

  local tool_list=$(echo "$health" | jq -r '.capabilities.toolList[]')
  echo "$tool_list" | grep -q "compare_documents"
  echo "$tool_list" | grep -q "detect_breaking_changes"

  # Check tool breakdown includes oasdiff count
  local oasdiff_count=$(echo "$health" | jq '.capabilities.toolBreakdown.oasdiff')
  [ "$oasdiff_count" -eq 2 ]
}

# ==============================================================================
# Test 2: compare_documents — Markdown format (default)
# ==============================================================================

@test "compare_documents returns markdown changelog between two documents" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\"}")

  # Should not be an error
  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  # Extract text content
  local text=$(echo "$response" | extract_text)

  # Should contain markdown changelog header
  echo "$text" | grep -qi "changelog"

  # Should mention version change
  echo "$text" | grep -q "1.0.0"
  echo "$text" | grep -q "2.0.0"

  # Should mention specific paths
  echo "$text" | grep -q "/pets"
}

# ==============================================================================
# Test 3: compare_documents — JSON format
# ==============================================================================

@test "compare_documents returns JSON changelog when format=json" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\",\"format\":\"json\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)

  # Should be valid JSON
  echo "$text" | jq empty
}

# ==============================================================================
# Test 4: compare_documents — Text format
# ==============================================================================

@test "compare_documents returns text changelog when format=text" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\",\"format\":\"text\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)

  # Should contain change entries (text format uses plain text)
  [ -n "$text" ]
}

# ==============================================================================
# Test 5: compare_documents — Same document (no changes)
# ==============================================================================

@test "compare_documents returns no changes when comparing same document" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${BASE_DOC_ID}\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)

  # Should indicate no changes
  echo "$text" | grep -qi "no changes"
}

# ==============================================================================
# Test 6: compare_documents — Invalid document ID
# ==============================================================================

@test "compare_documents returns error for invalid base document ID" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"00000000-0000-0000-0000-000000000000\",\"revisionDocumentId\":\"${REV_DOC_ID}\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "true" ]

  local text=$(echo "$response" | extract_text)
  echo "$text" | grep -qi "not found"
}

@test "compare_documents returns error for invalid revision document ID" {
  local response=$(call_mcp_tool "compare_documents" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"00000000-0000-0000-0000-000000000000\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "true" ]

  local text=$(echo "$response" | extract_text)
  echo "$text" | grep -qi "not found"
}

# ==============================================================================
# Test 7: detect_breaking_changes — JSON format (default)
# ==============================================================================

@test "detect_breaking_changes detects breaking changes in JSON format" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)

  # Should be valid JSON
  echo "$text" | jq empty

  # Should indicate breaking changes found
  local has_breaking=$(echo "$text" | jq -r '.breakingChanges')
  [ "$has_breaking" = "true" ]

  # Should have changes array
  local change_count=$(echo "$text" | jq '.changes | length')
  [ "$change_count" -gt 0 ]
}

# ==============================================================================
# Test 8: detect_breaking_changes — Markdown format
# ==============================================================================

@test "detect_breaking_changes returns markdown when format=markdown" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\",\"format\":\"markdown\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)
  [ -n "$text" ]
}

# ==============================================================================
# Test 9: detect_breaking_changes — No breaking changes (same document)
# ==============================================================================

@test "detect_breaking_changes returns no breaking changes for same document" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${BASE_DOC_ID}\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)

  # Should be valid JSON
  echo "$text" | jq empty

  # Should indicate no breaking changes
  local has_breaking=$(echo "$text" | jq -r '.breakingChanges')
  [ "$has_breaking" = "false" ]
}

# ==============================================================================
# Test 10: detect_breaking_changes — failOn option
# ==============================================================================

@test "detect_breaking_changes with failOn=WARN includes warnings" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\",\"failOn\":\"WARN\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "false" ]

  local text=$(echo "$response" | extract_text)
  echo "$text" | jq empty

  # Should still detect breaking changes (warnings included)
  local has_breaking=$(echo "$text" | jq -r '.breakingChanges')
  [ "$has_breaking" = "true" ]
}

# ==============================================================================
# Test 11: detect_breaking_changes — Invalid document ID
# ==============================================================================

@test "detect_breaking_changes returns error for invalid document ID" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"00000000-0000-0000-0000-000000000000\",\"revisionDocumentId\":\"${REV_DOC_ID}\"}")

  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  [ "$is_error" = "true" ]

  local text=$(echo "$response" | extract_text)
  echo "$text" | grep -qi "not found"
}

# ==============================================================================
# Test 12: Breaking change details — Verify specific checks
# ==============================================================================

@test "detect_breaking_changes identifies specific breaking change types" {
  local response=$(call_mcp_tool "detect_breaking_changes" \
    "{\"baseDocumentId\":\"${BASE_DOC_ID}\",\"revisionDocumentId\":\"${REV_DOC_ID}\"}")

  local text=$(echo "$response" | extract_text)

  # Should find new required parameter (sortBy on GET /pets)
  echo "$text" | jq -r '.changes[].id' | grep -q "new-required-request-parameter"

  # Should find response type change
  echo "$text" | jq -r '.changes[].id' | grep -q "response-body-type-changed\|response-property-type-changed"
}
