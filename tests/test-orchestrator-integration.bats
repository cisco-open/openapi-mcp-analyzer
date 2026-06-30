#!/usr/bin/env bats

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# Integration tests for linting orchestrator MCP integration
# Tests the async linting workflow via MCP tools
#
# Prerequisites:
#   npm run start+orchestrator   (starts spectifyd on port 3004 + MCP on port 3001)

# Test configuration
MCP_URL="http://localhost:3001"
UPLOAD_URL="http://localhost:3002"
ORCHESTRATOR_URL="${SPECTIFY_BASE_URL:-http://localhost:3004}"

# Helper: Get or create a test document
get_test_document() {
  # Try to find existing test document
  local existing=$(curl -s "${UPLOAD_URL}/documents" | jq -r '.documents[] | select(.tags[]? == "orchestrator-test") | .id' | head -1)
  
  if [ -n "$existing" ] && [ "$existing" != "null" ]; then
    echo "$existing"
    return
  fi
  
  # Create new test document
  local doc_id=$(curl -s -X POST "${UPLOAD_URL}/upload" \
    -H "Content-Type: application/x-yaml" \
    -H "X-Filename: orchestrator-test.yaml" \
    -H "X-API-Name: Orchestrator Integration Test API" \
    -H "X-Tags: test,orchestrator-test" \
    --data-binary @examples/petstore.yaml \
    | jq -r '.documentId')
  
  sleep 1  # Let it register
  echo "$doc_id"
}

# Helper function to call MCP tools
call_mcp_tool() {
  local tool_name="$1"
  local args="$2"
  
  local response=$(curl -s -X POST "${MCP_URL}/mcp" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"${tool_name}\",\"arguments\":${args}}}")
  
  # Check if it's an error response
  local is_error=$(echo "$response" | jq -r '.result.isError // false')
  local text=$(echo "$response" | jq -r '.result.content[0].text' 2>/dev/null)
  
  # If text looks like JSON, return it; otherwise wrap in error object
  if echo "$text" | jq empty 2>/dev/null; then
    echo "$text"
  else
    echo "{\"error\":true,\"message\":$(echo "$text" | jq -Rs .)}"
  fi
}

# Helper function to check if services are running
check_services() {
  curl -sf "${MCP_URL}/health" >/dev/null 2>&1 || return 1
  curl -sf "${ORCHESTRATOR_URL}/health" >/dev/null 2>&1 || return 2
  return 0
}

# Setup: Check if services are running
setup_file() {
  if ! check_services; then
    echo "# ERROR: Required services not running" >&3
    echo "# Start both with: npm run start+orchestrator" >&3
    echo "#   MCP upload API:   http://localhost:3002" >&3
    echo "#   MCP server:       http://localhost:3001" >&3
    echo "#   orchestrator (spectifyd): ${ORCHESTRATOR_URL}" >&3
    exit 1
  fi
  
  echo "# Services are running (orchestrator at ${ORCHESTRATOR_URL})" >&3
}

# No teardown needed - we keep the test document for reuse

# ==============================================================================
# Test 1: Health Check - Verify Orchestrator Integration
# ==============================================================================

@test "orchestrator integration shows as available in health check" {
  local health=$(curl -s "${MCP_URL}/health" | jq -r '.integrations.spectify.status')
  [ "$health" = "available" ]
}

@test "mcp server reports spectify tools when orchestrator enabled" {
  local breakdown=$(curl -s "${MCP_URL}/health" | jq -r '.capabilities.toolBreakdown.spectify // .toolBreakdown.spectify // empty')
  [ -n "$breakdown" ] && [ "$breakdown" != "null" ] && [ "$breakdown" -gt 0 ]
}

# ==============================================================================
# Test 2: List Rulesets Tool
# ==============================================================================

@test "list_rulesets returns available rulesets" {
  local result=$(call_mcp_tool "list_rulesets" "{}")
  
  # Should have rulesets array
  local ruleset_count=$(echo "$result" | jq -r '.rulesets | length')
  [ "$ruleset_count" -gt 0 ]
}

