# Linting Orchestrator + MCP OpenAPI Analyzer Integration Architecture

## Overview

This document describes the integration architecture between **linting orchestrator** (OpenAPI linting service) and **MCP OpenAPI Analyzer** (document management and analysis service).

**Key Principle**: **Independent services with graceful degradation**

## Architecture Principles

### 1. Service Independence

- **linting orchestrator**: Standalone linting service (port 3003)
  - Simple `npm start` to launch
  - No knowledge of MCP
  - No orchestration logic
  - Just provides HTTP API for linting

- **MCP OpenAPI Analyzer**: Document management service (port 3002)
  - Knows about linting orchestrator dependency
  - Handles linting orchestrator integration
  - Owns orchestration logic
  - Can run with or without the linting orchestrator

### 2. Resilience Through Decoupling

**Problem**: If MCP spawns linting orchestrator as a child process:
- the orchestrator's heavy CPU/memory usage affects MCP responsiveness
- linting orchestrator crash can destabilize MCP
- Tight coupling makes independent scaling difficult
- MCP can't stay responsive during linting orchestrator overload

**Solution**: Run as independent processes with graceful degradation:
- ✅ MCP stays responsive even if linting orchestrator crashes
- ✅ linting orchestrator can be restarted without affecting MCP
- ✅ linting orchestrator overload doesn't impact MCP operations
- ✅ Clear separation of concerns
- ✅ Independent scaling and monitoring

### 3. Graceful Degradation

MCP should **not** fail-fast when linting orchestrator is unavailable. Instead:

```typescript
// RECOMMENDED: Graceful degradation
if (config.orchestrator.enabled) {
  const health = await orchestratorClient.healthCheck();
  if (!health.available) {
    logger.warn('⚠️  linting orchestrator unavailable - linting features disabled');
    orchestratorAvailable = false;  // Runtime flag
  } else {
    logger.info('✅ linting orchestrator integration enabled');
    orchestratorAvailable = true;
  }
}

// Later, in lint endpoint
app.post('/lint', async (req, res) => {
  if (!orchestratorAvailable) {
    return res.status(503).json({
      error: 'linting orchestrator service unavailable',
      message: 'Linting features temporarily disabled'
    });
  }
  // Submit to linting orchestrator...
});
```

**Benefits:**
- MCP can start without the linting orchestrator
- MCP continues running if linting orchestrator crashes
- Clear error messages to users
- Automatic reconnection when linting orchestrator recovers

### 4. Who Owns What?

| Responsibility | Owner | Why |
|---|---|---|
| Document Upload | MCP | Core MCP feature |
| Document Storage | MCP | Manages datastore |
| Document Parsing | MCP | OpenAPI parsing logic |
| Document Querying | MCP | MCP tools use this |
| Lint Orchestration | linting orchestrator | Core linting orchestrator feature |
| Ruleset Management | linting orchestrator | linting orchestrator owns rulesets |
| Worker Pool | linting orchestrator | linting orchestrator internal |
| **Startup Logic** | **MCP** | MCP declares the dependency |
| **Lifecycle Management** | **MCP** | MCP owns integration config |
| **Error Handling** | **MCP** | MCP handles linting orchestrator unavailability |

## Integration Patterns

### Pattern 1: MCP Launch Script (Recommended for Development)

