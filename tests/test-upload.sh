#!/bin/bash

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# Quick Test Script
# Tests the upload and HTTP API endpoints

set -e

UPLOAD_URL="${UPLOAD_URL:-http://localhost:3002}"
EXAMPLE_FILE="examples/petstore.yaml"

echo "🧪 Testing OpenAPI Analysis MCP Server"
echo "========================================"
echo ""

# Check if server is running
echo "1. Checking server health..."
HEALTH=$(curl -s "$UPLOAD_URL/health")
echo "   ✅ Server is up: $HEALTH"
echo ""

# Upload example file
echo "2. Uploading example OpenAPI file..."
if [ ! -f "$EXAMPLE_FILE" ]; then
    echo "   ❌ Example file not found: $EXAMPLE_FILE"
    exit 1
fi

UPLOAD_RESPONSE=$(curl -s -X POST "$UPLOAD_URL/upload" \
  -H "Content-Type: application/x-yaml" \
  -H "X-Filename: petstore.yaml" \
  --data-binary "@$EXAMPLE_FILE")

echo "   Response: $UPLOAD_RESPONSE"

DOCUMENT_ID=$(echo "$UPLOAD_RESPONSE" | jq -r '.documentId')

if [ "$DOCUMENT_ID" == "null" ] || [ -z "$DOCUMENT_ID" ]; then
    echo "   ❌ Upload failed"
    exit 1
fi

echo "   ✅ Upload successful! Document ID: $DOCUMENT_ID"
echo ""

# Get document info
echo "3. Getting document info..."
DOC_INFO=$(curl -s "$UPLOAD_URL/documents/$DOCUMENT_ID")
echo "   $(echo "$DOC_INFO" | jq -r '.info.title') v$(echo "$DOC_INFO" | jq -r '.info.version')"
echo "   OpenAPI: $(echo "$DOC_INFO" | jq -r '.openapi')"
echo ""

# List all documents
echo "4. Listing all documents..."
DOCS=$(curl -s "$UPLOAD_URL/documents")
COUNT=$(echo "$DOCS" | jq -r '.documents | length')
echo "   Total documents: $COUNT"
echo ""

echo "✅ HTTP Upload API tests passed!"
echo ""
echo "Document ID: $DOCUMENT_ID"
echo ""
echo "💡 For comprehensive testing of all MCP tools, run:"
echo "   npm test"
echo ""
echo "This quick test only validates the HTTP upload API."
echo "The Bats test suite (npm test) covers all 9 MCP tools with 14 test cases."
