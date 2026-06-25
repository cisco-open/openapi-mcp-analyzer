# Tools

Utility scripts for MCP contract management and release automation.

## Overview

These tools help manage the MCP server contract lifecycle:
- **create-dump.js** - Generate contract dump for current version
- **create-changelog.js** - Generate changelog between versions
- **create-release.js** - Complete release workflow (dump + changelog)
- **generate-minor-changelogs.js** - Batch generate changelogs for all minor versions

## Prerequisites

### mcpcontract CLI

All scripts require the `mcpcontract` CLI tool to be installed:

```bash
# Install from npm (recommended)
npm install -g @cisco-developer/mcpcontract

# Or install from source
# Install the mcpcontract CLI tool (see project documentation)
cd mcp-contract
npm install
npm install -g .
```

Verify installation:
```bash
mcpcontract --version
```

### Running MCP Server

The dump and release scripts require the MCP server to be running:

```bash
# Start the server
npm start

# Or in development mode
npm run dev
```

Server must be accessible at:
- **MCP endpoint**: http://localhost:3001/mcp
- **Health endpoint**: http://localhost:3001/health

## Scripts

### create-dump.js

Generates an MCP contract dump for the current version (from package.json).

**Usage:**
```bash
npm run dump
```

**What it does:**
1. Reads version from package.json (e.g., `0.5.0`)
2. Connects to running MCP server at http://localhost:3001/mcp
3. Generates YAML contract dump
4. Saves to `dumps/contract-0.5.0.yaml`

**Requirements:**
- MCP server must be running on port 3001
- mcpcontract CLI installed

**Output:**
```
dumps/contract-0.5.0.yaml    # Complete MCP contract dump
```

---

### create-changelog.js

Generates a changelog between two contract dump versions using mcpcontract's 3-step analysis workflow.

**Usage:**
```bash
# Auto-detect latest two versions
npm run changelog

# Compare specific versions
npm run changelog -- --from 0.4.1
npm run changelog -- --from 0.4.1 --to 0.5.0

# Use compact format
npm run changelog -- --format compact

# Show help
npm run changelog -- --help
```

**What it does:**
1. Finds contract dumps in `dumps/` directory
2. Runs 3-step mcpcontract analysis:
   - `mcpcontract diff` - Structural comparison
   - `mcpcontract breaking` - Breaking change analysis
   - `mcpcontract changelog` - Generates formatted changelog
3. Saves to `changelogs/changelog-v0.4.1-to-v0.5.0.md`

**Requirements:**
- Contract dumps must exist for both versions
- Use `npm run dump` to create current version dump first

**Output:**
```
changelogs/changelog-v0.4.1-to-v0.5.0.md    # Version comparison changelog
```

**Format options:**
- `release` (default): Detailed changelog with examples and migration guide
- `compact`: Condensed format with just the changes

---

### create-release.js

**⭐ Recommended for releases**

Integrated workflow that generates BOTH contract dump AND changelog in one command.

**Usage:**
```bash
# Complete release workflow
npm run release

# With compact changelog format
npm run release -- --format compact

# Use different port (if server not on 3001)
npm run release -- --port 3002

# Show help
npm run release -- --help
```

