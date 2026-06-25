# Quick Start Guide

## 🚀 Getting Started in 3 Steps

### Step 1: Start the Server

```bash
npm run dev
```

You'll see:
```
✅ HTTP API server listening on http://localhost:3002
✅ MCP server listening on http://localhost:3001
   Transport: StreamableHTTP (stateless mode)

Server ready! 🚀
MCP Tools: 25 total (13 base + 5 orchestrator + 5 batch + 2 oasdiff)
```

Keep this terminal open - the server is now running!

**Features:**
- StreamableHTTP transport with stateless pattern
- Concurrent connection support
- McpServer high-level API (SDK recommended)

### Step 2: Upload Your OpenAPI Document

In a **new terminal**, upload your API spec:

```bash
./tests/upload.sh path/to/your-openapi.yaml
```

You'll get a response like:
```json
{
  "success": true,
  "documentId": "550e8400-e29b-41d4-a716-446655440000",
  ...
}
```

**Save this `documentId`** - you'll need it for analysis!

### Step 3: Analyze with Your LLM

#### Option A: With GitHub Copilot (StreamableHTTP - Default)

**Start server with StreamableHTTP transport:**
```bash
npm run dev
```

Add to your MCP configuration:

```json
{
  "mcpServers": {
    "openapi-analysis": {
      "url": "http://localhost:3001/mcp",
      "transport": "streamable-http"
    }
  }
}
```

Benefits: Session persistence, automatic reconnection, event replay after disconnect.

Then ask Copilot:
```
@openapi-analysis Using document 550e8400-..., list all GET operations
```

#### Option B: With Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "openapi-analysis": {
      "url": "http://localhost:3001/mcp",
      "transport": "streamable-http"
    }
  }
}
```

Then chat with Claude:
```
I uploaded an OpenAPI document with ID 550e8400-...
What security schemes does it define?
```

## 🧪 Test Your Setup

```bash
# Option 1: Automated (starts server, runs tests, stops server)
npm run test:integration        # 28 tests — no orchestrator needed
npm run test:integration+orchestrator  # 50 tests — requires npm run start+orchestrator

# Option 2: Quick smoke test (upload API only)
./tests/test-upload.sh
```

This verifies the server is working correctly.

## 📝 Example Queries for Your LLM

Once configured, try asking:

1. **"Using document [ID], give me an overview of the API"**
   - Calls: `get_document_info`, `get_statistics`

2. **"List all POST operations in document [ID]"**
   - Calls: `list_operations` with method filter

3. **"Search for user-related operations in document [ID]"**
   - Calls: `search_operations` with query

4. **"What authentication methods are used in document [ID]?"**
   - Calls: `get_security_schemes`

5. **"Show me all data models in document [ID]"**
   - Calls: `get_schemas`

6. **"Validate the structure of document [ID]"**
   - Calls: `validate_structure`

## 🔧 Troubleshooting

### Server won't start
- Check if ports are in use: `lsof -i :3002` or `lsof -i :3001`
- Change ports: `UPLOAD_PORT=3002 MCP_PORT=3003 npm run dev`
- Verify transport: Check the startup message for "Transport: StreamableHTTP (stateless mode)"

### Upload fails
- Check file size (max 100MB)
- Verify file is valid JSON/YAML
- Try with the example: `./tests/upload.sh examples/petstore.yaml`

### MCP tools not showing up
- Verify absolute path in MCP config
- Restart your LLM client after config changes
- Check server logs for errors

### Document not found
- Documents are persisted to disk and survive server restarts
- If deleted manually, re-upload: `./tests/upload.sh your-file.yaml`

## 📚 Next Steps

- Read the full [README.md](../README.md) for detailed documentation
- Extend the analyzer in `src/analyzer.ts` with custom analysis
- Add more MCP tools in `src/index.ts`
- Integrate with your CI/CD pipeline

## 💡 Pro Tips

1. **Keep document IDs handy**: Save them in a file or note
2. **Use the test suite**: Run `npm run test:integration` to verify all MCP tools work correctly
3. **Check server logs**: Errors appear in the terminal where you ran `npm run dev`
4. **Multiple documents**: Upload as many as you need, they're cached separately
5. **Copilot CLI workflow**: 
   ```bash
   DOC_ID=$(./tests/upload.sh api.yaml | jq -r '.documentId')
   copilot "Using document $DOC_ID, analyze the security"
   ```
