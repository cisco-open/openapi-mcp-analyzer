#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Generate MCP Contract Changelogs for All Minor Version Transitions
 * 
 * Generates changelogs for all minor version bumps (e.g., 2.3.x → 2.4.0, 2.4.x → 2.5.0).
 * Uses the latest patch version from each minor release as the comparison point.
 * 
 * For example:
 * - 2.3.2 (latest 2.3.x) → 2.4.0
 * - 2.4.0 (latest 2.4.x) → 2.5.0
 * - 2.5.0 (latest 2.5.x) → 2.6.0
 * - 2.6.3 (latest 2.6.x) → (next minor if exists)
 * 
 * Prerequisites:
 * - mcpcontract must be installed globally or in node_modules
 * - Contract dumps must exist in dumps/ directory
 * 
 * Usage:
 *   npm run generate-minor-changelogs           # Generate all minor transition changelogs
 *   node tools/generate-minor-changelogs.js     # Direct execution
 *   node tools/generate-minor-changelogs.js --dry-run  # Preview without generating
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
  .option('dry-run', {
    type: 'boolean',
    default: false,
    description: 'Preview transitions without generating changelogs',
  })
  .option('format', {
    type: 'string',
    choices: ['release', 'compact'],
    default: 'release',
    description: 'Changelog format',
  })
  .option('force', {
    type: 'boolean',
    default: false,
    description: 'Overwrite existing changelogs',
  })
  .help()
  .argv;

// Check if file exists
async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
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

// List all MCP description dumps and extract versions
async function listDumpVersions() {
  const dumpsDir = path.join(__dirname, 'dumps');
  
  try {
    const files = await fs.readdir(dumpsDir);
    const versions = files
      .filter(f => (f.startsWith('mcpdesc-') || f.startsWith('dump-') || f.startsWith('contract-')) && f.endsWith('.yaml'))
      .map(f => f.replace(/^(mcpdesc|dump|contract)-/, '').replace('.yaml', ''))
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .map(v => {
        const [major, minor, patch] = v.split('.').map(Number);
        return { version: v, major, minor, patch };
      })
      .sort((a, b) => {
        if (a.major !== b.major) return a.major - b.major;
        if (a.minor !== b.minor) return a.minor - b.minor;
        return a.patch - b.patch;
      });
    
    return versions;
  } catch (error) {
    console.error(`❌ Failed to list dumps: ${error.message}`);
    return [];
  }
}

// Group versions by minor release and find latest patch for each
function groupByMinorVersion(versions) {
  const grouped = new Map();
  
  for (const v of versions) {
    const minorKey = `${v.major}.${v.minor}`;
    
    if (!grouped.has(minorKey)) {
      grouped.set(minorKey, []);
    }
    
    grouped.get(minorKey).push(v);
  }
  
  // Get the latest patch version for each minor release
  const latestByMinor = [];
  for (const [minorKey, versionList] of grouped.entries()) {
    // Already sorted, so last one is the highest patch
    const latest = versionList[versionList.length - 1];
    latestByMinor.push(latest);
  }
  
  return latestByMinor;
}

// Get minor version transitions (e.g., 2.3.x → 2.4.0)
function getMinorTransitions(versions) {
  const latestByMinor = groupByMinorVersion(versions);
  const transitions = [];
  
  for (let i = 0; i < latestByMinor.length - 1; i++) {
    const from = latestByMinor[i];
    const to = latestByMinor[i + 1];
    
    // Only include if it's a minor version bump (not a major bump)
    if (from.major === to.major && from.minor + 1 === to.minor) {
      transitions.push({
        from: from.version,
        to: to.version,
        fromMinor: `${from.major}.${from.minor}`,
        toMinor: `${to.major}.${to.minor}`
      });
    }
  }
  
  return transitions;
}

// Cleanup temporary files
async function cleanup(files) {
  for (const file of files) {
    try {
      await fs.unlink(file);
    } catch (error) {
      // Ignore cleanup errors
    }
  }
}

async function resolveDumpPathAsync(dumpsDir, version) {
  const candidates = [
    path.join(dumpsDir, `mcpdesc-${version}.yaml`),
    path.join(dumpsDir, `dump-${version}.yaml`),
    path.join(dumpsDir, `contract-${version}.yaml`),
  ];
  for (const p of candidates) {
    if (await fileExists(p)) return p;
  }
  return null;
}

