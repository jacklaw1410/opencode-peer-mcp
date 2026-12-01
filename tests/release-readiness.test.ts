import { describe, expect, test } from 'bun:test';
import { fetchNpmRelease, waitForNpmRelease } from '../scripts/npm-release.mjs';
import {
  checkMcpRegistryRelease,
  diffMcpRegistryRecords,
  fetchMcpRegistryRelease,
  waitForMcpRegistryRelease,
} from '../scripts/mcp-registry-release.mjs';

const packageName = 'opencode-peer-mcp';
const version = '1.2.3';
const mcpName = 'io.github.jacklaw1410/opencode-peer-mcp';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function manifest(overrides: Record<string, unknown> = {}) {
  return { name: packageName, version, mcpName, ...overrides };
}

function sequenceFetch(...responses: Response[]) {
  let index = 0;
  return (async () => {
    const next = responses[index] ?? responses[responses.length - 1];
    index += 1;
    return next;
  }) as unknown as typeof fetch;
}

describe('npm release readiness', () => {
  test('reports a missing version', async () => {
    const result = await fetchNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(response({ error: 'Not found' }, 404)),
    });

    expect(result).toEqual({ state: 'missing' });
  });

  test('matches the published version and mcpName', async () => {
    const result = await fetchNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(response(manifest())),
    });

    expect(result.state).toBe('match');
  });

  test('reports a mismatch when mcpName is missing', async () => {
    const result = await fetchNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(response(manifest({ mcpName: undefined }))),
    });

    expect(result.state).toBe('mismatch');
    expect(result.reason).toContain('mcpName is missing');
  });

  test('polls until npm publishes the version', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const result = await waitForNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(
        response({}, 404),
        response({}, 404),
        response(manifest()),
      ),
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      log: () => {},
      timeoutMs: 10_000,
      intervalMs: 1000,
    });

    expect(result.state).toBe('match');
    expect(sleeps).toEqual([1000, 1000]);
  });

  test('fails after the timeout with package, version, and elapsed wait', async () => {
    let clock = 0;
    const promise = waitForNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(response({}, 404)),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      log: () => {},
      timeoutMs: 10_000,
      intervalMs: 3000,
    });

    await expect(promise).rejects.toThrow(
      `${packageName}@${version} on npm` + '; the version is not published',
    );
    await expect(promise).rejects.toThrow('Timed out after 10s');
  });

  test('fails immediately on mismatched npm metadata', async () => {
    let slept = false;
    const promise = waitForNpmRelease({
      packageName,
      version,
      mcpName,
      fetchImpl: sequenceFetch(
        response(manifest({ mcpName: 'io.github.other/package' })),
      ),
      sleep: async () => {
        slept = true;
      },
      log: () => {},
    });

    await expect(promise).rejects.toThrow('npm release conflict');
    expect(slept).toBe(false);
  });
});

function localRecord() {
  return {
    name: mcpName,
    title: 'OpenCode Peer',
    description: 'MCP server bridging OpenCode sessions',
    version,
    repository: {
      url: 'https://github.com/jacklaw1410/opencode-peer-mcp',
      source: 'github',
    },
    packages: [
      {
        registryType: 'npm',
        registryBaseUrl: 'https://registry.npmjs.org',
        identifier: packageName,
        version,
        runtimeHint: 'npx',
        transport: { type: 'stdio' },
      },
    ],
  };
}

function mcpRegistryResponse(server: unknown, status = 'active') {
  return response({
    server,
    _meta: { 'io.modelcontextprotocol.registry/official': { status } },
  });
}

describe('MCP Registry release state', () => {
  test('reports a missing version', async () => {
    const result = await fetchMcpRegistryRelease({
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(response({ error: 'Not found' }, 404)),
    });

    expect(result).toEqual({ state: 'missing' });
  });

  test('matches an active record with identical metadata', async () => {
    const result = await checkMcpRegistryRelease({
      local: localRecord(),
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(mcpRegistryResponse(localRecord())),
    });

    expect(result.state).toBe('active');
  });

  test('reports a metadata mismatch for an active record', async () => {
    const remote = localRecord();
    remote.packages[0].identifier = 'other-package';
    const result = await checkMcpRegistryRelease({
      local: localRecord(),
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(mcpRegistryResponse(remote)),
    });

    expect(result.state).toBe('mismatch');
    expect((result as { differences: string[] }).differences).toContain(
      'packages[0].identifier is "other-package", expected "opencode-peer-mcp"',
    );
  });

  test('reports an inactive record', async () => {
    const result = await checkMcpRegistryRelease({
      local: localRecord(),
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(
        mcpRegistryResponse(localRecord(), 'deprecated'),
      ),
    });

    expect(result.state).toBe('inactive');
    expect(result.status).toBe('deprecated');
  });

  test('waits for an active MCP Registry record', async () => {
    let clock = 0;
    const result = await waitForMcpRegistryRelease({
      local: localRecord(),
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(
        response({}, 404),
        mcpRegistryResponse(localRecord()),
      ),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      log: () => {},
      timeoutMs: 10_000,
      intervalMs: 1000,
    });

    expect(result.state).toBe('active');
  });

  test('rejects an inactive record instead of republishing', async () => {
    const promise = waitForMcpRegistryRelease({
      local: localRecord(),
      name: mcpName,
      version,
      fetchImpl: sequenceFetch(mcpRegistryResponse(localRecord(), 'deleted')),
      log: () => {},
    });

    await expect(promise).rejects.toThrow('has status deleted');
    await expect(promise).rejects.toThrow('Publish a new version');
  });

  test('ignores fields that are not part of the MCP Registry identity', () => {
    const differences = diffMcpRegistryRecords(localRecord(), {
      ...localRecord(),
      $schema: 'https://example.com/schema.json',
    });

    expect(differences).toEqual([]);
  });
});
