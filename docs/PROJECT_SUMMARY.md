# Project Summary: Linting MCP Analyzer

## What This Project Does

**Linting MCP Analyzer** is an [MCP (Model Context Protocol)](https://modelcontextprotocol.io) server that makes large OpenAPI/Swagger documents accessible to AI agents and LLMs — without overwhelming their context windows — and runs automated linting against configurable rule sets.

The core challenge: OpenAPI documents for real-world APIs are often 100 000–1 000 000 lines. Feeding them directly to an LLM consumes enormous tokens, hits context limits, and produces poor analysis. This server solves it by keeping the document on disk and exposing targeted query tools.

## Architecture

```
Upload:  client → HTTP API (port 3002) → DocumentStore → returns document ID
Analyze: LLM    → MCP tools (port 3001) → Analyzer/Extractor → structured JSON
Lint:    LLM    → MCP tools             → Orchestrator client → spectifyd (port 3004) → results
```

**Key design principle:** The LLM only ever sees structured results, never raw document content.
- Input to every tool: a small document ID (≈10 tokens)
- Output: structured JSON summary (hundreds of tokens, not millions)

## Components

| Component | Purpose |
|-----------|---------|
| HTTP Upload API (Fastify, port 3002) | Accepts file uploads; returns document IDs |
| MCP Server (StreamableHTTP, port 3001) | Exposes 25 tools to AI agents |
| DocumentCoordinator | Orchestrates in-memory cache + persistent datastore |
| DocumentCache | LRU cache (1 h TTL, max 100 docs) for fast repeated access |
| DatastoreManager | Persistent storage (`./datastore/`, 10 GB quota, versioned) |
| Analyzer | Structural analysis: operations, schemas, security, statistics |
| Extractor | Paginated operation extraction with method/tag/deprecation filters |
| OrchestratorClient | HTTP client connecting to `spectifyd` linting daemon |
| BatchManager | Concurrent batch linting of multiple documents |
| OasdiffClient | Document comparison and breaking-change detection via `oasdiff` |

## MCP Tools (25 total)

**Base tools (13):** `get_upload_instructions`, `get_document_info`, `list_operations`, `search_operations`, `extract_operations`, `get_schemas`, `get_security_schemes`, `get_statistics`, `validate_structure`, `list_documents`, `search_datastore`, `get_upload_history`, `get_upload_details`

**Linting orchestrator tools (5):** `lint_document`, `get_lint_status`, `get_lint_results`, `list_rulesets`, `invalidate_lint_cache`  
_(requires spectifyd companion — gracefully degrades when unavailable)_

**Batch analysis tools (5):** `create_batch`, `get_batch_status`, `get_batch_results`, `list_batches`, `cancel_batch`

**Document comparison tools (2):** `compare_documents`, `detect_breaking_changes`  
_(requires `oasdiff` binary on PATH)_

## Quick Start

```bash
# Start without linting orchestrator
npm start

# Start with linting orchestrator (full feature set)
npm run start+orchestrator

# Run tests
npm run test:integration               # 28 tests, no orchestrator needed
npm run test:integration+orchestrator  # 50 tests, full stack
```

## Integrations

- **[Linting Orchestrator](https://github.com/cisco-open/linting-orchestrator)** (`spectifyd`) — runs Spectral + custom rulesets against uploaded documents. The MCP server connects in companion mode (port 3004) and auto-reconnects every 30 s if the daemon is unavailable.
- **[oasdiff](https://github.com/Tufin/oasdiff)** — detects API breaking changes between two uploaded documents.

## Repository Layout

```
openapi-mcp-analyzer/
├── src/                  # TypeScript source
│   ├── index.ts          # Entry point — server startup
│   ├── upload-server.ts  # Fastify HTTP API
│   ├── mcp-streamable-server.ts  # MCP tool registration
│   ├── analyzer.ts       # OpenAPI structural analysis
│   ├── extractor.ts      # Paginated operation extraction
│   ├── document-coordinator.ts  # Cache + datastore orchestration
│   ├── orchestrator-client.ts   # spectifyd HTTP client
│   ├── batch-manager.ts  # Batch lint job management
│   └── oasdiff-client.ts # oasdiff integration
├── tests/
│   ├── test-tools.bats                    # 14 base tests
│   ├── test-orchestrator-integration.bats # 22 orchestrator tests
│   └── test-oasdiff-integration.bats      # 14 oasdiff tests
├── docs/
│   ├── QUICKSTART.md
│   ├── PAGINATION_CONFIG.md
│   ├── MCP_COMPATIBILITY.md
│   └── maintainers/      # Architecture, design, and operational docs
├── scripts/
│   └── start-with-orchestrator.sh
├── rulesets/ → ../spectify/packages/orchestrator/rulesets/  (via orchestrator)
├── AGENTS.md             # AI coding agent instructions
└── README.md
```

## Design Decisions

- **HTTP for upload, MCP for analysis** — MCP is optimized for structured tool calls, not bulk file transfer. Fastify handles uploads up to the OS limit; MCP handles intelligence.
- **Document IDs over content** — 99.999 % token reduction. A 1 M-line document becomes a 36-character UUID.
- **Persistent storage by default** — Documents survive server restarts; no automatic expiry. Quota enforced at 10 GB.
- **Graceful degradation** — Server starts and operates fully without spectifyd or oasdiff. Lint and comparison tools return a 503 with a clear message rather than crashing the server.
- **Stateless MCP transport** — Each MCP request is independent; scales horizontally without session affinity.

## References

- MCP Protocol: https://modelcontextprotocol.io
- OpenAPI Specification: https://spec.openapis.org/oas/latest
- Spectral (linting engine): https://stoplight.io/open-source/spectral
- oasdiff: https://github.com/Tufin/oasdiff
