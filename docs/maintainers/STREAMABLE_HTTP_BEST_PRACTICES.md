# StreamableHTTP Best Practices Implementation

## Overview

This document explains how the OpenAPI Analysis MCP server follows the official TypeScript SDK best practices for StreamableHTTP transport, as documented at: https://github.com/modelcontextprotocol/typescript-sdk

## Architecture: Stateless Mode with McpServer (Recommended)

### Why Stateless with McpServer?

According to the SDK documentation and examples:

1. **Stateless Mode**: Create a new transport for each request to prevent request ID collisions
2. **McpServer Class**: Use the high-level `McpServer` class instead of low-level `Server` for simpler API
3. **Per-Request Server Instances**: Create a fresh server instance for each request to avoid connection conflicts

> The low-level `Server` class can only be connected to ONE transport at a time. Calling `server.connect(transport)` multiple times disconnects previous transports. The `McpServer` pattern with fresh instances per request solves this.

### Implementation

Our server follows the **SDK recommended stateless pattern**:

```typescript
// Create a factory function that builds a server instance
function createMcpServerInstance(documentStore, analyzer) {
  const server = new McpServer({
    name: 'openapi-analysis-mcp',
    version: '0.1.0',
  });

  // Register tools using the simplified McpServer API
  server.registerTool(
    'get_document_info',
    {
      description: 'Get basic information about an OpenAPI document',
      inputSchema: {
        documentId: z.string().describe('The document ID'),
      },
    },
    async ({ documentId }) => {
      // Tool implementation
      return { content: [{ type: 'text', text: result }] };
    }
  );
  
  // Register more tools...
  
  return server;
}

// Request handler creates fresh server instance per request
fastify.all('/mcp', async (request, reply) => {
  // Prevent Fastify from sending automatic response
  reply.hijack();
  
  try {
    // Create new server instance for this request
    const server = createMcpServerInstance(documentStore, analyzer);
    
    // Create new transport for this request
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Stateless mode
      enableJsonResponse: true,
    });

    // Clean up when connection closes
    reply.raw.on('close', () => {
      transport.close();
      server.close();
    });

    // Connect and handle request
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
  } catch (error) {
    console.error('Error:', error);
    // Handle errors...
  }
});
```

### Key Benefits

1. **Multiple Concurrent Clients**: Each client gets its own server and transport instance
2. **No Connection Conflicts**: Fresh server instances prevent the "one transport per server" limitation
3. **No Request ID Collisions**: Each request has isolated state
4. **Automatic Cleanup**: Both transport and server are destroyed when connections close
5. **Simpler API**: `McpServer.registerTool()` is easier than low-level `setRequestHandler()`
6. **SDK Recommended**: Follows official examples from the MCP TypeScript SDK
7. **Production Ready**: Proven pattern from SDK's `simpleStatelessStreamableHttp.js` example

### Why `reply.hijack()` in Fastify?

Fastify normally sends responses automatically. The transport needs to write directly to the raw response stream, so we use `reply.hijack()` to:

- Prevent Fastify from interfering with the response
- Let the transport handle all HTTP response writing
- Maintain compatibility with the SDK's Express-based examples

## McpServer vs Low-Level Server

### McpServer (High-Level API) - RECOMMENDED ✅

```typescript
const server = new McpServer({ name: 'my-server', version: '1.0.0' });

// Simple tool registration with Zod schemas
server.registerTool(
  'tool_name',
  {
    description: 'Tool description',
    inputSchema: {
      param: z.string().describe('Parameter description'),
    },
  },
  async ({ param }) => {
    return { content: [{ type: 'text', text: result }] };
  }
);
```

**Benefits:**
- Cleaner, more intuitive API
- Built-in Zod schema support
- Automatic JSON schema generation
- Better TypeScript inference
- Recommended by SDK maintainers

### Low-Level Server (Advanced)

```typescript
const server = new Server({ name: 'my-server', version: '1.0.0' });

// Manual request handler setup
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  // Manual routing and validation
});
```

**Limitations:**
- More boilerplate code
- Manual request routing
- Can only connect to ONE transport at a time
- Requires careful session management

## Alternative: Session Management (Advanced)

The SDK supports stateful session management for advanced use cases. However, the **stateless pattern with fresh instances is recommended** unless you need:

- Long-lived stateful sessions across multiple requests
- Connection resumability with event replay
- Custom session lifecycle management
- Server-initiated notifications

**Note:** This server explicitly declares no support for logging subscriptions or async notifications via the capabilities:

```typescript
server.server.registerCapabilities({
  tools: { listChanged: false },
  prompts: { listChanged: false },
  resources: { listChanged: false },
  logging: {}, // No logging support (no subscriptions)
});
```

This prevents clients from attempting to establish notification channels, which are incompatible with the stateless StreamableHTTP transport.

See the SDK documentation for details on implementing session management.

## Transport Configuration

### Current Settings

- `sessionIdGenerator: undefined` - Clients manage their own sessions
- `enableJsonResponse: true` - Supports both SSE streaming and JSON-RPC responses

### Available Options

- `enableDnsRebindingProtection` - Enable for security (set to `true` for production)
- `allowedHosts` - List of allowed hostnames (e.g., `['127.0.0.1', 'localhost']`)
- `allowedOrigins` - CORS allowed origins for browser clients

## CORS Configuration

The server enables CORS for browser-based MCP clients:

```typescript
await fastify.register(cors, {
  origin: true,
  credentials: true,
});
```

For production, configure specific origins:

```typescript
await fastify.register(cors, {
  origin: ['https://your-domain.com'],
  exposedHeaders: ['Mcp-Session-Id'],
  allowedHeaders: ['Content-Type', 'mcp-session-id'],
  credentials: true,
});
```

## Error Handling

The server implements proper error handling for all MCP requests:

```typescript
fastify.all('/mcp', async (request, reply) => {
  reply.hijack(); // Let transport control the response
  
  try {
    const server = createMcpServerInstance(documentStore, analyzer);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    
    reply.raw.on('close', () => {
      transport.close();
      server.close();
    });
    
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
    
  } catch (error) {
    console.error('Error handling MCP request:', error);
    // Send error if headers not already sent
    if (!reply.raw.headersSent) {
      reply.raw.writeHead(500, { 'Content-Type': 'application/json' });
      reply.raw.end(JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal server error'
        },
        id: null
      }));
    }
  }
});
```

Note: Since we use `reply.hijack()`, we must use `reply.raw.writeHead()` and `reply.raw.end()` for error responses instead of Fastify's `reply.code().send()`.

## Testing Multiple Clients

The stateless architecture allows you to test with multiple clients simultaneously:

1. **MCP Inspector**: `npx @modelcontextprotocol/inspector` → Connect to `http://localhost:3001/mcp`
2. **VS Code Copilot**: Configure in `~/.vscode-server/data/User/mcp.json`
3. **Claude Desktop**: Configure in Claude's MCP settings
4. **Multiple Browsers**: Each browser window gets its own transport

All clients can connect and operate independently without interference.

## References

- [MCP TypeScript SDK Documentation](https://github.com/modelcontextprotocol/typescript-sdk)
- [StreamableHTTP Transport Spec](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports)
- [MCP Protocol Specification](https://spec.modelcontextprotocol.io/)
