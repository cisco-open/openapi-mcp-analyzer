#!/bin/bash

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# Test script to verify logging at different levels

echo "=== Testing Logging System ==="
echo ""

# Test 1: Default log level (DEBUG from config.yaml)
echo "Test 1: Default log level (DEBUG from config.yaml)"
echo "Starting server (will run for 3 seconds)..."
timeout 3s node build/index.js 2>&1 | head -20 || true
echo ""

# Test 2: INFO log level via command line
echo "Test 2: INFO log level via command line (--log-level=info)"
echo "Starting server (will run for 3 seconds)..."
timeout 3s node build/index.js --log-level=info 2>&1 | head -20 || true
echo ""

# Test 3: WARN log level via command line
echo "Test 3: WARN log level via command line (--log-level=warn)"
echo "Starting server (will run for 3 seconds)..."
timeout 3s node build/index.js --log-level=warn 2>&1 | head -20 || true
echo ""

# Test 4: ERROR log level via environment variable
echo "Test 4: ERROR log level via environment variable (LOG_LEVEL=error)"
echo "Starting server (will run for 3 seconds)..."
LOG_LEVEL=error timeout 3s node build/index.js 2>&1 | head -20 || true
echo ""

echo "=== Logging Test Complete ==="
echo ""
echo "Expected behavior:"
echo "- DEBUG level: Shows all messages (DEBUG, INFO, WARN, ERROR)"
echo "- INFO level: Shows INFO, WARN, ERROR (no DEBUG)"
echo "- WARN level: Shows WARN, ERROR only"
echo "- ERROR level: Shows ERROR only"