// Generate changelog for a specific transition
async function generateChangelog(fromVersion, toVersion, format) {
  const dumpsDir = path.join(__dirname, 'dumps');
  const changelogsDir = path.join(__dirname, 'changelogs');
  
  const fromFile = await resolveDumpPathAsync(dumpsDir, fromVersion);
  const toFile = await resolveDumpPathAsync(dumpsDir, toVersion);
  const outputFile = path.join(changelogsDir, `changelog-v${fromVersion}-to-v${toVersion}.md`);
  
  // Temporary files for diff and breaking analysis
  const diffFile = path.join(changelogsDir, `.diff-${fromVersion}-to-${toVersion}.json`);
  const breakingFile = path.join(changelogsDir, `.breaking-${fromVersion}-to-${toVersion}.json`);
  
  // Check if dumps exist
  if (!fromFile) {
    throw new Error(`Source dump not found for version ${fromVersion}`);
  }
  
  if (!toFile) {
    throw new Error(`Target dump not found for version ${toVersion}`);
  }
  
  // Check if changelog already exists
  if (await fileExists(outputFile) && !argv.force) {
    console.log(`   ⏭️  Changelog already exists (use --force to overwrite)`);
    return { skipped: true, outputFile };
  }
  
  console.log(`   📝 Generating changelog...`);
  
  // Generate changelog using mcpcontract 3-step workflow
  try {
    // Step 1: Generate structural diff
    const diffCmd = `mcpcontract diff --from "${fromFile}" --to "${toFile}" --output "${diffFile}"`;
    try {
      await execAsync(diffCmd);
    } catch (error) {
      // Check if file was created despite stderr output
      if (!(await fileExists(diffFile))) {
        throw error;
      }
    }
    
    // Step 2: Analyze breaking changes
    const breakingCmd = `mcpcontract breaking --diff "${diffFile}" --output "${breakingFile}"`;
    try {
      await execAsync(breakingCmd);
    } catch (error) {
      // Check if file was created despite stderr output
      if (!(await fileExists(breakingFile))) {
        throw error;
      }
    }
    
    // Step 3: Generate changelog
    const changelogCmd = `mcpcontract changelog --analysis "${breakingFile}" --format ${format} --output "${outputFile}"`;
    try {
      await execAsync(changelogCmd);
    } catch (error) {
      // Check if file was created despite stderr output
      if (!(await fileExists(outputFile))) {
        throw error;
      }
    }
    
    // Cleanup temporary files
    await cleanup([diffFile, breakingFile]);
    
    console.log(`   ✅ Changelog generated successfully`);
    return { skipped: false, outputFile };
  } catch (error) {
    // Cleanup temporary files on error
    await cleanup([diffFile, breakingFile]);
    throw new Error(`Failed to generate changelog: ${error.message}`);
  }
}

// Main execution
async function main() {
  console.log('🔄 MCP Contract Minor Version Changelog Generator\n');
  
  // Check if mcpcontract is available
  console.log('📋 Checking prerequisites...');
  const toolAvailable = await checkToolAvailable();
  
  if (!toolAvailable) {
    console.error('\n❌ ERROR: mcpcontract is not installed or not in PATH\n');
    console.error('Install it with:');
    console.error('  npm install -g @cisco-developer/mcpcontract\n');
    console.error('Or install from source:');
    console.error('  Install the mcpcontract CLI tool (see project documentation).');
    console.error('  cd mcp-contract');
    console.error('  npm install');
    console.error('  npm install -g .\n');
    process.exit(1);
  }
  
  console.log('✅ mcpcontract is available\n');
  
  // List all available dumps
  console.log('📦 Scanning contract dumps...');
  const versions = await listDumpVersions();
  
  if (versions.length === 0) {
    console.error('❌ No contract dumps found in dumps/ directory');
    process.exit(1);
  }
  
  console.log(`✅ Found ${versions.length} contract dumps\n`);
  
  // Get minor version transitions
  const transitions = getMinorTransitions(versions);
  
  if (transitions.length === 0) {
    console.log('ℹ️  No minor version transitions found');
    console.log('   (Minor transitions are consecutive minor versions: 2.3.x → 2.4.0, 2.4.x → 2.5.0, etc.)\n');
    return;
  }
  
  console.log(`📊 Found ${transitions.length} minor version transitions:\n`);
  
  // Display transitions
  for (const t of transitions) {
    console.log(`   • ${t.fromMinor}.x (${t.from}) → ${t.toMinor}.0 (${t.to})`);
  }
  
  console.log('');
  
  // Dry run mode - just preview
  if (argv['dry-run']) {
    console.log('🔍 DRY RUN MODE - No changelogs will be generated\n');
    console.log('Changelogs that would be created:');
    
    for (const t of transitions) {
      const outputFile = `changelogs/changelog-v${t.from}-to-v${t.to}.md`;
      const exists = await fileExists(path.join(__dirname, outputFile));
      const status = exists ? '(exists)' : '(new)';
      console.log(`   • ${outputFile} ${status}`);
    }
    
    console.log('\nRun without --dry-run to generate changelogs.');
    return;
  }
  
  // Generate changelogs
  console.log('📝 Generating changelogs...\n');
  
  const results = {
    generated: 0,
    skipped: 0,
    failed: 0
  };
  
  for (let i = 0; i < transitions.length; i++) {
    const t = transitions[i];
    console.log(`[${i + 1}/${transitions.length}] ${t.from} → ${t.to}`);
    
    try {
      const result = await generateChangelog(t.from, t.to, argv.format);
      
      if (result.skipped) {
        results.skipped++;
      } else {
        results.generated++;
      }
    } catch (error) {
      console.error(`   ❌ Failed: ${error.message}`);
      results.failed++;
    }
    
    console.log('');
  }
  
  // Summary
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📊 Summary:');
  console.log(`   ✅ Generated: ${results.generated}`);
  console.log(`   ⏭️  Skipped:   ${results.skipped}`);
  console.log(`   ❌ Failed:    ${results.failed}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  
  if (results.generated > 0) {
    console.log('✨ All changelogs generated successfully!');
    console.log('   Review the generated files in changelogs/ directory.');
  }
  
  if (results.skipped > 0 && !argv.force) {
    console.log('\n💡 Tip: Use --force to overwrite existing changelogs');
  }
  
  if (results.failed > 0) {
    console.log('\n⚠️  Some changelogs failed to generate. Check the errors above.');
    process.exit(1);
  }
}

// Run the script
main().catch(error => {
  console.error('\n❌ Unexpected error:', error.message);
  process.exit(1);
});
