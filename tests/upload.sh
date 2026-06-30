#!/bin/bash

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# OpenAPI Upload Helper Script
# Usage: ./upload.sh <file-path>

if [ -z "$1" ]; then
    echo "Usage: $0 <openapi-file>"
    echo "Example: $0 ./my-api.yaml"
    exit 1
fi

FILE_PATH="$1"
UPLOAD_URL="${UPLOAD_URL:-http://localhost:3002/upload}"

if [ ! -f "$FILE_PATH" ]; then
    echo "Error: File not found: $FILE_PATH"
    exit 1
fi

# Detect content type
if [[ "$FILE_PATH" == *.json ]]; then
    CONTENT_TYPE="application/json"
elif [[ "$FILE_PATH" == *.yaml ]] || [[ "$FILE_PATH" == *.yml ]]; then
    CONTENT_TYPE="application/x-yaml"
else
    echo "Warning: Unknown file extension, trying to detect format..."
    CONTENT_TYPE="text/plain"
fi

FILENAME=$(basename "$FILE_PATH")

echo "Uploading $FILE_PATH to $UPLOAD_URL..."
echo "Content-Type: $CONTENT_TYPE"
echo ""

RESPONSE=$(curl -s -X POST "$UPLOAD_URL" \
  -H "Content-Type: $CONTENT_TYPE" \
  -H "X-Filename: $FILENAME" \
  --data-binary "@$FILE_PATH")

echo "$RESPONSE" | jq .

# Extract and display document ID
DOCUMENT_ID=$(echo "$RESPONSE" | jq -r '.documentId')

if [ "$DOCUMENT_ID" != "null" ] && [ -n "$DOCUMENT_ID" ]; then
    echo ""
    echo "✅ Upload successful!"
    echo "Document ID: $DOCUMENT_ID"
    echo ""
    echo "You can now use this ID with the MCP tools:"
    echo "  - get_document_info"
    echo "  - list_operations"
    echo "  - search_operations"
    echo "  - extract_operations (with pagination)"
    echo "  - get_security_schemes"
    echo "  - get_schemas"
    echo "  - validate_structure"
    echo "  - get_statistics"
else
    echo ""
    echo "❌ Upload failed"
    exit 1
fi
