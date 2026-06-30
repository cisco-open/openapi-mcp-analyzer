# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0-rc.4] - 2026-06-30

### Changed
- Renamed npm package to `@cisco_open/openapi-analyzer`
- Switched the `@cisco_open/linting-document-store` dependency to the published npm package (`latest`) instead of a local `file:` path
- Updated source imports, docs, scripts, and the publish workflow to the `@cisco_open` npm scope

### Added
- `scripts/sync-badge.mjs` to automatically sync the README release-status badge with the `package.json` version
- `prerelease` npm script (sync-badge + build + test:all)

## [1.0.0-rc3] - 2026-06-25

### Initial open-source release

- **MCP server** (StreamableHTTP, port 3001) with 15+ tools for analyzing large OpenAPI/Swagger documents without exposing raw content to LLMs
- **HTTP Upload API** (port 3002) — upload OpenAPI JSON/YAML files with metadata headers; returns stable document IDs
- **Persistent datastore** — documents stored to disk (`./datastore/`) with configurable quota (default 10 GB); survive server restarts
- **In-memory LRU cache** — 1-hour TTL, up to 100 documents; cache-miss reloads from datastore automatically
- **OpenAPI analysis** — structured extraction of operations, schemas, security schemes, tags, servers, and statistics
- **Paginated operation extraction** — filter by HTTP method, tag, or deprecated status; configurable page size
- **Document search** — full-text search across stored documents by name, tags, or organization metadata
- **Batch linting** — asynchronous multi-document lint jobs via companion [linting-orchestrator](https://github.com/cisco-open/linting-orchestrator); graceful degradation when orchestrator is unavailable
- **Rule overrides** — disable or change severity of individual lint rules per request without modifying rulesets
- **Breaking-change detection** — compare two document versions using oasdiff with supplemental schema-level diffing for Swagger 2.0
- **Upload history** — per-document upload audit trail with timestamps and uploader identifiers
- **Concurrency-safe** — stateless StreamableHTTP transport supports concurrent MCP connections
- **Structured logging** — context-prefixed log output with configurable log level
- **Configuration** — CLI flags, environment variables, and optional `config.yaml`; pagination defaults fully configurable
- **Examples** — Petstore v2/v3 sample documents included