```bash
#!/bin/bash
# mcp-openapi-analysis/scripts/start-with-orchestrator.sh

# Check if orchestrator integration is configured
if [ "$ORCHESTRATOR_ENABLED" != "true" ]; then
  echo "Starting MCP without orchestrator..."
  npm start
  exit 0
fi

# Check if spectifyd already running
if curl -s http://localhost:3003/health > /dev/null 2>&1; then
  echo "✅ linting orchestrator already running"
else
  echo "Starting linting orchestrator..."
  ORCHESTRATOR_PATH="${ORCHESTRATOR_PATH:-../linting-orchestrator}"
  
  if [ ! -d "$ORCHESTRATOR_PATH" ]; then
    echo "⚠️  linting orchestrator not found at $ORCHESTRATOR_PATH"
    echo "   MCP will start without the linting orchestrator (degraded mode)"
  else
    cd "$ORCHESTRATOR_PATH"
    npm run start+orchestrator > /tmp/spectifyd.log 2>&1 &
    ORCHESTRATOR_PID=$!
    
    # Wait up to 30 seconds for health check
    for i in {1..30}; do
      if curl -s http://localhost:3003/health > /dev/null 2>&1; then
        echo "✅ linting orchestrator ready (PID: $ORCHESTRATOR_PID)"
        break
      fi
      if [ $i -eq 30 ]; then
        echo "⚠️  linting orchestrator startup timeout - MCP will run degraded"
      fi
      sleep 1
    done
    
    cd - > /dev/null
  fi
fi

# Start MCP (connects to linting orchestrator or runs degraded)
echo "Starting MCP..."
npm start
```

**Usage:**
```bash
cd mcp-openapi-analysis
export ORCHESTRATOR_ENABLED=true
export ORCHESTRATOR_PATH=../linting-orchestrator
npm run start+orchestrator
```

### Pattern 2: Process Manager (Recommended for Production)

#### Using pm2:

```javascript
// ecosystem.config.js (in mcp-openapi-analysis repo)
module.exports = {
  apps: [
    {
      name: 'linting-orchestrator',
      script: 'build/index.js',
      cwd: '/opt/linting-orchestrator',
      instances: 1,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        DOCUMENT_STORE_TYPE: 'mcp',
        DOCUMENT_STORE_DIR: '/opt/mcp-openapi-analysis/datastore/documents'
      }
    },
    {
      name: 'mcp-openapi-analysis',
      script: 'npm',
      args: 'start',
      cwd: '/opt/mcp-openapi-analysis',
      wait_ready: true,
      env: {
        NODE_ENV: 'production',
        ORCHESTRATOR_ENABLED: 'true',
        ORCHESTRATOR_BASE_URL: 'http://localhost:3003'
      }
    }
  ]
};
```

```bash
# Start both services
pm2 start ecosystem.config.js

# Restart linting orchestrator without affecting MCP
pm2 restart linting-orchestrator

# Monitor
pm2 status
pm2 logs
```

#### Using systemd:

```ini
# /etc/systemd/system/linting-orchestrator.service
[Unit]
Description=linting orchestrator OpenAPI Linting Service
After=network.target

[Service]
Type=simple
User=linting-orchestrator
WorkingDirectory=/opt/linting-orchestrator
ExecStart=/usr/bin/node build/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production
Environment=DOCUMENT_STORE_TYPE=mcp

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/mcp-openapi-analysis.service
[Unit]
Description=MCP OpenAPI Analysis Service
After=network.target
# Note: No Requires=linting-orchestrator.service (graceful degradation)

[Service]
Type=simple
User=mcp
WorkingDirectory=/opt/mcp-openapi-analysis
ExecStart=/usr/bin/npm start
Restart=always
Environment=NODE_ENV=production
Environment=ORCHESTRATOR_ENABLED=true

[Install]
WantedBy=multi-user.target
```

```bash
# Start both (order doesn't matter due to graceful degradation)
sudo systemctl start linting-orchestrator
sudo systemctl start mcp-openapi-analysis

# Or start MCP only (runs degraded)
sudo systemctl start mcp-openapi-analysis
```

### Pattern 3: Docker Compose

