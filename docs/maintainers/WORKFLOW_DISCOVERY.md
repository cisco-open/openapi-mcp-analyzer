# Workflow Discovery: Teaching AI Agents the Two-Step Process

## The Challenge

This MCP server has a unique architecture that requires a **two-step workflow**:

1. **Upload** an OpenAPI document via HTTP API (port 3002)
2. **Analyze** the document using MCP tools with the returned documentId (port 3001)

### The Problem

AI agents (like GitHub Copilot, Claude, etc.) connect to the MCP server and see available tools like `get_document_info`, `list_operations`, etc. However, they don't automatically know that:

- Documents must be uploaded **first** via a separate HTTP endpoint
- They need to obtain a `documentId` from the upload response
- The upload API runs on a **different port** (3002) than the MCP server (3001)

**Without guidance, agents will:**
1. Try to call tools immediately
2. Get "Document not found" errors
3. Not understand the upload prerequisite

This is a **workflow discoverability problem** - how do we teach agents about the multi-step process?

## Solution Options Considered

### Option 1: Rely on Documentation Only ❌

**Approach:** Document the workflow in README.md and assume users will configure their agents correctly.

**Problems:**
- Agents don't read external documentation
- Users might not pass instructions to their agents
- No programmatic discovery mechanism

**Verdict:** Not sufficient alone.

### Option 2: MCP Prompts Feature

**Approach:** Use the MCP `prompts` feature to provide workflow instructions.

```typescript
server.registerPrompt('upload-workflow', { 
  description: 'Instructions for uploading documents'
}, async () => { /* return instructions */ });
```

**Pros:**
- ✅ Built-in MCP feature
- ✅ Discoverable via `prompts/list`
- ✅ Can be retrieved via `prompts/get`

**Cons:**
- ❌ Prompts are less well-known than tools
- ❌ Agents don't routinely check `prompts/list`
- ❌ Typically used for templating, not workflow instructions
- ❌ May be overlooked

**Verdict:** Useful as a **supplementary** mechanism, not primary.

### Option 3: Enhanced Tool Descriptions

**Approach:** Add notes to every tool description mentioning the upload requirement.

```typescript
description: 'Get document info. NOTE: Documents must first be uploaded to http://localhost:3002/upload'
```

**Pros:**
- ✅ Visible when agents scan tools
- ✅ Provides a hint about requirements
- ✅ Zero additional complexity

**Cons:**
- ❌ Passive - only helpful if agent reads carefully
- ❌ Doesn't provide complete instructions
- ❌ May be ignored

**Verdict:** Good as a **fallback** mechanism.

### Option 4: Dedicated Discovery Tool ✅ **SELECTED**

**Approach:** Create a tool specifically for workflow instructions that agents are likely to call.

```typescript
server.registerTool('get_upload_instructions', {
  description: '⚠️ IMPORTANT: Call this FIRST to learn how to upload OpenAPI documents...'
}, async () => { /* return full instructions */ });
```

**Pros:**
- ✅ **Tools are the primary interface** agents understand
- ✅ Listed in `tools/list` which agents always check
- ✅ Can be made **attention-grabbing** with emoji and "IMPORTANT" text
- ✅ Can be positioned **first** in the tool list
- ✅ **No parameters required** - zero friction to call
- ✅ Returns complete, detailed instructions
- ✅ Natural for agents to discover and use

**Cons:**
- ⚠️ Uses one "tool slot" for documentation (acceptable tradeoff)

**Verdict:** **Best solution** - aligns with how agents naturally interact with MCP servers.

## Our Implementation: Triple-Layered Approach

We implemented **all three mechanisms** for maximum discoverability:

### Layer 1: Discovery Tool (Primary) 🎯

```typescript
server.registerTool(
  'get_upload_instructions',
  {
    description: '⚠️ IMPORTANT: Call this FIRST to learn how to upload OpenAPI documents before using other analysis tools. Returns complete workflow instructions.',
    inputSchema: {},
  },
  async () => {
    return {
      content: [{ type: 'text', text: getUploadInstructions() }],
    };
  }
);
```

**Why this works:**
- **Listed FIRST** in tools - agents scan sequentially
- **Emoji ⚠️** catches attention
- **"IMPORTANT: Call this FIRST"** - explicit instruction
- **No parameters** - can be called immediately
- Returns **full workflow** with curl examples, ports, and tool list

**Example agent interaction:**
```
Agent: calls tools/list
Server: returns ['get_upload_instructions', 'get_document_info', ...]
Agent: sees "IMPORTANT: Call this FIRST"
Agent: calls get_upload_instructions
Server: returns complete workflow guide
Agent: follows instructions, uploads document, gets documentId
Agent: calls get_document_info with documentId ✅
```

### Layer 2: Enhanced Tool Descriptions (Fallback)

All 7 analysis tools include hints:

