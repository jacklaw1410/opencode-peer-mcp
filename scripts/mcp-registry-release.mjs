#!/usr/bin/env node
import { readFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const MCP_REGISTRY = 'https://registry.modelcontextprotocol.io';
export const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000;
export const DEFAULT_INTERVAL_MS = 5000;
const OFFICIAL_META = 'io.modelcontextprotocol.registry/official';

export function formatDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export function diffMcpRegistryRecords(local, remote) {
  const differences = [];
  const compare = (label, expected, actual) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      differences.push(
        `${label} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
      );
    }
  };

  compare('name', local.name, remote.name);
  compare('title', local.title, remote.title);
  compare('description', local.description, remote.description);
  compare('version', local.version, remote.version);
  compare('repository.url', local.repository?.url, remote.repository?.url);

  const localPackages = local.packages ?? [];
  const remotePackages = remote.packages ?? [];
  if (localPackages.length !== remotePackages.length) {
    differences.push(
      `packages length is ${remotePackages.length}, expected ${localPackages.length}`,
    );
    return differences;
  }

  for (const [index, localPackage] of localPackages.entries()) {
    const remotePackage = remotePackages[index] ?? {};
    const prefix = `packages[${index}]`;
    compare(
      `${prefix}.registryType`,
      localPackage.registryType,
      remotePackage.registryType,
    );
    compare(
      `${prefix}.registryBaseUrl`,
      localPackage.registryBaseUrl,
      remotePackage.registryBaseUrl,
    );
    compare(
      `${prefix}.identifier`,
      localPackage.identifier,
      remotePackage.identifier,
    );
    compare(`${prefix}.version`, localPackage.version, remotePackage.version);
    compare(
      `${prefix}.runtimeHint`,
      localPackage.runtimeHint,
      remotePackage.runtimeHint,
    );
    compare(
      `${prefix}.transport.type`,
      localPackage.transport?.type,
      remotePackage.transport?.type,
    );
  }

  return differences;
}

export async function fetchMcpRegistryRelease({
  name,
  version,
  mcpRegistry = MCP_REGISTRY,
  fetchImpl = fetch,
}) {
  const base = mcpRegistry.replace(/\/$/, '');
  const url = `${base}/v0.1/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`;
  const response = await fetchImpl(url);
  if (response.status === 404) {
    return { state: 'missing' };
  }
  if (!response.ok) {
    throw new Error(
      `MCP Registry request failed for ${name}@${version}: HTTP ${response.status}`,
    );
  }

  const body = await response.json();
  const server = body.server;
  const status = body._meta?.[OFFICIAL_META]?.status;
  if (status !== 'active') {
    return { state: 'inactive', status, server };
  }

  return { state: 'active', status, server };
}

export async function checkMcpRegistryRelease({
  local,
  name,
  version,
  mcpRegistry = MCP_REGISTRY,
  fetchImpl = fetch,
}) {
  const remote = await fetchMcpRegistryRelease({
    name,
    version,
    mcpRegistry,
    fetchImpl,
  });
  if (remote.state !== 'active') {
    return remote;
  }

  const differences = diffMcpRegistryRecords(local, remote.server);
  if (differences.length > 0) {
    return {
      state: 'mismatch',
      status: remote.status,
      server: remote.server,
      differences,
    };
  }

  return remote;
}

export async function waitForMcpRegistryRelease({
  local,
  name,
  version,
  mcpRegistry = MCP_REGISTRY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  intervalMs = DEFAULT_INTERVAL_MS,
  fetchImpl = fetch,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message) => console.error(message),
}) {
  const startedAt = now();
  for (let attempt = 1; ; attempt += 1) {
    const result = await checkMcpRegistryRelease({
      local,
      name,
      version,
      mcpRegistry,
      fetchImpl,
    });
    if (result.state === 'active') {
      log(
        `MCP Registry attempt ${attempt}: ${name}@${version} is active and matches server.json`,
      );
      return result;
    }
    if (result.state === 'mismatch' || result.state === 'inactive') {
      throw mcpRegistryStateError(name, version, result);
    }

    const elapsed = now() - startedAt;
    if (elapsed >= timeoutMs) {
      throw new Error(
        `Timed out after ${formatDuration(elapsed)} waiting for ${name}@${version} ` +
          'to become active in the MCP Registry',
      );
    }

    const delay = Math.min(intervalMs, timeoutMs - elapsed);
    log(
      `MCP Registry attempt ${attempt}: ${name}@${version} is not active yet ` +
        `(waited ${formatDuration(elapsed)}); retrying in ${formatDuration(delay)}`,
    );
    await sleep(delay);
  }
}

function mcpRegistryStateError(name, version, result) {
  if (result.state === 'inactive') {
    return new Error(
      `MCP Registry record ${name}@${version} has status ${result.status ?? 'unknown'}; ` +
        'published versions are immutable. Publish a new version instead.',
    );
  }
  const differences = result.differences
    .map((entry) => `  - ${entry}`)
    .join('\n');
  return new Error(
    `MCP Registry record ${name}@${version} is active but does not match server.json:\n${differences}\n` +
      'Published versions are immutable. Publish a new version instead.',
  );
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
    if (flag === '--mcp-registry') options.mcpRegistry = value;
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
  const local = JSON.parse(
    await readFile(new URL('../server.json', import.meta.url), 'utf8'),
  );
  const options = {
    local,
    name: local.name,
    version: local.version,
    mcpRegistry: args.mcpRegistry ?? MCP_REGISTRY,
  };

  if (args.command === 'status') {
    const result = await checkMcpRegistryRelease(options);
    if (result.state === 'mismatch' || result.state === 'inactive') {
      throw mcpRegistryStateError(options.name, options.version, result);
    }
    await setOutput('state', result.state);
    console.log(
      JSON.stringify({
        state: result.state,
        name: options.name,
        version: options.version,
      }),
    );
    return;
  }

  if (args.command === 'wait') {
    const result = await waitForMcpRegistryRelease({
      ...options,
      timeoutMs: args.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      intervalMs: args.intervalMs ?? DEFAULT_INTERVAL_MS,
    });
    await setOutput('state', result.state);
    console.log(
      JSON.stringify({
        state: result.state,
        name: options.name,
        version: options.version,
      }),
    );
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