```yaml
version: '3.8'

services:
  linting-orchestrator:
    image: linting-orchestrator:latest
    container_name: linting-orchestrator
    ports:
      - "3003:3003"
    environment:
      - NODE_ENV=production
      - DOCUMENT_STORE_TYPE=mcp
      - DOCUMENT_STORE_DIR=/shared/documents
    volumes:
      - shared-documents:/shared/documents
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3003/health"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 20s
    restart: unless-stopped

  mcp-openapi-analysis:
    image: mcp-openapi-analysis:latest
    container_name: mcp
    ports:
      - "3002:3002"
    environment:
      - NODE_ENV=production
      - ORCHESTRATOR_ENABLED=true
      - ORCHESTRATOR_BASE_URL=http://linting-orchestrator:3003
    volumes:
      - shared-documents:/app/datastore/documents
    # Note: No depends_on required (graceful degradation)
    # But you CAN add it for startup order preference:
    depends_on:
      linting-orchestrator:
        condition: service_healthy
        # If linting orchestrator fails health check, MCP still starts (degraded)
    restart: unless-stopped

volumes:
  shared-documents:
```

**Start order doesn't matter:**
```bash
# Both work fine
docker-compose up linting-orchestrator mcp-openapi-analysis
docker-compose up mcp-openapi-analysis linting-orchestrator

# Or MCP only (degraded mode)
docker-compose up mcp-openapi-analysis
```

### Pattern 4: Kubernetes

```yaml
apiVersion: v1
kind: Service
metadata:
  name: linting-orchestrator
spec:
  selector:
    app: linting-orchestrator
  ports:
  - port: 3003
    targetPort: 3003
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: linting-orchestrator
spec:
  replicas: 2
  selector:
    matchLabels:
      app: linting-orchestrator
  template:
    metadata:
      labels:
        app: linting-orchestrator
    spec:
      containers:
      - name: linting-orchestrator
        image: linting-orchestrator:latest
        ports:
        - containerPort: 3003
        env:
        - name: NODE_ENV
          value: "production"
        - name: DOCUMENT_STORE_TYPE
          value: "mcp"
        livenessProbe:
          httpGet:
            path: /health
            port: 3003
          initialDelaySeconds: 15
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health
            port: 3003
          initialDelaySeconds: 5
          periodSeconds: 5
        resources:
          requests:
            cpu: "500m"
            memory: "512Mi"
          limits:
            cpu: "2000m"
            memory: "2Gi"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mcp-openapi-analysis
spec:
  replicas: 2
  selector:
    matchLabels:
      app: mcp
  template:
    metadata:
      labels:
        app: mcp
    spec:
      containers:
      - name: mcp
        image: mcp-openapi-analysis:latest
        ports:
        - containerPort: 3002
        env:
        - name: NODE_ENV
          value: "production"
        - name: ORCHESTRATOR_ENABLED
          value: "true"
        - name: ORCHESTRATOR_BASE_URL
          value: "http://linting-orchestrator:3003"
        livenessProbe:
          httpGet:
            path: /health
            port: 3002
          initialDelaySeconds: 15
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health
            port: 3002
          initialDelaySeconds: 5
          periodSeconds: 5
        resources:
          requests:
            cpu: "200m"
            memory: "256Mi"
          limits:
            cpu: "1000m"
            memory: "512Mi"
```

**No initContainers needed** due to graceful degradation. If linting orchestrator pods are not ready, MCP runs degraded.

## MCP Configuration

```yaml
# mcp-openapi-analysis/config.yaml
linting-orchestrator:
  enabled: true  # Enable linting orchestrator integration
  baseUrl: http://localhost:3003
  healthCheckTimeout: 5000
  retryInterval: 30000  # Retry connection every 30 seconds
  gracefulDegradation: true  # Don't fail-fast (recommended)
```

## MCP Implementation (Recommended)

