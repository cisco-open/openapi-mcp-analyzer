#!/bin/bash

# Copyright 2026 Cisco Systems, Inc. and its affiliates
#
# SPDX-License-Identifier: Apache-2.0

# MCP OpenAPI Analyzer + Linting Orchestrator launch script.
#
# Starts the linting orchestrator daemon (`spectifyd`) and the MCP server in
# the correct order. The orchestrator ships in the `@cisco-open/linting-orchestrator`
# package (https://github.com/cisco-open/linting-orchestrator).

set -e

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
GRAY='\033[0;90m'
BOLD='\033[1m'
NC='\033[0m' # No Color

# Parse command line arguments
ORCHESTRATOR_PORT=3004
STORE_TYPE="passthrough"
STORE_DIRECTORY="$PWD/datastore/documents"
RULESETS_DIRECTORY=""

show_help() {
  echo "Usage: $0 [OPTIONS]"
  echo ""
  echo "Options:"
  echo "  -p, --port <port>                server port (local: 3003, passthrough: 3004)"
  echo "  -t, --store-type <type>          document store type: local or passthrough (default: passthrough)"
  echo "  -d, --store-directory <path>     directory where OpenAPI documents are stored (default: \$PWD/datastore/documents)"
  echo "  -r, --rulesets-directory <path>  directory containing rulesets (optional, defaults to orchestrator installation)"
  echo "  -h, --help                       display help for command"
  echo ""
  echo "Examples:"
  echo "  Standalone (local document storage):"
  echo "    $ $0 --store-type local"
  echo "    $ $0 --store-type local --store-directory \$HOME/.spectify/uploads"
  echo ""
  echo "  Companion (passthrough store of an MCP server, default):"
  echo "    $ $0"
  echo "    $ $0 --store-type passthrough --store-directory /path/to/mcp/documents"
  echo "    $ $0 -t passthrough -d /path/to/mcp/documents --port 3005"
  echo ""
  echo "  Custom rulesets:"
  echo "    $ $0 --rulesets-directory /path/to/custom/rulesets"
  echo ""
  exit 0
}

while [[ $# -gt 0 ]]; do
  case $1 in
    --help|-h)
      show_help
      ;;
    --port|-p)
      ORCHESTRATOR_PORT="$2"
      shift 2
      ;;
    --store-type|-t)
      STORE_TYPE="$2"
      shift 2
      ;;
    --store-directory|-d)
      STORE_DIRECTORY="$2"
      shift 2
      ;;
    --rulesets-directory|-r)
      RULESETS_DIRECTORY="$2"
      shift 2
      ;;
    *)
      echo -e "${RED}Unknown option: $1${NC}"
      echo ""
      show_help
      ;;
  esac
done

echo -e "${BOLD}${CYAN}"
echo "╔═══════════════════════════════════════════════════════╗"
echo "║                                                       ║"
echo "║   MCP OpenAPI Analyzer + Linting Orchestrator         ║"
echo "║                                                       ║"
echo "╚═══════════════════════════════════════════════════════╝"
echo -e "${NC}"

# Orchestrator integration toggle. SPECTIFY_ENABLED / SPECTIFY_PATH are kept for
# backwards compatibility — they refer to the orchestrator daemon (`spectifyd`).
ORCHESTRATOR_ENABLED="${SPECTIFY_ENABLED:-true}"
ORCHESTRATOR_PATH="${SPECTIFY_PATH:-../spectify}"
ORCHESTRATOR_PID=""
_CLEANUP_DONE=0

# Cleanup: stop spectifyd when this script exits (Ctrl+C, crash, or natural exit).
# Idempotent — safe to call multiple times (trap + explicit call after npm start).
cleanup() {
  [ "$_CLEANUP_DONE" = "1" ] && return
  _CLEANUP_DONE=1
  if [ -n "$ORCHESTRATOR_PID" ] && kill -0 "$ORCHESTRATOR_PID" 2>/dev/null; then
    echo -e "\n${YELLOW}Stopping spectifyd (PID: $ORCHESTRATOR_PID)...${NC}"
    kill "$ORCHESTRATOR_PID" 2>/dev/null || true
    rm -f ~/.spectify/spectifyd-mcp.pid
    sleep 1
    echo -e "${GREEN}spectifyd stopped.${NC}"
  fi
}
trap cleanup EXIT HUP

if [ "$ORCHESTRATOR_ENABLED" != "true" ]; then
  echo -e "${GRAY}Linting orchestrator integration disabled (SPECTIFY_ENABLED=$ORCHESTRATOR_ENABLED)${NC}"
  echo -e "${GRAY}Starting MCP without the orchestrator...${NC}\n"
  npm start
  exit 0
fi

echo -e "${CYAN}${BOLD}Checking linting orchestrator status...${NC}\n"
echo -e "${GRAY}Using orchestrator port: $ORCHESTRATOR_PORT${NC}\n"

# Is spectifyd already running?
if curl -s http://localhost:$ORCHESTRATOR_PORT/health > /dev/null 2>&1; then
  echo -e "${GREEN}✅ spectifyd already running at http://localhost:$ORCHESTRATOR_PORT${NC}\n"
