#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Generate MCP Description Document
 * 
 * This script generates an MCP Description document for the MCP server using mcpcontract.
 * The document captures the complete MCP server description (tools, resources, prompts, schemas)
 * for documentation and version tracking purposes.
 * 
 * Prerequisites:
 * - mcpcontract must be installed globally or in node_modules
 * - MCP server must be running on http://localhost:3000/mcp
 * 
 * Usage:
 *   npm run dump
 *   node tools/create-dump.js
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(path.dirname(__filename)); // Project root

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

// Generate contract dump
async function generateDump(version) {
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
  const command = `mcpcontract dump --server-name openapi-analysis-mcp --transport streamable-http --url http://localhost:3001/mcp --format yaml --output ${outputFile}`;
  
  console.log(`Generating MCP description for v${version}...`);
  console.log(`Command: ${command}`);
  
  try {
    const { stdout, stderr } = await execAsync(command);
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    
    console.log(`✅ MCP description generated: ${outputFile}`);
    return outputFile;
  } catch (error) {
    console.error(`❌ Failed to generate MCP description: ${error.message}`);
    throw error;
  }
}

// Main execution
async function main() {
  try {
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
    
    // Get version
    const version = await getVersion();
    console.log(`Current version: ${version}`);
    
    // Generate dump
    const outputFile = await generateDump(version);
    
    console.log('');
    console.log('✅ MCP description generation complete!');
    console.log('');
    console.log('Next steps:');
    console.log('  1. Review the generated MCP description');
    console.log('  2. Commit the file to git');
    console.log(`     git add ${outputFile}`);
    console.log(`     git commit -m "docs: add MCP description for v${version}"`);
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();