```typescript
// mcp-openapi-analysis/src/index.ts

let orchestratorAvailable = false;
let orchestratorClient: OrchestratorClient | null = null;

async function initializeOrchestrator() {
  if (!config.orchestrator.enabled) {
    logger.info('linting orchestrator integration disabled');
    return;
  }

  orchestratorClient = new OrchestratorClient(config.orchestrator.baseUrl);

  // Try to connect
  try {
    const health = await orchestratorClient.healthCheck({ 
      timeout: config.orchestrator.healthCheckTimeout 
    });
    
    if (health.available) {
      orchestratorAvailable = true;
      logger.info('✅ linting orchestrator integration enabled');
    } else {
      orchestratorAvailable = false;
      logger.warn('⚠️  linting orchestrator service unhealthy - linting features disabled');
    }
  } catch (error) {
    orchestratorAvailable = false;
    logger.warn('⚠️  linting orchestrator connection failed - linting features disabled', {
      error: error instanceof Error ? error.message : String(error)
    });
  }

  // Retry connection periodically
  if (config.orchestrator.retryInterval > 0) {
    setInterval(async () => {
      try {
        const wasAvailable = orchestratorAvailable;
        const health = await orchestratorClient!.healthCheck({ timeout: 5000 });
        orchestratorAvailable = health.available;

        if (orchestratorAvailable && !wasAvailable) {
          logger.info('✅ linting orchestrator connection restored');
        } else if (!orchestratorAvailable && wasAvailable) {
          logger.warn('⚠️  linting orchestrator connection lost');
        }
      } catch (error) {
        if (orchestratorAvailable) {
          orchestratorAvailable = false;
          logger.warn('⚠️  linting orchestrator connection lost');
        }
      }
    }, config.orchestrator.retryInterval);
  }
}

// During startup
async function startServer() {
  // Start MCP server first (doesn't depend on linting orchestrator)
  const server = fastify();
  
  // Register routes, MCP tools, etc.
  registerRoutes(server);
  
  await server.listen({ port: 3002, host: '0.0.0.0' });
  logger.info('✅ MCP server listening on port 3002');
  
  // Try to connect to linting orchestrator (non-blocking)
  await initializeOrchestrator();
  
  logger.info('🚀 MCP OpenAPI Analyzer ready');
}

// Lint endpoint with graceful degradation
server.post('/lint', async (request, reply) => {
  if (!orchestratorAvailable || !orchestratorClient) {
    return reply.status(503).send({
      error: 'ServiceUnavailable',
      message: 'linting orchestrator linting service is currently unavailable',
      details: 'Linting features are temporarily disabled'
    });
  }

  try {
    const result = await orchestratorClient.submitLintJob(request.body);
    return reply.send(result);
  } catch (error) {
    // If linting orchestrator fails, mark as unavailable
    orchestratorAvailable = false;
    throw error;
  }
});
```

## linting orchestrator Implementation (Keep Simple)

```typescript
// linting-orchestrator/src/index.ts

async function startServer() {
  const server = fastify();
  
  // Register routes
  registerRoutes(server);
  
  await server.listen({ port: 3003, host: '0.0.0.0' });
  logger.info('✅ linting orchestrator listening on port 3003');
}

startServer().catch((error) => {
  logger.error('Failed to start server', error);
  process.exit(1);
});
```

**That's it!** No orchestration logic, no companion mode handling, just a simple service.

## Deployment Scenarios

### Scenario 1: Development (Both Services)

```bash
# Terminal 1: linting orchestrator
cd linting-orchestrator
npm start

# Terminal 2: MCP
cd mcp-openapi-analysis
npm start
```

Or use MCP's launch script:
```bash
cd mcp-openapi-analysis
npm run start+orchestrator
```

### Scenario 2: Development (MCP Only, Degraded)

```bash
# Just start MCP
cd mcp-openapi-analysis
export ORCHESTRATOR_ENABLED=false
npm start

# Or with the linting orchestrator enabled but unavailable
export ORCHESTRATOR_ENABLED=true
npm start
# ⚠️  linting orchestrator connection failed - linting features disabled
```

### Scenario 3: Production (Both Services)

Use process manager (pm2/systemd) or container orchestration (Docker/K8s) as shown above.

### Scenario 4: Production (MCP Only)

```yaml
# config.yaml
linting-orchestrator:
  enabled: false
```

MCP runs without linting features.

## Monitoring & Operations

### Health Checks

