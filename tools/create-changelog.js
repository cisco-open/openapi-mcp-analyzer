#!/usr/bin/env node

// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Generate MCP Description Changelog
 * 
 * Generates a changelog between two MCP description documents using mcpcontract toolkit.
 * Analyzes structural differences and breaking changes with semantic versioning.
 * 
 * Prerequisites:
 * - mcpcontract must be installed globally or in node_modules
 * - MCP description files must exist for both versions being compared
 * 
 * Usage:
 *   npm run changelog                           # Auto-detect latest two versions
 *   npm run changelog -- --from 2.5.0           # Compare 2.5.0 to current
 *   npm run changelog -- --from 2.5.0 --to 2.6.0  # Specific versions
 *   npm run changelog -- --format compact       # Use compact format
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
  .option('from', {
    type: 'string',
    description: 'Source version (default: previous version)',
  })
  .option('to', {
    type: 'string',
    description: 'Target version (default: current version)',
  })
  .option('format', {
    type: 'string',
    choices: ['release', 'compact'],
    default: 'release',
    description: 'Changelog format',
  })
  .option('output', {
    type: 'string',
    description: 'Custom output path (overrides default)',
  })
  .help()
  .argv;

// Read version from package.json
async function getPackageVersion() {
  const packageJsonPath = path.join(__dirname, 'package.json');
  const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
  return packageJson.version;
}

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