**What it does:**
1. ✅ Checks mcpcontract CLI is installed
2. ✅ Verifies MCP server is running (http://localhost:3001/health)
3. 📦 Generates contract dump for current version
4. 📝 Generates changelog from previous to current version
5. 📋 Shows complete commit checklist

**Requirements:**
- MCP server must be running
- mcpcontract CLI installed

**Output:**
```
dumps/contract-0.5.0.yaml                       # Contract dump
changelogs/changelog-v0.4.1-to-v0.5.0.md       # Changelog
```

**Example output:**
```
🚀 MCP Contract Release Artifacts Generator

Current version: 0.5.0

Step 1/2: Generating contract dump...
─────────────────────────────────────
✅ Contract dump generated: dumps/contract-0.5.0.yaml

Step 2/2: Generating changelog...
─────────────────────────────────────
✅ Changelog generated: changelogs/changelog-v0.4.1-to-v0.5.0.md

✅ Release artifacts generation complete!

Next steps:
  1. Review the generated files
  2. Commit to git:
     git add dumps/contract-0.5.0.yaml
     git add changelogs/changelog-v0.4.1-to-v0.5.0.md
     git commit -m "docs: release v0.5.0 with contract dump and changelog"
  3. Tag the release:
     git tag v0.5.0
     git push origin main --tags
```

---

### generate-minor-changelogs.js

Batch generates changelogs for ALL minor version transitions (e.g., 0.3.x → 0.4.0, 0.4.x → 0.5.0).

Useful for retroactively documenting version history or filling changelog gaps.

**Usage:**
```bash
# Preview what will be generated (dry-run)
npm run changelog:batch -- --dry-run

# Generate all minor version changelogs
npm run changelog:batch

# Use compact format
npm run changelog:batch -- --format compact

# Overwrite existing changelogs
npm run changelog:batch -- --force

# Show help
npm run changelog:batch -- --help
```

**What it does:**
1. Scans `dumps/` directory for all contract dumps
2. Groups versions by minor release (e.g., 0.3.0, 0.3.1 → 0.3.x)
3. Finds latest patch version for each minor release
4. Generates changelogs for consecutive minor bumps:
   - Latest 0.3.x (0.3.2) → 0.4.0
   - Latest 0.4.x (0.4.1) → 0.5.0

**Requirements:**
- Multiple contract dumps in `dumps/` directory
- At least two minor versions to compare

**Output:**
```
changelogs/changelog-v0.3.2-to-v0.4.0.md
changelogs/changelog-v0.4.1-to-v0.5.0.md
```

**Example output:**
```
🔄 MCP Contract Minor Version Changelog Generator

📊 Found 3 minor version transitions:

   • 0.3.x (0.3.2) → 0.4.0 (0.4.0)
   • 0.4.x (0.4.1) → 0.5.0 (0.5.0)

📝 Generating changelogs...

[1/2] 0.3.2 → 0.4.0
   📝 Generating changelog...
   ✅ Changelog generated successfully

[2/2] 0.4.1 → 0.5.0
   ⏭️  Changelog already exists (use --force to overwrite)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 Summary:
   ✅ Generated: 1
   ⏭️  Skipped:   1
   ❌ Failed:    0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

## Typical Release Workflow

### 1. Update version in package.json
```bash
# Manually edit package.json
vim package.json
# Change version: "0.5.0" → "0.6.0"
```

### 2. Start MCP server
```bash
npm start
```

### 3. Run integrated release command
```bash
npm run release
```

This generates:
- Contract dump for v0.6.0
- Changelog from v0.5.0 → v0.6.0

### 4. Review generated files
```bash
cat dumps/contract-0.6.0.yaml
cat changelogs/changelog-v0.5.0-to-v0.6.0.md
```

### 5. Commit and tag
```bash
git add dumps/contract-0.6.0.yaml changelogs/
git commit -m "docs: release v0.6.0 with contract dump and changelog"
git tag v0.6.0
git push origin main --tags
```

## Directory Structure

```
mcp-openapi-analysis/
├── tools/
│   ├── create-dump.js              # Generate contract dump
│   ├── create-changelog.js         # Generate changelog
│   ├── create-release.js           # Complete release workflow
│   ├── generate-minor-changelogs.js # Batch changelog generation
│   └── README.md                   # This file
├── dumps/
│   ├── contract-0.3.0.yaml         # Historical contract dumps
│   ├── contract-0.4.1.yaml
│   └── contract-0.5.0.yaml
└── changelogs/
    ├── changelog-v0.3.0-to-v0.4.1.md
    └── changelog-v0.4.1-to-v0.5.0.md
```

## Troubleshooting

### mcpcontract not found
```bash
# Install globally
npm install -g @cisco-developer/mcpcontract

# Or install from source
# Install the mcpcontract CLI tool (see project documentation)
cd mcp-contract && npm install && npm install -g .
```

### Server not running
```bash
# Check if server is running
curl http://localhost:3001/health

# Start server
npm start

# Check port in use
lsof -i :3001
```

### Contract dump not found
```bash
# Generate dump for current version first
npm run dump

# Then generate changelog
npm run changelog
```

### Missing previous version
```bash
# List available dumps
ls dumps/

# Generate changelog from specific version
npm run changelog -- --from 0.4.0
```

## Options Reference

### create-changelog.js
- `--from <version>`: Source version (default: auto-detect previous)
- `--to <version>`: Target version (default: current from package.json)
- `--format <release|compact>`: Changelog format (default: release)
- `--output <path>`: Custom output path
- `--help`: Show help

### create-release.js
- `--format <release|compact>`: Changelog format (default: release)
- `--port <number>`: MCP server port (default: 3001)
- `--help`: Show help

### generate-minor-changelogs.js
- `--dry-run`: Preview without generating files
- `--format <release|compact>`: Changelog format (default: release)
- `--force`: Overwrite existing changelogs
- `--help`: Show help

## Tips

💡 **Always generate dump before changelog**: Use `npm run release` to ensure dump exists

💡 **Keep dumps in git**: Track contract evolution over time

💡 **Review changelogs**: mcpcontract identifies breaking changes automatically

💡 **Batch mode for history**: Use `npm run changelog:batch` to fill gaps retroactively

💡 **Dry-run first**: Test batch generation with `--dry-run` before committing