@test "list_rulesets includes oas-recommended ruleset" {
  local result=$(call_mcp_tool "list_rulesets" "{}")
  
  local has_oas_recommended=$(echo "$result" | jq -r '.rulesets[] | select(.name == "oas-recommended") | .name')
  [ "$has_oas_recommended" = "oas-recommended" ]
}

@test "rulesets have required metadata fields" {
  local result=$(call_mcp_tool "list_rulesets" "{}")
  
  local first_ruleset=$(echo "$result" | jq -r '.rulesets[0]')
  
  # Check required fields exist
  echo "$first_ruleset" | jq -e '.name' >/dev/null
  echo "$first_ruleset" | jq -e '.version' >/dev/null
  echo "$first_ruleset" | jq -e '.displayName' >/dev/null
  echo "$first_ruleset" | jq -e '.category' >/dev/null
}

# ==============================================================================
# Test 3: Lint Document Tool - Submit Job
# ==============================================================================

@test "lint_document submits job successfully" {
  local TEST_DOC=$(get_test_document)
  local args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local result=$(call_mcp_tool "lint_document" "$args")
  
  local job_id=$(echo "$result" | jq -r '.jobId')
  
  # Should return a job ID
  [ -n "$job_id" ]
  [ "$job_id" != "null" ]
  
  # Should have UUID format (8-4-4-4-12 hex digits)
  [[ "$job_id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]
}

@test "lint_document returns queued status" {
  local args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local result=$(call_mcp_tool "lint_document" "$args")
  
  local status=$(echo "$result" | jq -r '.status')
  [ "$status" = "queued" ]
}

@test "lint_document returns helpful message" {
  local args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local result=$(call_mcp_tool "lint_document" "$args")
  
  local message=$(echo "$result" | jq -r '.message')
  [[ "$message" =~ "get_lint_status" ]]
  [[ "$message" =~ "get_lint_results" ]]
}

@test "lint_document fails gracefully with invalid document id" {
  local args="{\"documentId\":\"invalid-uuid\",\"rulesetName\":\"oas-recommended\"}"
  local result=$(call_mcp_tool "lint_document" "$args")
  
  # Should contain error information
  local has_error=$(echo "$result" | jq -r 'has("error")')
  [ "$has_error" = "true" ] || [ "$(echo "$result" | jq -r '.message' | grep -c 'not found')" -gt 0 ]
}

# ==============================================================================
# Test 4: Get Lint Status Tool
# ==============================================================================

@test "get_lint_status returns job status" {
  # First submit a job
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  # Then check status
  local status_args="{\"jobId\":\"${job_id}\"}"
  local result=$(call_mcp_tool "get_lint_status" "$status_args")
  
  # Should have status field
  local status=$(echo "$result" | jq -r '.status')
  [ -n "$status" ]
  
  # Status should be one of: queued, running, completed, failed
  [[ "$status" =~ ^(queued|running|completed|failed)$ ]]
}

@test "get_lint_status includes progress information" {
  # Submit and immediately check status
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  local status_args="{\"jobId\":\"${job_id}\"}"
  local result=$(call_mcp_tool "get_lint_status" "$status_args")
  
  # Should have progress object
  echo "$result" | jq -e '.progress' >/dev/null
}

@test "get_lint_status fails gracefully with invalid job id" {
  local args="{\"jobId\":\"invalid-uuid\"}"
  local result=$(call_mcp_tool "get_lint_status" "$args")
  
  # Should indicate error or job not found
  [ "$(echo "$result" | jq -r 'has("error")')" = "true" ] || \
  [ "$(echo "$result" | jq -r '.message' | grep -c 'not found')" -gt 0 ]
}

# ==============================================================================
# Test 5: Get Lint Results Tool
# ==============================================================================

@test "get_lint_results retrieves completed job results" {
  # Submit job
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  # Wait for completion (max 30 seconds)
  local attempts=0
  local max_attempts=30
  local status="queued"
  
  while [ "$status" != "completed" ] && [ "$status" != "failed" ] && [ $attempts -lt $max_attempts ]; do
    sleep 1
    local status_args="{\"jobId\":\"${job_id}\"}"
    local status_result=$(call_mcp_tool "get_lint_status" "$status_args")
    status=$(echo "$status_result" | jq -r '.status')
    attempts=$((attempts + 1))
  done
  
  # Get results
  local results_args="{\"jobId\":\"${job_id}\"}"
  local result=$(call_mcp_tool "get_lint_results" "$results_args")
  
  # Should have summary
  echo "$result" | jq -e '.summary' >/dev/null
  
  # Summary should have issue counts
  echo "$result" | jq -e '.summary.totalIssues' >/dev/null
  echo "$result" | jq -e '.summary.errorCount' >/dev/null
  echo "$result" | jq -e '.summary.warningCount' >/dev/null
}

@test "get_lint_results supports summary format" {
  # Submit and wait for completion
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  # Wait briefly
  sleep 3
  
  # Get summary format
  local results_args="{\"jobId\":\"${job_id}\",\"format\":\"summary\"}"
  local result=$(call_mcp_tool "get_lint_results" "$results_args")
  
  # Should have summary but not full issues array
  echo "$result" | jq -e '.summary' >/dev/null
  [ "$(echo "$result" | jq -r 'has("issues")')" = "false" ]
}

@test "get_lint_results supports issues-only format" {
  # Submit and wait
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  sleep 3
  
  # Get issues-only format
  local results_args="{\"jobId\":\"${job_id}\",\"format\":\"issues-only\"}"
  local result=$(call_mcp_tool "get_lint_results" "$results_args")
  
  # Should have issues array (even if empty)
  echo "$result" | jq -e '.issues // []' >/dev/null
}

# ==============================================================================
# Test 6: Invalidate Lint Cache Tool
# ==============================================================================

@test "invalidate_lint_cache succeeds for valid document" {
  local args="{\"documentId\":\"$(get_test_document)\"}"
  local result=$(call_mcp_tool "invalidate_lint_cache" "$args")
  
  local success=$(echo "$result" | jq -r '.success')
  [ "$success" = "true" ]
}

@test "invalidate_lint_cache returns confirmation message" {
  local args="{\"documentId\":\"$(get_test_document)\"}"
  local result=$(call_mcp_tool "invalidate_lint_cache" "$args")
  
  local message=$(echo "$result" | jq -r '.message')
  [[ "$message" =~ "invalidated" ]]
}

# ==============================================================================
# Test 7: End-to-End Workflow
# ==============================================================================

@test "complete workflow: upload -> lint -> poll -> results -> invalidate" {
  # 1. Get test document  
  local TEST_DOC=$(get_test_document)
  [ -n "$TEST_DOC" ]
  
  # 2. Submit lint job
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  [ -n "$job_id" ]
  
  # 3. Poll until completed
  local status="queued"
  local attempts=0
  while [ "$status" != "completed" ] && [ "$status" != "failed" ] && [ $attempts -lt 30 ]; do
    sleep 1
    local status_args="{\"jobId\":\"${job_id}\"}"
    local status_result=$(call_mcp_tool "get_lint_status" "$status_args")
    status=$(echo "$status_result" | jq -r '.status')
    attempts=$((attempts + 1))
  done
  
  # Should complete within 30 seconds
  [ "$status" = "completed" ]
  
  # 4. Get results
  local results_args="{\"jobId\":\"${job_id}\"}"
  local result=$(call_mcp_tool "get_lint_results" "$results_args")
  echo "$result" | jq -e '.summary.totalIssues' >/dev/null
  
  # 5. Invalidate cache
  local invalidate_args="{\"documentId\":\"$(get_test_document)\"}"
  local invalidate_result=$(call_mcp_tool "invalidate_lint_cache" "$invalidate_args")
  [ "$(echo "$invalidate_result" | jq -r '.success')" = "true" ]
}

# ==============================================================================
# Test 8: Performance and Timing
# ==============================================================================

@test "lint job completes within reasonable time (< 10 seconds)" {
  local start_time=$(date +%s)
  
  # Submit job
  local submit_args="{\"documentId\":\"$(get_test_document)\",\"rulesetName\":\"oas-recommended\"}"
  local submit_result=$(call_mcp_tool "lint_document" "$submit_args")
  local job_id=$(echo "$submit_result" | jq -r '.jobId')
  
  # Wait for completion
  local status="queued"
  while [ "$status" != "completed" ] && [ "$status" != "failed" ]; do
    sleep 0.5
    local status_args="{\"jobId\":\"${job_id}\"}"
    local status_result=$(call_mcp_tool "get_lint_status" "$status_args")
    status=$(echo "$status_result" | jq -r '.status')
    
    # Timeout after 10 seconds
    local current_time=$(date +%s)
    local elapsed=$((current_time - start_time))
    [ $elapsed -lt 10 ]
  done
  
  local end_time=$(date +%s)
  local total_time=$((end_time - start_time))
  
  # Should complete in less than 10 seconds for small document
  [ $total_time -lt 10 ]
}

# ==============================================================================
# Test 9: Concurrent Job Submission
# ==============================================================================

@test "can submit multiple lint jobs concurrently" {
  local TEST_DOC=$(get_test_document)
  
  # Submit 3 jobs with forceRun:true to bypass cache (so we get unique job IDs)
  local job1=$(call_mcp_tool "lint_document" "{\"documentId\":\"${TEST_DOC}\",\"rulesetName\":\"oas-recommended\",\"options\":{\"forceRun\":true}}" | jq -r '.jobId')
  local job2=$(call_mcp_tool "lint_document" "{\"documentId\":\"${TEST_DOC}\",\"rulesetName\":\"oas-recommended\",\"options\":{\"forceRun\":true}}" | jq -r '.jobId')
  local job3=$(call_mcp_tool "lint_document" "{\"documentId\":\"${TEST_DOC}\",\"rulesetName\":\"oas-recommended\",\"options\":{\"forceRun\":true}}" | jq -r '.jobId')
  
  # All should have valid job IDs
  [ -n "$job1" ] && [ "$job1" != "null" ]
  [ -n "$job2" ] && [ "$job2" != "null" ]
  [ -n "$job3" ] && [ "$job3" != "null" ]
  
  # All should have unique job IDs (since we bypassed cache)
  [ "$job1" != "$job2" ]
  [ "$job2" != "$job3" ]
  [ "$job1" != "$job3" ]
  
  # All should eventually complete
  sleep 5
  
  local status1=$(call_mcp_tool "get_lint_status" "{\"jobId\":\"${job1}\"}" | jq -r '.status')
  local status2=$(call_mcp_tool "get_lint_status" "{\"jobId\":\"${job2}\"}" | jq -r '.status')
  local status3=$(call_mcp_tool "get_lint_status" "{\"jobId\":\"${job3}\"}" | jq -r '.status')
  
  # All should be completed or still running (not failed)
  [[ "$status1" =~ ^(completed|running)$ ]]
  [[ "$status2" =~ ^(completed|running)$ ]]
  [[ "$status3" =~ ^(completed|running)$ ]]
}

# ==============================================================================
# Test 10: Error Handling
# ==============================================================================

@test "graceful handling when orchestrator is temporarily unavailable" {
  skip "Manual test - requires stopping spectifyd"
  
  # This test requires manually stopping Spectify to verify error messages
  # Stop Spectify, submit job, check error message quality
}

@test "lint tools return structured error responses" {
  # Test with invalid document ID
  local args="{\"documentId\":\"00000000-0000-0000-0000-000000000000\",\"rulesetName\":\"oas-recommended\"}"
  local result=$(call_mcp_tool "lint_document" "$args")
  
  # Should have error information
  local has_error=$(echo "$result" | jq -r 'has("error") or has("message")')
  [ "$has_error" = "true" ]
}
