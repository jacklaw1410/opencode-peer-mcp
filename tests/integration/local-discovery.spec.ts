import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { callTool, connectClient, toolText } from './client.js';
import { ROOT, SERVERS, readState } from './fixtures.js';

const state = readState();
let client: Client;

beforeAll(async () => {
  const stateHome = join(ROOT, 'discovery-state');
  await mkdir(join(stateHome, 'opencode'), { recursive: true });
  const home = join(ROOT, 'discovery-home');
  await mkdir(home, { recursive: true });
  await writeFile(
    join(stateHome, 'opencode', 'service.json'),
    JSON.stringify({
      id: 'fixture-service',
      version: '0.0.0',
      url: `http://127.0.0.1:${SERVERS.alpha.port}`,
      pid: 1,
      password: SERVERS.alpha.password,
    }),
    'utf8',
  );
  client = await connectClient({
    OPENCODE_PEER_MCP_CONFIG: undefined,
    HOME: home,
    XDG_STATE_HOME: stateHome,
  });
});

afterAll(async () => {
  if (client) await client.close();
});

test('servers_list reports the implicit local server without a config file', async () => {
  const result = await callTool(client, 'servers_list', {});
  expect(result.isError).not.toBe(true);
  const servers = JSON.parse(toolText(result)) as Array<{
    id: string;
    url: string;
    allowlist: string[];
  }>;
  expect(servers).toEqual([
    expect.objectContaining({
      id: 'local',
      url: `http://127.0.0.1:${SERVERS.alpha.port}`,
      allowlist: ['*'],
    }),
  ]);
  expect(toolText(result)).not.toContain(SERVERS.alpha.password);
});

test('local server writes without a config file', async () => {
  const result = await callTool(client, 'session_prompt', {
    directory: join(ROOT, 'work'),
    title: 'local-write-fixture',
    prompt: 'local-write-fixture',
  });
  expect(result.isError).not.toBe(true);
  const body = JSON.parse(toolText(result)) as {
    session_id?: string;
    created?: boolean;
  };
  expect(body.created).toBe(true);
  expect(body.session_id).toBeDefined();
});

test('server_get and session reads work with an omitted server', async () => {
  const server = await callTool(client, 'server_get', {});
  expect(server.isError).not.toBe(true);
  expect(JSON.parse(toolText(server))).toMatchObject({ id: 'local' });

  const sessions = await callTool(client, 'sessions_list', {
    search: 'peer-mcp-fixture',
  });
  expect(sessions.isError).not.toBe(true);
  expect(toolText(sessions)).toContain(state.alphaSessionId);

  const session = await callTool(client, 'session_get', {
    session_id: state.alphaSessionId,
  });
  expect(session.isError).not.toBe(true);
  expect(toolText(session)).toContain(state.alphaSessionId);
});

test('sessions_search works without a config file', async () => {
  const result = await callTool(client, 'sessions_search', {
    query: 'peer-mcp-fixture',
  });
  expect(result.isError).not.toBe(true);
  expect(toolText(result)).toContain(state.alphaSessionId);
  expect(toolText(result)).toContain('local');
});

test('sessions_compare works with omitted server arguments', async () => {
  const result = await callTool(client, 'sessions_compare', {
    session_a: state.alphaSessionId,
    session_b: state.alphaSessionId,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toMatchObject({
    a: { server: 'local' },
    b: { server: 'local' },
  });
});