// Resolve the actual dump file path for a given version
// Checks for mcpdesc-<ver>.yaml, dump-<ver>.yaml, and contract-<ver>.yaml (legacy)
function resolveDumpPath(dumpsDir, version) {
  const candidates = [
    path.join(dumpsDir, `mcpdesc-${version}.yaml`),
    path.join(dumpsDir, `dump-${version}.yaml`),
    path.join(dumpsDir, `contract-${version}.yaml`),
  ];
  for (const p of candidates) {
    try { fs.access(p); } catch { continue; }
  }
  return candidates; // caller will await fileExists on each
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

// List all MCP description dumps and extract versions
async function listDumpVersions() {
  const dumpsDir = path.join(__dirname, 'dumps');
  
  try {
    const files = await fs.readdir(dumpsDir);
    const versions = files
      .filter(f => (f.startsWith('mcpdesc-') || f.startsWith('dump-') || f.startsWith('contract-')) && f.endsWith('.yaml'))
      .map(f => f.replace(/^(mcpdesc|dump|contract)-/, '').replace('.yaml', ''))
      // Deduplicate in case multiple prefixes exist for same version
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
    console.error(`❌ Failed to list dumps: ${error.message}`);
    return [];
  }
}

// Determine versions to compare
async function getVersions(fromArg, toArg) {
  const currentVersion = await getPackageVersion();
  
  // If both specified, use them
  if (fromArg && toArg) {
    return { from: fromArg, to: toArg, current: currentVersion };
  }
  
  // Get all available versions
  const versions = await listDumpVersions();
  
  if (versions.length === 0) {
    throw new Error('No MCP description files found in dumps/ directory');
  }
  
  // Default 'to' is current version
  const toVersion = toArg || currentVersion;
  
  // Default 'from' is the version before 'to'
  let fromVersion = fromArg;
  if (!fromVersion) {
    const toIndex = versions.indexOf(toVersion);
    if (toIndex <= 0) {
      throw new Error(`No previous version found before ${toVersion}`);
    }
    fromVersion = versions[toIndex - 1];
  }
  
  return { from: fromVersion, to: toVersion, current: currentVersion };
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

// Generate changelog
async function generateChangelog(fromVersion, toVersion, options) {
  const dumpsDir = path.join(__dirname, 'dumps');
  const changelogsDir = path.join(__dirname, 'changelogs');
  
  const fromDump = await resolveDumpPathAsync(dumpsDir, fromVersion);
  const toDump = await resolveDumpPathAsync(dumpsDir, toVersion);
  
  if (!fromDump) {
    throw new Error(`No dump file found for version ${fromVersion}`);
  }
  if (!toDump) {
    throw new Error(`No dump file found for version ${toVersion}`);
  }
  const defaultOutput = path.join(changelogsDir, `changelog-v${fromVersion}-to-v${toVersion}.md`);
  const outputFile = options.output || defaultOutput;
  
  const tempDiff = path.join(__dirname, 'temp-diff.json');
  const tempBreaking = path.join(__dirname, 'temp-breaking.json');
  
  // Ensure changelogs directory exists
  try {
    await fs.access(changelogsDir);
  } catch {
    console.log('Creating changelogs/ directory...');
    await fs.mkdir(changelogsDir, { recursive: true });
  }
  
  console.log(`Generating changelog: v${fromVersion} → v${toVersion}`);
  console.log('');
  
  try {
    // Step 1: Generate structural diff
    console.log('Step 1/3: Generating structural diff...');
    const diffCmd = `mcpcontract diff --from "${fromDump}" --to "${toDump}" --output "${tempDiff}"`;
    const { stdout: diffOut, stderr: diffErr } = await execAsync(diffCmd);
    if (diffOut) console.log(diffOut);
    if (diffErr) console.error(diffErr);
    console.log('✅ Structural diff generated');
    console.log('');
    
    // Step 2: Analyze breaking changes
    console.log('Step 2/3: Analyzing breaking changes...');
    const breakingCmd = `mcpcontract breaking --diff "${tempDiff}" --output "${tempBreaking}" --suggest-version`;
    try {
      const { stdout: breakingOut, stderr: breakingErr } = await execAsync(breakingCmd);
      if (breakingOut) console.log(breakingOut);
      if (breakingErr) console.error(breakingErr);
    } catch (error) {
      // mcpcontract exits with code 0 by default even when breaking changes are found
      // It only exits non-zero if --fail-if-breaking-changes is used
      // Check exit code: if 0 and output file exists, it's success
      const exitCode = error.code;
      const hasOutput = await fileExists(tempBreaking);
      
      if (exitCode === 0 || (exitCode === undefined && hasOutput)) {
        // Success despite stderr output (normal for CLI tools)
        if (error.stdout) console.log(error.stdout);
        if (error.stderr) console.error(error.stderr);
      } else if (hasOutput) {
        // Non-zero exit but output was created - probably --fail-if-breaking-changes flag
        console.log('⚠️  Command exited with non-zero code but produced output (likely breaking changes detected)');
        if (error.stdout) console.log(error.stdout);
        if (error.stderr) console.error(error.stderr);
      } else {
        // Real error - command failed and no output
        throw error;
      }
    }
    console.log('✅ Breaking change analysis complete');
    console.log('');
    
    // Step 3: Generate changelog
    console.log('Step 3/3: Generating changelog...');
    const changelogCmd = `mcpcontract changelog --analysis "${tempBreaking}" --output "${outputFile}" --format ${options.format}`;
    try {
      const { stdout: changelogOut, stderr: changelogErr } = await execAsync(changelogCmd);
      if (changelogOut) console.log(changelogOut);
      if (changelogErr) console.error(changelogErr);
    } catch (error) {
      // Check if command succeeded despite error (stderr output)
      const exitCode = error.code;
      const hasOutput = await fileExists(outputFile);
      
      if (exitCode === 0 || (exitCode === undefined && hasOutput)) {
        // Success despite stderr output
        if (error.stdout) console.log(error.stdout);
        if (error.stderr) console.error(error.stderr);
      } else if (!hasOutput) {
        // Real error - command failed and no output
        throw error;
      }
    }
    console.log('✅ Changelog generated');
    console.log('');
    
    return outputFile;
  } finally {
    // Always cleanup temp files
    await cleanup([tempDiff, tempBreaking]);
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
    
    // Determine versions to compare
    const { from, to, current } = await getVersions(argv.from, argv.to);
    console.log(`Current version: ${current}`);
    console.log(`Comparing versions: ${from} → ${to}`);
    console.log('');
    
    // CRITICAL: Verify current version dump exists if 'to' is current version
    if (to === current) {
      const currentDump = await resolveDumpPathAsync(path.join(__dirname, 'dumps'), current);
      if (!currentDump) {
        console.error(`❌ MCP description for current version ${current} not found!`);
        console.error(`   Expected: dumps/mcpdesc-${current}.yaml`);
        console.error('');
        console.error('You must generate an MCP description before creating a changelog.');
        console.error('Run: npm run dump');
        console.error('');
        console.error('Or use the integrated release workflow:');
        console.error('Run: npm run release');
        process.exit(1);
      }
    }
    
    // Verify both dumps exist
    const fromDump = await resolveDumpPathAsync(path.join(__dirname, 'dumps'), from);
    const toDump = await resolveDumpPathAsync(path.join(__dirname, 'dumps'), to);
    
    if (!fromDump) {
      console.error(`❌ MCP description not found for version ${from}`);
      process.exit(1);
    }
    
    if (!toDump) {
      console.error(`❌ MCP description not found for version ${to}`);
      process.exit(1);
    }
    
    // Generate changelog
    const outputFile = await generateChangelog(from, to, {
      format: argv.format,
      output: argv.output
    });
    
    console.log('✅ Changelog generation complete!');
    console.log('');
    console.log(`📝 Generated: ${outputFile}`);
    console.log('');
    console.log('Next steps:');
    console.log('  1. Review the generated changelog');
    console.log('  2. Commit the changelog file to git');
    console.log(`     git add ${outputFile}`);
    console.log(`     git commit -m "docs: add MCP description changelog for v${from} to v${to}"`);
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

main();
