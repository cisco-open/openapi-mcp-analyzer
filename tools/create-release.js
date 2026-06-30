#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Generate MCP Contract Release Artifacts
 * 
 * Integrated workflow that generates both contract dump and changelog for a release.
 * This ensures the dump exists before changelog generation and provides a single
 * command for complete release documentation.
 * 
 * Prerequisites:
 * - mcpcontract must be installed globally or in node_modules
 * - MCP server must be running on http://localhost:3000/mcp
 * 
 * Usage:
 *   npm run release                    # Generate dump and changelog
 *   npm run release -- --format compact  # Use compact changelog format
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(path.dirname(__filename)); // Project root

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .usage('Usage: $0 [options]')
  .option('format', {
    type: 'string',
    choices: ['release', 'compact'],
    default: 'release',
    description: 'Changelog format',
  })
  .option('port', {
    type: 'number',
    default: 3001,
    description: 'MCP server port',
  })
  .help()
  .argv;

// Read version from package.json
async function getVersion() {
  const packageJsonPath = path.join(__dirname, 'package.json');
  const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
  return packageJson.version;
}

// Check if mcpcontract is available
async function checkToolAvailable() {
  try {
    await execAsync('which mcpcontract');
    return true;
  } catch (error) {
    return false;
  }
}

// Check if server is running
async function checkServerRunning(port) {
  try {
    // Check MCP server health endpoint
    const { stdout } = await execAsync(`curl -s -o /dev/null -w "%{http_code}" http://localhost:${port}/health`);
    return stdout.trim() === '200';
  } catch (error) {
    return false;
  }
}

// Generate contract dump
async function generateDump(version, port) {
  const dumpsDir = path.join(__dirname, 'dumps');
  const outputFile = path.join(dumpsDir, `mcpdesc-${version}.yaml`);
  
  // Ensure dumps directory exists
  try {
    await fs.access(dumpsDir);
  } catch {
    console.log('Creating dumps/ directory...');
    await fs.mkdir(dumpsDir, { recursive: true });
  }
  
  // Generate the dump
  const command = `mcpcontract dump --server-name openapi-analysis-mcp --transport streamable-http --url http://localhost:${port}/mcp --format yaml --output "${outputFile}"`;
  
  console.log(`Generating MCP description for v${version}...`);
  
  try {
    const { stdout, stderr } = await execAsync(command);
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    
    console.log(`✅ MCP description generated: ${outputFile}`);
    console.log('');
    return outputFile;
  } catch (error) {
    // Don't log error.message here as it duplicates stderr output already shown above
    // The error will be caught and logged by the main() function
    throw new Error('MCP description generation failed');
  }
}

// Generate changelog
async function generateChangelog(format) {
  console.log('Generating changelog...');
  
  const command = format === 'compact' 
    ? 'node tools/create-changelog.js --format compact'
    : 'node tools/create-changelog.js';
  
  try {
    const { stdout, stderr } = await execAsync(command);
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    
    return true;
  } catch (error) {
    console.error(`❌ Failed to generate changelog: ${error.message}`);
    throw error;
  }
}

// List all MCP description dumps and extract versions
async function listDumpVersions() {
  const dumpsDir = path.join(__dirname, 'dumps');
  
  try {
    const files = await fs.readdir(dumpsDir);
    const versions = files
      .filter(f => (f.startsWith('mcpdesc-') || f.startsWith('dump-') || f.startsWith('contract-')) && f.endsWith('.yaml'))
      .map(f => f.replace(/^(mcpdesc|dump|contract)-/, '').replace('.yaml', ''))
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .sort((a, b) => {
        // Simple semantic version sort
        const aParts = a.split('.').map(Number);
        const bParts = b.split('.').map(Number);
        for (let i = 0; i < 3; i++) {
          if (aParts[i] !== bParts[i]) {
            return aParts[i] - bParts[i];
          }
        }
        return 0;
      });
    
    return versions;
  } catch (error) {
    return [];
  }
}

// Main execution
async function main() {
  try {
    console.log('🚀 MCP Release Artifacts Generator');
    console.log('');
    
    // Check if tool is available
    const toolAvailable = await checkToolAvailable();
    if (!toolAvailable) {
      console.error('❌ mcpcontract is not installed.');
      console.error('');
      console.error('To install from source:');
      console.error('  Install the mcpcontract CLI tool (see project documentation).');
      console.error('  cd mcp-contract');
      console.error('  npm install');
      console.error('  npm install -g .');
      process.exit(1);
    }
    
    // Check if server is running
    const serverRunning = await checkServerRunning(argv.port);
    if (!serverRunning) {
      console.error(`❌ MCP server is not running on http://localhost:${argv.port}`);
      console.error('');
      console.error('Please start the server first:');
      console.error('  npm run start:http &');
      console.error('  sleep 3');
      console.error('');
      console.error('Then run this command again:');
      console.error('  npm run release');
      process.exit(1);
    }
    
    // Get current version
    const version = await getVersion();
    console.log(`Current version: ${version}`);
    console.log('');
    
    // Step 1: Generate MCP description
    console.log('Step 1/2: Generating MCP description...');
    console.log('─────────────────────────────────────');
    const dumpFile = await generateDump(version, argv.port);
    
    // Step 2: Generate changelog
    console.log('Step 2/2: Generating changelog...');
    console.log('─────────────────────────────────────');
    
    // Get versions for changelog naming
    const versions = await listDumpVersions();
    const currentIndex = versions.indexOf(version);
    const previousVersion = currentIndex > 0 ? versions[currentIndex - 1] : null;
    
    if (!previousVersion) {
      console.log('⚠️  No previous version found. Skipping changelog generation.');
      console.log('   This is normal for the first release.');
      console.log('');
    } else {
      await generateChangelog(argv.format);
      const changelogFile = path.join(__dirname, 'changelogs', `changelog-v${previousVersion}-to-v${version}.md`);
      console.log(`✅ Changelog generated: ${changelogFile}`);
    }
    
    console.log('');
    console.log('✅ Release artifacts generation complete!');
    console.log('');
    console.log('📦 Generated files:');
    console.log(`   • ${dumpFile}`);
    if (previousVersion) {
      const changelogFile = path.join(__dirname, 'changelogs', `changelog-v${previousVersion}-to-v${version}.md`);
      console.log(`   • ${changelogFile}`);
    }
    console.log('');
    console.log('Next steps:');
    console.log('  1. Review the generated files');
    console.log('  2. Commit to git:');
    console.log(`     git add dumps/mcpdesc-${version}.yaml`);
    if (previousVersion) {
      console.log(`     git add changelogs/changelog-v${previousVersion}-to-v${version}.md`);
    }
    console.log(`     git commit -m "docs: release v${version} with MCP description and changelog"`);
    console.log('  3. Tag the release:');
    console.log(`     git tag v${version}`);
    console.log('     git push origin main --tags');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();
