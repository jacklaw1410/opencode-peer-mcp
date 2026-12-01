#!/usr/bin/env node
import { readFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const NPM_REGISTRY = 'https://registry.npmjs.org';
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
export const DEFAULT_INTERVAL_MS = 5000;

export function formatDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export async function fetchNpmRelease({
  packageName,
  version,
  mcpName,
  npmRegistry = NPM_REGISTRY,
  fetchImpl = fetch,
}) {
  const url = `${npmRegistry.replace(/\/$/, '')}/${encodeURIComponent(packageName)}/${encodeURIComponent(version)}`;
  const response = await fetchImpl(url);
  if (response.status === 404) {
    return { state: 'missing' };
  }
  if (!response.ok) {
    throw new Error(
      `npm registry request failed for ${packageName}@${version}: HTTP ${response.status}`,
    );
  }

  const manifest = await response.json();
  if (manifest.name !== packageName) {
    return {
      state: 'mismatch',
      reason: `npm package name is ${manifest.name}, expected ${packageName}`,
      manifest,
    };
  }
  if (manifest.version !== version) {
    return {
      state: 'mismatch',
      reason: `npm package version is ${manifest.version}, expected ${version}`,
      manifest,
    };
  }
  if (manifest.mcpName !== mcpName) {
    return {
      state: 'mismatch',
      reason: `npm package mcpName is ${manifest.mcpName ?? 'missing'}, expected ${mcpName}`,
      manifest,
    };
  }

  return { state: 'match', manifest };
}

export async function waitForNpmRelease({
  packageName,
  version,
  mcpName,
  npmRegistry = NPM_REGISTRY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  intervalMs = DEFAULT_INTERVAL_MS,
  fetchImpl = fetch,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message) => console.error(message),
}) {
  const startedAt = now();
  for (let attempt = 1; ; attempt += 1) {
    const result = await fetchNpmRelease({
      packageName,
      version,
      mcpName,
      npmRegistry,
      fetchImpl,
    });
    if (result.state === 'match') {
      log(
        `npm attempt ${attempt}: ${packageName}@${version} is published with mcpName ${mcpName}`,
      );
      return result;
    }
    if (result.state === 'mismatch') {
      throw new Error(
        `npm release conflict for ${packageName}@${version}: ${result.reason}`,
      );
    }

    const elapsed = now() - startedAt;
    if (elapsed >= timeoutMs) {
      throw new Error(
        `Timed out after ${formatDuration(elapsed)} waiting for ${packageName}@${version} on npm; ` +
          'the version is not published',
      );
    }

    const delay = Math.min(intervalMs, timeoutMs - elapsed);
    log(
      `npm attempt ${attempt}: ${packageName}@${version} is not published yet ` +
        `(waited ${formatDuration(elapsed)}); retrying in ${formatDuration(delay)}`,
    );
    await sleep(delay);
  }
}

function parseArgs(argv) {
  const options = { command: 'status' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.command = arg;
      continue;
    }
    const [flag, inline] = arg.split('=', 2);
    const value = inline ?? argv[++index];
    if (value === undefined) {
      throw new Error(`Missing value for ${flag}`);
    }
    if (flag === '--package') options.packageName = value;
    else if (flag === '--version') options.version = value;
    else if (flag === '--mcp-name') options.mcpName = value;
    else if (flag === '--npm-registry') options.npmRegistry = value;
    else if (flag === '--timeout-ms') options.timeoutMs = Number(value);
    else if (flag === '--interval-ms') options.intervalMs = Number(value);
    else throw new Error(`Unknown option ${flag}`);
  }
  return options;
}

async function setOutput(name, value) {
  if (!process.env.GITHUB_OUTPUT) {
    return;
  }
  await appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const options = {
    packageName: args.packageName ?? pkg.name,
    version: args.version ?? pkg.version,
    mcpName: args.mcpName ?? pkg.mcpName,
    npmRegistry: args.npmRegistry ?? NPM_REGISTRY,
  };

  if (args.command === 'status') {
    const result = await fetchNpmRelease(options);
    if (result.state === 'mismatch') {
      throw new Error(
        `npm release conflict for ${options.packageName}@${options.version}: ${result.reason}`,
      );
    }
    await setOutput('state', result.state);
    console.log(JSON.stringify({ state: result.state, ...options }));
    return;
  }

  if (args.command === 'wait') {
    const result = await waitForNpmRelease({
      ...options,
      timeoutMs: args.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      intervalMs: args.intervalMs ?? DEFAULT_INTERVAL_MS,
    });
    await setOutput('state', result.state);
    console.log(JSON.stringify({ state: result.state, ...options }));
    return;
  }

  throw new Error(`Unknown command ${args.command}. Use status or wait.`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
