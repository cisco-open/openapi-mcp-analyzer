# StreamableHTTP Keep-Alive and SSE Streams

This document explains the GET /mcp requests that occur periodically (every ~5 minutes) in the MCP StreamableHTTP transport and why this behavior is normal and expected.

## About This Document

**MCP Specification Versions Referenced:**
- [MCP Specification 2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
- [MCP Specification 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

**Scope:**
- ✅ **MCP Specification behavior** - What's required/optional per the official MCP spec
- ✅ **Implementation behavior** - How this server (using [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk)) actually works
- ✅ **Observed client behavior** - What we see from VS Code/GitHub Copilot MCP clients

This document distinguishes between **spec requirements** and **implementation choices** where relevant.

## Overview

The MCP StreamableHTTP transport uses **HTTP POST for client→server messages** and **optionally uses SSE (Server-Sent Events) for server→client streaming**. SSE itself is one-way (server→client), but combined with POST requests, the protocol achieves two-way communication at the protocol level.

**Key points:**
- SSE is **optional** in StreamableHTTP (servers may not offer it)
- SSE can be delivered via:
  - **GET requests** - Opens a persistent SSE stream for notifications
  - **POST responses** - Server can respond with SSE stream instead of single JSON response
- Clients send messages via POST; servers can push messages via SSE

## HTTP Methods Supported

The StreamableHTTP transport defines behavior for multiple HTTP methods on the `/mcp` endpoint:

| Method | Status | Description |
|--------|--------|-------------|
| **POST** | **Required** | Send JSON-RPC requests (initialize, call tools, etc.). Server must respond with `application/json` or `text/event-stream` |
| **GET** | **Required to handle** | Client may request SSE stream. Server must return SSE stream OR `405 Method Not Allowed` if SSE not offered |
| **DELETE** | **Optional** | Client SHOULD send (with session ID) to terminate session. Server may return `405` if not supported |

**Note:** POST and GET must be supported (even if GET returns 405). DELETE is optional session management.

## Why GET /mcp Happens Every 5 Minutes

### What You See in Logs

```
[2026-01-10T05:14:36.322Z] [DEBUG] [mcp.....] MCP connection closed
[2026-01-10T05:14:36.322Z] [DEBUG] [mcp.....] MCP request handled successfully
[2026-01-10T05:14:37.325Z] [DEBUG] [mcp.....] HTTP GET /mcp - Request received
[5 minutes pass]
[2026-01-10T05:19:37.990Z] [DEBUG] [mcp.....] MCP connection closed
[2026-01-10T05:19:37.990Z] [DEBUG] [mcp.....] MCP request handled successfully
[2026-01-10T05:19:38.992Z] [DEBUG] [mcp.....] HTTP GET /mcp - Request received
```

### What's Happening

This is the **client's keep-alive reconnection pattern**:

1. **SSE Connection Lifecycle**: GET requests establish an SSE stream for real-time server notifications
2. **Client Reconnection**: The MCP client (VS Code/GitHub Copilot) reconnects every ~5 minutes to prevent stale connections
3. **Graceful Closure**: Previous connection closes → marked successful → new connection opens immediately
4. **No Errors**: This is **intentional behavior**, not a problem

### Why 5 Minutes?

**This interval is NOT defined by the MCP specification.**

- Our server has `keepAliveTimeout: 60000` (60 seconds) configured in Fastify
- The observed ~300 second (5 minute) reconnection pattern could be due to:
  - Client policy (VS Code/GitHub Copilot implementation choice)
  - Server policy (intentionally closing connections for polling-style behavior)
  - Network intermediaries (proxy/load balancer timeouts)
- **Nov 2025 spec** explicitly supports polling-style reconnects where server closes connections and client reconnects (optionally respecting SSE `retry` field)
- The spec does NOT mandate or recommend any specific reconnection interval

## What GET Returns

When a client sends `GET /mcp`, the server responds with:

### If Server Offers SSE

**Response Headers:**
```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache, no-transform
Connection: keep-alive
MCP-Session-Id: <session-id>  # If stateful mode
```

**Response Body:**
```
data: {"type":"notification","method":"..."}

data: {"type":"notification","method":"..."}
```

**Connection lifecycle:**
- Per **Nov 2025 spec**, server SHOULD close SSE streams after sending responses
- Server may close connections at any time to support polling-style reconnects
- Client should reconnect (optionally respecting SSE `retry` field)
- Streams are not guaranteed to be "persistent until timeout"

### If Server Does Not Offer SSE

```http
HTTP/1.1 405 Method Not Allowed
Allow: POST
```

Servers that don't offer SSE must return `405` to GET requests.

## Request Details

### GET Request Headers (Client)

```http
GET /mcp HTTP/1.1
Accept: text/event-stream
MCP-Session-Id: <session-id>     # Required if server provided session ID
MCP-Protocol-Version: 2025-11-25 # Required after initialization
Last-Event-ID: <event-id>        # Optional, for resumability
```

### POST Request Headers (Client)

```http
POST /mcp HTTP/1.1
Content-Type: application/json
Accept: application/json, text/event-stream  # Required - server may respond with SSE
MCP-Session-Id: <session-id>                 # Required if server provided session ID
MCP-Protocol-Version: 2025-11-25             # Required after initialization
```

**Important:** Clients MUST include `text/event-stream` in Accept header for POST because server may respond with SSE stream instead of single JSON response.

### What the Server Validates (Per Spec)

1. **Protocol version**: Invalid/unsupported `MCP-Protocol-Version` → **400 Bad Request** (spec-mandated)
2. **Session ID**: Invalid session after termination → **404 Not Found** (spec-mandated); missing when required → **400 Bad Request**
3. **Origin validation** (Nov 2025): Invalid origin → **403 Forbidden** (spec-mandated)
4. **SSE availability**: GET when SSE not offered → **405 Method Not Allowed** (spec-mandated)

### What This Implementation Validates

Our server (using MCP SDK) additionally:
- Checks Accept header for `text/event-stream` on GET (returns 406 if missing - **implementation choice**)
- Enforces single SSE stream per session (returns 409 if exceeded - **implementation constraint, NOT spec requirement**)

**Note:** The MCP spec explicitly allows **multiple simultaneous SSE streams**. Our single-stream enforcement is a server implementation choice.

## Stateless vs Stateful Mode

### Stateless Mode (Our Configuration)

```typescript
const transport = new StreamableHTTPServerTransport({
  sessionIdGenerator: undefined,  // No session IDs
});
```

- No session validation performed
- GET requests establish SSE stream without session tracking
- Each request creates a new server instance
- Simpler architecture, better for load balancing

### Stateful Mode

```typescript
const transport = new StreamableHTTPServerTransport({
  sessionIdGenerator: () => randomUUID(),  // Generate session IDs
});
```

- Session IDs included in responses via `MCP-Session-Id` header
- Client must include session ID in all subsequent requests
- State maintained in-memory (connections, message history)
- Supports event replay via `Last-Event-ID` header (resumability flow always uses GET)

## Is This a "Ping"?

**No, but the behavior serves a similar purpose:**

- ❌ **This is NOT the MCP `ping` utility**: MCP defines an optional `ping` JSON-RPC request that works with **any transport** (including StreamableHTTP)
- ✅ **Connection lifecycle = keep-alive**: The periodic GET→SSE→close→reconnect pattern maintains connection health
- ✅ **Transport-level behavior**: HTTP connection management provides natural keep-alive without requiring application-level ping

### MCP Protocol Notes

The MCP specification defines an **optional `ping` request** in the utilities section that can be used with any transport (stdio, WebSocket, StreamableHTTP, etc.). Either the client or server may send ping requests.

Our server does **not implement** the `ping` utility (it's optional), and the StreamableHTTP transport's connection lifecycle provides equivalent keep-alive functionality.

From the SDK source code:
```javascript
// Handles GET requests for SSE stream
async handleGetRequest(req) {
  const acceptHeader = req.headers.get('accept');
  if (!acceptHeader?.includes('text/event-stream')) {
    return this.createJsonErrorResponse(406, -32000, 
      'Not Acceptable: Client must accept text/event-stream');
  }
  // ... establish SSE stream
}
```

## Enhanced Logging

As of v0.7.3+, GET requests log additional details:

```javascript
[DEBUG] [mcp.....] HTTP GET /mcp - Request received {
  query: {},  // Query parameters (if any)
  headers: {
    accept: 'text/event-stream',
    'mcp-session-id': '<session-id>',      // Note: HTTP headers are case-insensitive
    'mcp-protocol-version': '2025-11-25',
    'user-agent': 'VS Code MCP Client/1.0'
  }
}
```

This helps diagnose connection issues and understand client behavior.

**Note on header casing:** HTTP headers are case-insensitive. The MCP spec uses `MCP-Session-Id` and `MCP-Protocol-Version` in documentation (June 2025 used `Mcp-Session-Id`), but implementations may log them in lowercase.

## Troubleshooting

### Too Many Reconnections?

If you see reconnections more frequently than 5 minutes:

1. **Check server timeout**: Adjust `keepAliveTimeout` in `src/mcp-streamable-server.ts`
2. **Check client configuration**: May have custom reconnection interval
3. **Network issues**: Proxies/firewalls may close idle connections

### Connection Errors?

**MCP Spec-Mandated Error Codes:**
- **400 Bad Request**: Invalid/unsupported `MCP-Protocol-Version`, or missing required session ID
- **403 Forbidden**: Invalid origin (Nov 2025 spec)
- **404 Not Found**: Invalid session ID after session termination
- **405 Method Not Allowed**: GET when server doesn't offer SSE, or DELETE when not supported

**Implementation-Specific Codes (This Server):**
- **406 Not Acceptable**: Client not sending `Accept: text/event-stream` (SDK/server choice)
- **409 Conflict**: Multiple SSE streams attempted (implementation constraint - spec allows multiple streams)

### Want Quieter Logs?

Change log level for connection lifecycle messages:

```typescript
// In src/mcp-streamable-server.ts
reply.raw.on('close', () => {
  logger.trace('MCP connection closed');  // Changed from debug
  transport.close();
  server.close();
});
```

Or set `LOG_LEVEL=INFO` to hide DEBUG messages entirely.

## Performance Considerations

### Resource Usage

- Each GET creates a persistent HTTP connection
- Connection held open until timeout or client closes
- Memory impact: Minimal (just stream controller reference)
- CPU impact: Negligible (event-driven, no polling)

### Scaling

- Stateless mode: Easy to scale horizontally (no session affinity required)
- Stateful mode: Requires session affinity (sticky sessions) in load balancer
- SSE streams: Limited by OS file descriptor limits (~65k per process)

### Best Practices

✅ **DO**: Use stateless mode for production scalability  
✅ **DO**: Monitor connection count if under heavy load  
✅ **DO**: Set appropriate `keepAliveTimeout` (60s is reasonable)  
❌ **DON'T**: Try to disable GET requests (breaks SSE notifications)  
❌ **DON'T**: Treat reconnections as errors (they're intentional)

## Comparison with Other Transports

| Transport | Keep-Alive Mechanism | Pros | Cons |
|-----------|---------------------|------|------|
| **StreamableHTTP (SSE)** | GET /mcp every ~5min | Works through firewalls, standard HTTP | One-directional (server→client) |
| **WebSocket** | WebSocket ping/pong frames | True bi-directional, lower overhead | Often blocked by proxies |
| **stdio** | Process alive = connection alive | Simple for local tools | Only for local processes |

## References

- [MCP Specification 2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
- [MCP Specification 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [MCP Ping Utility](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities/ping)
- [Server-Sent Events (SSE) Spec](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [StreamableHTTP Transport Docs](../README.md#transport-architecture)
- [MCP SDK Source](https://github.com/modelcontextprotocol/typescript-sdk)

## FAQ

### Must a StreamableHTTP server offer SSE via GET?

**No.** Per the MCP specification:

- A server that supports StreamableHTTP **must handle GET requests** on the `/mcp` endpoint
- But it can respond with either:
  - `200 OK` with `Content-Type: text/event-stream` (offers SSE), OR
  - `405 Method Not Allowed` (doesn't offer SSE)

So a compliant StreamableHTTP server can exist **without offering SSE**, as long as it returns `405` to GET requests.

**However**, if your server needs any of these features, SSE is strongly advisable:
- Server-initiated notifications or requests
- Streaming responses (incremental data delivery)  
- Resumability (client reconnects with `Last-Event-ID`)

The resumability flow in the spec **always uses GET with `Last-Event-ID`**, so if you want resumability, you must support GET SSE.

### Can SSE come from POST responses?

**Yes.** The spec explicitly allows servers to respond to POST requests with either:
- `Content-Type: application/json` (single JSON-RPC response), OR
- `Content-Type: text/event-stream` (SSE stream for incremental responses)

This is why clients **must include** `text/event-stream` in their `Accept` header for POST requests.

## Summary

🎯 **The 5-minute GET /mcp pattern is normal, expected, and healthy.**

- It's the client's keep-alive strategy for SSE streams
- Not a bug, not a performance issue
- Essential for maintaining responsive server-to-client communication
- Part of the StreamableHTTP transport specification

If you see this pattern in your logs, your MCP server is working correctly! 🚀
