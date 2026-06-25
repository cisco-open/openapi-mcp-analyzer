# Architecture Diagram

## System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         USER WORKFLOW                            │
└─────────────────────────────────────────────────────────────────┘

Step 1: Upload Document
┌──────────┐
│   User   │
└────┬─────┘
     │ ./tests/upload.sh api.yaml
     │ (or curl POST)
     ▼
┌─────────────────┐         ┌──────────────────┐
│  HTTP Upload    │────────▶│ Document Store   │
│  API :3002      │         │ (Memory + Disk)  │
└─────────────────┘         └──────────────────┘
     │
     │ Returns: documentId
     ▼
┌──────────┐
│   User   │ (saves documentId: abc-123)
└──────────┘


Step 2: Analyze via LLM
┌──────────────┐
│     User     │
└──────┬───────┘
       │ "Using document abc-123,
       │  what security schemes exist?"
       ▼
┌─────────────────────┐
│  Copilot / Claude   │
│  (LLM Interface)    │
└──────────┬──────────┘
           │ MCP Tool Call:
           │ get_security_schemes(documentId: "abc-123")
           ▼
┌───────────────────────────────────────────────────────┐
│                    MCP Server                         │
│  ┌─────────────────────────────────────────────────┐ │
│  │  Tool Handler                                   │ │
│  │  • get_document_info                           │ │
│  │  • list_operations                             │ │
│  │  • search_operations                           │ │
│  │  • get_security_schemes  ◀── Called            │ │
│  │  • get_schemas                                 │ │
│  │  • validate_structure                          │ │
│  │  • get_statistics                              │ │
│  └─────────────────┬───────────────────────────────┘ │
│                    │                                   │
│                    ▼                                   │
│  ┌─────────────────────────────────────────────────┐ │
│  │  Document Store                                 │ │
│  │  Retrieves doc by ID: abc-123                  │ │
│  └─────────────────┬───────────────────────────────┘ │
│                    │                                   │
│                    ▼                                   │
│  ┌─────────────────────────────────────────────────┐ │
│  │  OpenAPI Analyzer                               │ │
│  │  Parses document & extracts security schemes   │ │
│  └─────────────────┬───────────────────────────────┘ │
└────────────────────┼───────────────────────────────────┘
                     │
                     │ Returns: Structured JSON
                     ▼
┌─────────────────────┐
│  Copilot / Claude   │
│  Synthesizes answer │
└──────────┬──────────┘
           │
           ▼
┌──────────────────────────────────────────────┐
│  User sees natural language response:        │
│                                              │
│  "The API uses two security schemes:         │
│   1. API Key (X-API-Key header)             │
│   2. OAuth 2.0 (authorization code flow)    │
│      with read and write scopes"            │
└──────────────────────────────────────────────┘
```

## Component Details

### HTTP Upload API (Port 3002)
```
Endpoints:
  POST   /upload          → Upload OpenAPI document
  GET    /documents       → List all documents
  GET    /documents/:id   → Get document metadata
  DELETE /documents/:id   → Delete document
  GET    /health          → Server health check

Purpose:
  • Handle large file uploads (up to 100MB)
  • Parse JSON/YAML
  • Validate OpenAPI structure
  • Store documents with auto-expiry (24h)
```

### MCP Server (Port 3001)
```
Protocol: Model Context Protocol over HTTP
Transport: StreamableHTTP (stateless)
Endpoint: http://localhost:3001/mcp

Capabilities:
  • Tools    → Analysis functions (8 tools)
  • Prompts  → Workflow instructions (1 prompt)
  • Resources → Document metadata (2 resources)
  • Logging  → Not supported (stateless transport)

Purpose:
  • Expose analysis capabilities to LLMs
  • Accept document IDs (not documents)
  • Return structured data
  • Enable intelligent tool chaining
  • Run independently from AI agents
  • Support concurrent connections

Note: Server explicitly declares no support for logging subscriptions
      or async notifications to prevent clients from attempting to
      establish notification channels (incompatible with stateless HTTP).
```

### Document Store
```
Storage Strategy:
  • Small docs (<1MB):  In-memory only
  • Large docs (>1MB):  Memory + Disk cache

Features:
  • UUID-based document IDs
  • TTL-based auto-cleanup (24 hours)
  • Concurrent access support
  • Format detection (JSON/YAML)
```

### OpenAPI Analyzer
```
Analysis Capabilities:
  ✓ Endpoint discovery & filtering
  ✓ Security scheme extraction
  ✓ Schema/model enumeration
  ✓ Structure validation
  ✓ Statistics generation
  ✓ Full-text search

Can be extended with:
  • Custom linters
  • Breaking change detection
  • Performance analysis
  • Documentation coverage
```

## Data Flow

### Upload Flow
```
File → HTTP → Parser → Validator → Store → ID
(100MB)  (Fastify) (YAML/JSON) (OpenAPI)  (UUID)
```

### Analysis Flow
```
Query → LLM → MCP Tool → Document Store → Analyzer → Results
        ↓                                              ↓
    Chooses tool                               Structured JSON
```

## Key Design Decisions

### Why Not Pass Documents Through MCP?
- **Token Efficiency**: 100K-1M lines = massive token cost
- **Protocol Limits**: MCP designed for structured messages, not bulk data
- **Performance**: Parse once, analyze many times

### Why Hybrid Architecture?
- **Separation of Concerns**: HTTP for transport, MCP for logic
- **Standard Protocols**: curl/wget for upload, MCP for AI integration
- **Flexibility**: Can add REST API for non-MCP clients later

### Why Document IDs?
- **Reference-based**: Pass small ID instead of large document
- **Caching**: Load once, analyze multiple times
- **Multi-user**: Multiple LLM sessions can reference same doc

## Scaling Considerations

### Current Design (Single Instance)
```
Supports:
  ✓ Personal use
  ✓ Small teams
  ✓ Development/testing
  ✓ CI/CD pipelines
```

### Future Scaling
```
Can extend to:
  • Redis for distributed caching
  • S3/Object storage for large docs
  • PostgreSQL for persistence
  • Load balancer for multiple instances
  • Rate limiting & authentication
  • WebSocket for real-time updates
```
