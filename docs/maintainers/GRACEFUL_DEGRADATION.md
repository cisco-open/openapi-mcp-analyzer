# MCP OpenAPI Analyzer - Graceful Degradation with Spectify

This document explains the graceful degradation architecture implemented in MCP OpenAPI Analyzer for Spectify integration.

## What Changed

**Before (Fail-Fast):**
- MCP exits immediately if Spectify unavailable when `spectify.enabled: true`
- Tight coupling between services
- Complex startup choreography required

**After (Graceful Degradation):**
- MCP starts successfully with or without Spectify
- Spectify integration automatically enables/disables based on availability
- Auto-reconnection every 30 seconds
- Clear error messages when linting unavailable

## Configuration

```yaml
# config.yaml
spectify:
  enabled: true  # Enable Spectify integration
  baseUrl: 'http://localhost:3003'
  gracefulDegradation: true  # Don't fail-fast (recommended)
  retryInterval: 30000  # Auto-reconnect every 30 seconds (0 = disabled)
```

## Starting the Services

### Option 1: Automated Launch (Recommended)

```bash
npm run start+orchestrator
```

This script:
1. Checks if `spectifyd` is running
2. Starts `spectifyd` if needed
3. Waits for health check
4. Starts MCP (works either way)

### Option 2: Manual (Any Order)

```bash
# Terminal 1: Orchestrator daemon
cd ../spectify
npm install && npm run build
npm link --workspace=@cisco-open/linting-orchestrator
spectifyd

# Terminal 2: MCP (can start before or after spectifyd)
npm start
```

### Option 3: MCP Only (Degraded Mode)

```bash
npm start
# ⚠️  Spectify connection failed - linting features disabled
# MCP continues without Spectify integration
```

## Runtime Behavior

### When Spectify is Available

```
✅ Spectify integration enabled at http://localhost:3003
```

Lint tools are fully functional:
- `lint_document` - Submit lint jobs
- `get_lint_status` - Poll job status
- `get_lint_results` - Get lint results
- `list_rulesets` - List available rulesets
- `invalidate_lint_cache` - Invalidate cache

### When Spectify is Unavailable

```
⚠️  Spectify connection failed - linting features disabled
   MCP will continue without Spectify integration
```

Lint tools return clear errors:
```json
{
  "error": "ServiceUnavailable",
  "message": "Spectify linting service is currently unavailable",
  "details": "The Spectify service is not reachable. It may be down, overloaded, or not started."
}
```

Other MCP features work normally:
- Document upload ✅
- Document search ✅
- OpenAPI analysis ✅
- Schema extraction ✅
- Operation listing ✅

### Auto-Reconnection

MCP automatically retries Spectify connection every 30 seconds:

```
✅ Spectify connection restored
```

When connection is lost:
```
⚠️  Spectify connection lost
```

## Implementation Details

### SpectifyClient Availability Tracking

```typescript
// SpectifyClient now tracks availability
spectifyClient.isAvailable()  // true if enabled AND reachable
spectifyClient.setAvailable(bool)  // Update availability status
```

### Startup Flow

```typescript
// index.ts
if (config.spectify.enabled) {
  try {
    const health = await spectifyClient.healthCheck();
    spectifyClient.setAvailable(health.available);
    
    if (health.available) {
      logger.info('✅ Spectify integration enabled');
    } else {
      logger.warn('⚠️  Spectify service unhealthy - linting features disabled');
    }
  } catch (error) {
    spectifyClient.setAvailable(false);
    logger.warn('⚠️  Spectify connection failed - linting features disabled');
  }
  
  // Auto-reconnect every 30 seconds
  setInterval(async () => {
    const health = await spectifyClient!.healthCheck();
    spectifyClient!.setAvailable(health.available);
  }, config.spectify.retryInterval);
}
```

### Tool Availability Checks

```typescript
// mcp-streamable-server.ts
async ({ documentId, ...args }) => {
  // Check availability before processing
  if (!spectifyClient!.isAvailable()) {
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          error: 'ServiceUnavailable',
          message: 'Spectify linting service is currently unavailable'
        })
      }],
      isError: true,
    };
  }
  
  // Process request...
}
```

## Benefits

1. **Resilience**: MCP stays responsive even if Spectify crashes or overloads
2. **Flexibility**: Deploy MCP without Spectify, add it later
3. **Clear UX**: Users get clear error messages about service availability
4. **Zero Downtime**: Upgrade/restart Spectify without affecting MCP
5. **Auto-Recovery**: Connection automatically restores when Spectify recovers

## Monitoring

### Health Check Endpoint

```bash
curl http://localhost:3002/health
```

Returns Spectify availability:
```json
{
  "status": "healthy",
  "uptime": 12345,
  "spectify": {
    "enabled": true,
    "available": true,
    "lastCheck": "2024-12-18T10:00:00Z"
  }
}
```

### Logs

```
INFO  Checking Spectify availability (graceful degradation mode)...
INFO  ✅ Spectify integration enabled at http://localhost:3003
DEBUG Spectify auto-reconnect enabled (retry every 30000ms)
```

Or when unavailable:
```
INFO  Checking Spectify availability (graceful degradation mode)...
WARN  ⚠️  Spectify connection failed - linting features disabled
WARN     Error: connect ECONNREFUSED 127.0.0.1:3003
WARN     MCP will continue without Spectify integration
INFO     To enable Spectify: cd spectify && npm start
```

## Migration Guide

If you have existing deployments with fail-fast behavior:

1. **Update code**: Pull latest changes with graceful degradation
2. **Update config**: Add `gracefulDegradation: true` and `retryInterval: 30000`
3. **Update deployment**: Remove hard service dependencies
4. **Test degraded mode**: Start MCP without Spectify
5. **Test auto-reconnect**: Start MCP, then start Spectify

## See Also

- **[ORCHESTRATOR_MCP_INTEGRATION_ARCHITECTURE.md](./ORCHESTRATOR_MCP_INTEGRATION_ARCHITECTURE.md)** - Complete architecture guide
- **[config.yaml](../config.yaml)** - Configuration file
- **[scripts/start-with-orchestrator.sh](../scripts/start-with-orchestrator.sh)** - Automated launch script

---

**Last Updated:** December 2024  
**Status:** Production Ready