```typescript
description: 'Get basic information about an uploaded OpenAPI document (title, version, description, servers). NOTE: Documents must first be uploaded via HTTP POST to the upload API to obtain a documentId.'

description: 'List all API operations from an OpenAPI document with details (path, method, summary, parameters, etc.). Requires a documentId from a previously uploaded document.'
```

**Why this helps:**
- If agent skips the discovery tool, descriptions provide hints
- Error messages are clear: "Document {id} not found"
- Reinforces the upload requirement

### Layer 3: MCP Prompt (Supplementary)

```typescript
server.registerPrompt(
  'upload-workflow',
  { description: 'Instructions for uploading and analyzing OpenAPI documents' },
  async () => { /* return same instructions as tool */ }
);
```

**Why we included this:**
- Some advanced agents might check prompts
- Follows MCP best practices
- Costs nothing to include
- Shares same instruction generator function

## Results & Effectiveness

### Discoverability Score: ⭐⭐⭐⭐⭐

**High probability of discovery:**
1. ✅ Tool appears **first** in tools/list
2. ✅ Description starts with ⚠️ emoji
3. ✅ Says "IMPORTANT: Call this FIRST"
4. ✅ No parameters - zero friction
5. ✅ All other tools mention upload requirement

**Testing:**
```bash
# Agent will see this first
curl -X POST http://localhost:3001/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[0]'

{
  "name": "get_upload_instructions",
  "description": "⚠️ IMPORTANT: Call this FIRST to learn how to upload OpenAPI documents..."
}

# Calling it returns full instructions
curl -X POST http://localhost:3001/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_upload_instructions","arguments":{}}}' \
  | jq -r '.result.content[0].text'

📋 OpenAPI Analysis Workflow
[...complete instructions...]
```

### Why This Approach is Great

#### 1. **Aligns with Agent Behavior**
- Agents are **trained to use tools**
- They **always call** `tools/list` when connecting
- Discovery tool appears naturally in their workflow

#### 2. **Progressive Disclosure**
- Agents see hint immediately (tool description)
- Can get full details by calling the tool
- Not overwhelming - information when needed

#### 3. **Zero Configuration Required**
- Works automatically with any MCP client
- No special agent configuration needed
- No external documentation dependencies

#### 4. **Fail-Safe Design**
- Three layers of hints (tool, descriptions, prompt)
- If one is missed, others provide guidance
- Error messages are clear and actionable

#### 5. **Self-Documenting**
- Instructions include **curl examples**
- Lists all available tools
- Shows exact ports and URLs
- Explains the complete workflow

#### 6. **Maintainable**
- Single source of truth: `getUploadInstructions()` function
- Reused by tool, prompt, and documentation
- Easy to update workflow steps

## Real-World Usage Patterns

### Pattern 1: Ideal Flow ✅
```
1. Agent connects to MCP server
2. Agent calls tools/list
3. Agent sees get_upload_instructions as first tool
4. Agent reads "IMPORTANT: Call this FIRST"
5. Agent calls get_upload_instructions
6. Agent receives workflow instructions
7. Agent instructs user to upload document
8. User uploads, provides documentId
9. Agent uses documentId with analysis tools
```

### Pattern 2: Skip & Learn
```
1. Agent skips get_upload_instructions
2. Agent tries to call get_document_info
3. Gets error: "Document not found"
4. Reads tool description: "Requires documentId from uploaded document"
5. Realizes upload is needed
6. Calls get_upload_instructions for details
7. Proceeds with correct workflow
```

### Pattern 3: Documentation-Driven
```
1. User reads README
2. User uploads document first
3. User provides documentId to agent
4. Agent uses tools successfully
5. Never needs to call get_upload_instructions
```

All patterns work! The system is resilient to different discovery paths.

## Key Takeaways

1. **Tools beat prompts** for workflow discovery - agents naturally check tools
2. **Position matters** - put discovery tool first in the list
3. **Be explicit** - use "IMPORTANT" and emoji to grab attention
4. **Make it easy** - no parameters, instant results
5. **Layer your hints** - tool + descriptions + prompt for redundancy
6. **Test the agent perspective** - think about what tools/list returns

## Recommendations for Other MCP Servers

If your MCP server requires a multi-step workflow or setup:

1. ✅ **Create a discovery tool** like `get_setup_instructions`
2. ✅ **Register it first** so it appears at the top
3. ✅ **Use attention-grabbing language** ("IMPORTANT", "PREREQUISITE", etc.)
4. ✅ **Require no parameters** - make it trivial to call
5. ✅ **Return complete instructions** with examples
6. ✅ **Add hints to other tool descriptions** as fallback
7. ✅ **Consider a prompt too** for agents that check them

This pattern solves the workflow discovery problem elegantly and aligns with how AI agents naturally explore MCP servers.

## References

- [MCP Protocol Specification](https://spec.modelcontextprotocol.io/)
- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [Tool Registration Best Practices](./STREAMABLE_HTTP_BEST_PRACTICES.md)