**linting orchestrator:**
```bash
curl http://localhost:3003/health
# {"status": "healthy", "uptime": 12345, "version": "1.0.0"}
```

**MCP:**
```bash
curl http://localhost:3002/health
# {
#   "status": "healthy",
#   "uptime": 12345,
#   "linting-orchestrator": {
#     "enabled": true,
#     "available": true,
#     "lastCheck": "2024-12-18T10:00:00Z"
#   }
# }
```

### Restart Operations

```bash
# Restart linting orchestrator (MCP unaffected)
pm2 restart linting-orchestrator

# Restart MCP (linting orchestrator unaffected)
pm2 restart mcp-openapi-analysis

# Restart both
pm2 restart all
```

### Scaling

**Scale linting orchestrator independently:**
```bash
# Docker
docker-compose up -d --scale linting-orchestrator=3

# Kubernetes
kubectl scale deployment linting-orchestrator --replicas=3

# Add load balancer in front of linting orchestrator
```

**Scale MCP independently:**
```bash
kubectl scale deployment mcp-openapi-analysis --replicas=3
```

## Troubleshooting

### MCP starts but linting orchestrator unavailable

**Symptom:**
```
⚠️  linting orchestrator connection failed - linting features disabled
```

**Check:**
1. Is linting orchestrator running? `curl http://localhost:3003/health`
2. Is the URL correct? Check `ORCHESTRATOR_BASE_URL`
3. Network connectivity between services?

**Impact:** MCP works normally, linting returns 503

### linting orchestrator crashes

**Impact:** MCP continues running, linting requests return 503

**Resolution:**
1. linting orchestrator auto-restarts (if using pm2/systemd/Docker)
2. MCP auto-reconnects within 30 seconds
3. No manual intervention needed

### Both services crash

**Resolution:**
1. Process manager restarts both
2. Startup order doesn't matter (graceful degradation)

## Migration from Fail-Fast Behavior

If your MCP currently uses fail-fast (exits when linting orchestrator unavailable):

### Step 1: Update MCP Code

Replace:
```typescript
if (!health.available) {
  process.exit(1);  // ❌ Old: fail-fast
}
```

With:
```typescript
if (!health.available) {
  orchestratorAvailable = false;  // ✅ New: graceful
  logger.warn('⚠️  linting orchestrator unavailable');
}
```

### Step 2: Update Configuration

Add graceful degradation config:
```yaml
linting-orchestrator:
  enabled: true
  gracefulDegradation: true  # New option
  retryInterval: 30000
```

### Step 3: Update Deployment

Remove hard dependencies:
- Docker: Remove required `depends_on` (make it optional)
- K8s: Remove `initContainers`
- systemd: Remove `Requires=` (keep `After=` for preferred order)

### Step 4: Test Degraded Mode

```bash
# Start MCP without the linting orchestrator
cd mcp-openapi-analysis
npm start

# Verify MCP works (except linting)
curl http://localhost:3002/health
curl http://localhost:3002/documents

# Verify linting returns 503
curl http://localhost:3002/lint
# {"error": "ServiceUnavailable", ...}
```

## Summary

**Architecture Decision Records:**

1. ✅ **linting orchestrator is simple** - No orchestration logic, just `npm start`
2. ✅ **MCP owns integration** - MCP handles linting orchestrator lifecycle
3. ✅ **Graceful degradation** - MCP works without the linting orchestrator
4. ✅ **Independent processes** - No child process coupling
5. ✅ **Automatic reconnection** - MCP retries linting orchestrator periodically
6. ✅ **Clear error messages** - Users know when linting unavailable

**For Developers:**
- Start both services in any order
- Use MCP's launch script for convenience
- linting orchestrator crashes don't affect MCP

**For Operations:**
- Use process manager or orchestration platform
- Monitor both services independently
- Scale independently based on load
- No complex startup choreography needed

---

**Document Version:** 1.0  
**Last Updated:** December 2024  
**Maintained By:** DevX API Team