else
  echo -e "${YELLOW}spectifyd not running, starting it now...${NC}"

  if [ ! -d "$ORCHESTRATOR_PATH" ]; then
    echo -e "${RED}⚠️  Orchestrator checkout not found at $ORCHESTRATOR_PATH${NC}"
    echo -e "${GRAY}   Set SPECTIFY_PATH to a local clone of cisco-open/linting-orchestrator${NC}"
    echo -e "${GRAY}   Example: export SPECTIFY_PATH=/path/to/linting-orchestrator${NC}\n"
    echo -e "${YELLOW}MCP will start without the orchestrator (graceful degradation)${NC}\n"
  else
    # Start the orchestrator daemon (spectifyd) shipped by
    # @cisco-open/linting-orchestrator. The CLI auto-resolves the rulesets path.
    echo -e "${GRAY}   Using spectifyd binary from @cisco-open/linting-orchestrator${NC}"

    # Check if spectifyd is available on PATH
    if ! command -v spectifyd &> /dev/null; then
      echo -e "${RED}⚠️  spectifyd binary not found on PATH${NC}"
      echo -e "${GRAY}   Install it from the orchestrator monorepo:${NC}"
      echo -e "${GRAY}     cd $ORCHESTRATOR_PATH && npm install && npm run build${NC}"
      echo -e "${GRAY}     npm link --workspace=@cisco-open/linting-orchestrator${NC}\n"
      echo -e "${YELLOW}MCP will start without the orchestrator (graceful degradation)${NC}\n"
    else
      echo -e "${GRAY}   Starting spectifyd...${NC}"

      # Reports integration envs are read by spectifyd (the reports daemon
      # itself reads SPECTIFYR_* envs). Disabled-on-failure so the orchestrator
      # boots even without spectifyr.
      ENV_REPORTS="SPECTIFYD_REPORTS_ENABLED=${SPECTIFYD_REPORTS_ENABLED:-true} SPECTIFYD_REPORTS_STOP_IF_UNAVAILABLE=${SPECTIFYD_REPORTS_STOP_IF_UNAVAILABLE:-false}"
      CMD="$ENV_REPORTS spectifyd --port $ORCHESTRATOR_PORT --store-type $STORE_TYPE --store-directory \"$STORE_DIRECTORY\""
      if [ -n "$RULESETS_DIRECTORY" ]; then
        CMD="$CMD --rulesets-directory \"$RULESETS_DIRECTORY\""
        echo -e "${GRAY}   Using custom rulesets: $RULESETS_DIRECTORY${NC}"
      else
        # Fall back to the rulesets bundled inside the orchestrator workspace.
        CMD="$CMD --rulesets-directory \"$ORCHESTRATOR_PATH/packages/orchestrator/rulesets\""
        echo -e "${GRAY}   Using rulesets from: $ORCHESTRATOR_PATH/packages/orchestrator/rulesets${NC}"
      fi

      eval "$CMD > /tmp/spectifyd.log 2>&1 &"
      LAUNCH_PID=$!
      echo -e "${GRAY}   spectifyd PID: $LAUNCH_PID${NC}"
      echo -e "${GRAY}   Logs: /tmp/spectifyd.log${NC}\n"
    fi

    # Wait up to 30 seconds for the orchestrator health check.
    echo -e "${CYAN}Waiting for spectifyd health check...${NC}"
    for i in {1..30}; do
      if curl -s http://localhost:$ORCHESTRATOR_PORT/health > /dev/null 2>&1; then
        echo -e "${GREEN}✅ spectifyd ready (${i}s)${NC}"
        # Resolve the actual listener PID (handles worker forks, re-execs, etc.)
        # lsof is authoritative; fall back to launch PID if lsof is unavailable.
        ORCHESTRATOR_PID=$(lsof -ti ":$ORCHESTRATOR_PORT" -sTCP:LISTEN 2>/dev/null | head -1)
        if [ -z "$ORCHESTRATOR_PID" ]; then
          ORCHESTRATOR_PID="$LAUNCH_PID"
        fi
        echo "$ORCHESTRATOR_PID" > ~/.spectify/spectifyd-mcp.pid
        echo -e "${GRAY}   (listener PID: $ORCHESTRATOR_PID)${NC}\n"
        break
      fi
      if [ $i -eq 30 ]; then
        echo -e "${YELLOW}⚠️  spectifyd startup timeout after 30 seconds${NC}"
        echo -e "${GRAY}   MCP will start anyway (graceful degradation)${NC}"
        echo -e "${GRAY}   Check logs: tail -f /tmp/spectifyd.log${NC}\n"
      fi
      sleep 1
      echo -ne "${GRAY}   ${i}s...${NC}\r"
    done
  fi
fi

# Free MCP ports if a previous instance is still bound to them.
# Uses lsof if available, falls back to fuser (both common on Linux/macOS).
MCP_UPLOAD_PORT="${UPLOAD_PORT:-3002}"
MCP_API_PORT="${MCP_PORT:-3001}"

for port in "$MCP_UPLOAD_PORT" "$MCP_API_PORT"; do
  pid=""
  if command -v lsof &>/dev/null; then
    pid=$(lsof -ti ":${port}" -sTCP:LISTEN 2>/dev/null | head -1)
  elif command -v fuser &>/dev/null; then
    pid=$(fuser "${port}/tcp" 2>/dev/null | tr -d ' ')
  fi
  if [ -n "$pid" ]; then
    echo -e "${YELLOW}⚠️  Port ${port} already in use (PID ${pid}) — stopping previous instance...${NC}"
    kill "$pid" 2>/dev/null || true
    sleep 1
  fi
done

# Start MCP as a foreground process. When it exits (Ctrl+C or crash), the EXIT
# trap fires and cleanup() stops spectifyd. Explicit call below as belt-and-suspenders.
echo -e "${CYAN}${BOLD}Starting MCP OpenAPI Analyzer...${NC}\n"
npm start || true
cleanup
