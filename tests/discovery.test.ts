import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { loadServers } from '../src/bootstrap.js';
import {
  defaultRegistrationPath,
  discoverLocalServer,
} from '../src/discovery.js';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'opm-discovery-'));
  dirs.push(dir);
  return dir;
}

function healthyFetch(captured: RequestInit[] = []): typeof fetch {
  return (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (init) captured.push(init);
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
}

function failingFetch(status = 401): typeof fetch {
  return (async () =>
    new Response('no', { status })) as unknown as typeof fetch;
}

describe('discoverLocalServer', () => {
  it('reads the service registration and authenticates with Basic auth', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(
      registrationPath,
      JSON.stringify({
        id: 'service-1',
        version: '2.4.2',
        url: 'http://127.0.0.1:4999',
        pid: 1234,
        password: 'registered-secret',
      }),
    );
    const captured: RequestInit[] = [];
    const logs: string[] = [];

    const servers = await discoverLocalServer({
      env: {},
      registrationPath,
      fetchImpl: healthyFetch(captured),
      log: (message) => logs.push(message),
    });

    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({
      id: 'local',
      url: 'http://127.0.0.1:4999',
      auth: 'basic',
      username: 'opencode',
      password: 'registered-secret',
      allowlist: [],
    });
    const headers = captured[0]?.headers as Record<string, string>;
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from('opencode:registered-secret').toString('base64')}`,
    );
    expect(logs.join('\n')).not.toContain('registered-secret');
  });

  it('uses an auth-none registration without a password', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(
      registrationPath,
      JSON.stringify({ url: 'http://127.0.0.1:4999' }),
    );

    const servers = await discoverLocalServer({
      env: {},
      registrationPath,
      fetchImpl: healthyFetch(),
      log: () => undefined,
    });

    expect(servers[0]).toMatchObject({ auth: 'none' });
  });

  it('prefers environment overrides over the registration', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(
      registrationPath,
      JSON.stringify({
        url: 'http://127.0.0.1:1111',
        password: 'registered-secret',
      }),
    );

    const servers = await discoverLocalServer({
      env: {
        OPENCODE_PEER_MCP_LOCAL_URL: 'http://127.0.0.1:2222',
        OPENCODE_PEER_MCP_LOCAL_PASSWORD: 'override-secret',
      },
      registrationPath,
      fetchImpl: healthyFetch(),
      log: () => undefined,
    });

    expect(servers[0]).toMatchObject({
      url: 'http://127.0.0.1:2222/',
      auth: 'basic',
      password: 'override-secret',
    });
  });

  it('supports a manual server with no password through overrides', async () => {
    const servers = await discoverLocalServer({
      env: { OPENCODE_PEER_MCP_LOCAL_URL: 'http://127.0.0.1:2222' },
      registrationPath: '/nonexistent/service.json',
      fetchImpl: healthyFetch(),
      log: () => undefined,
    });
    expect(servers[0]).toMatchObject({
      url: 'http://127.0.0.1:2222/',
      auth: 'none',
    });
  });

  it('warns and returns no servers when discovery finds no registration', async () => {
    const dir = await tempDir();
    const logs: string[] = [];
    const servers = await discoverLocalServer({
      env: {},
      configPath: join(dir, 'servers.yaml'),
      registrationPath: join(dir, 'missing.json'),
      fetchImpl: healthyFetch(),
      log: (message) => logs.push(message),
    });

    expect(servers).toEqual([]);
    const output = logs.join('\n');
    expect(output).toContain('no local OpenCode service registration');
    expect(output).toContain('opencode serve --service');
    expect(output).toContain('OPENCODE_PEER_MCP_LOCAL_URL');
    expect(output).toContain('starting with no servers');
  });

  it('warns and returns no servers when the probe fails', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(
      registrationPath,
      JSON.stringify({ url: 'http://127.0.0.1:4999', password: 'secret' }),
    );
    const logs: string[] = [];

    const servers = await discoverLocalServer({
      env: {},
      registrationPath,
      fetchImpl: failingFetch(401),
      log: (message) => logs.push(message),
    });

    expect(servers).toEqual([]);
    expect(logs.join('\n')).toContain('health probe (HTTP 401)');
    expect(logs.join('\n')).not.toContain('secret');
  });

  it('warns and returns no servers when the registration is invalid', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(registrationPath, 'not json');
    const logs: string[] = [];

    const servers = await discoverLocalServer({
      env: {},
      registrationPath,
      fetchImpl: healthyFetch(),
      log: (message) => logs.push(message),
    });

    expect(servers).toEqual([]);
    expect(logs.join('\n')).toContain('invalid local OpenCode service');
  });
});

describe('loadServers', () => {
  it('discovers the local server when no config file exists', async () => {
    const dir = await tempDir();
    const registrationPath = join(dir, 'service.json');
    await writeFile(
      registrationPath,
      JSON.stringify({ url: 'http://127.0.0.1:4999', password: 'secret' }),
    );

    const servers = await loadServers({
      configPath: join(dir, 'servers.yaml'),
      registrationPath,
      env: {},
      fetchImpl: healthyFetch(),
      log: () => undefined,
    });

    expect(servers).toHaveLength(1);
    expect(servers[0]?.id).toBe('local');
  });

  it('does not discover when a config file exists', async () => {
    const dir = await tempDir();
    const configPath = join(dir, 'servers.yaml');
    await writeFile(
      configPath,
      'servers:\n  - id: configured\n    url: http://127.0.0.1:49374\n    auth: none\n',
    );
    let probed = false;

    const servers = await loadServers({
      configPath,
      registrationPath: join(dir, 'service.json'),
      env: {},
      fetchImpl: (async () => {
        probed = true;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
      log: () => undefined,
    });

    expect(probed).toBe(false);
    expect(servers.map((server) => server.id)).toEqual(['configured']);
  });

  it('does not discover when a config file exists with no servers', async () => {
    const dir = await tempDir();
    const configPath = join(dir, 'servers.yaml');
    await writeFile(configPath, 'servers: []\n');
    let probed = false;

    const servers = await loadServers({
      configPath,
      registrationPath: join(dir, 'service.json'),
      env: {},
      fetchImpl: (async () => {
        probed = true;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
      log: () => undefined,
    });

    expect(probed).toBe(false);
    expect(servers).toEqual([]);
  });

  it('starts with no servers when discovery fails', async () => {
    const dir = await tempDir();
    const logs: string[] = [];

    const servers = await loadServers({
      configPath: join(dir, 'servers.yaml'),
      registrationPath: join(dir, 'missing-service.json'),
      env: {},
      fetchImpl: healthyFetch(),
      log: (message) => logs.push(message),
    });

    expect(servers).toEqual([]);
    expect(logs.join('\n')).toContain('starting with no servers');
  });
});

describe('defaultRegistrationPath', () => {
  it('uses XDG_STATE_HOME when set', () => {
    expect(
      defaultRegistrationPath({
        XDG_STATE_HOME: '/tmp/state',
        HOME: '/home/test',
      }),
    ).toBe('/tmp/state/opencode/service.json');
  });

  it('falls back to ~/.local/state', () => {
    expect(defaultRegistrationPath({ HOME: '/home/test' })).toBe(
      '/home/test/.local/state/opencode/service.json',
    );
  });
});
