import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { callTool, connectClient, toolText } from './client.js';
import { ROOT, readState } from './fixtures.js';

const state = readState();

let client: Client;
beforeAll(async () => {
  client = await connectClient();
});
afterAll(async () => {
  await client.close();
});

test('sessions_list finds the fixture session', async () => {
  const result = await callTool(client, 'sessions_list', {
    server: 'alpha',
    limit: 20,
    search: 'peer-mcp-fixture',
  });
  expect(result.isError).not.toBe(true);
  expect(toolText(result)).toContain('peer-mcp-fixture');
});

test('session_get returns the fixture session', async () => {
  const result = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: state.alphaSessionId,
  });
  expect(result.isError).not.toBe(true);
  expect(toolText(result)).toContain(state.alphaSessionId);
});

test('session_prompt creation places the session in the requested directory', async () => {
  const directory = `${ROOT}/scratch`;
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory,
    title: 'location-fixture',
    prompt: 'location-fixture',
  });
  expect(result.isError).not.toBe(true);
  const { session_id: sessionId } = JSON.parse(toolText(result)) as {
    session_id?: string;
  };
  expect(sessionId).toBeDefined();

  const session = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: sessionId,
  });
  expect(session.isError).not.toBe(true);
  const body = JSON.parse(toolText(session)) as {
    data?: { location?: { directory?: string } };
  };
  expect(body.data?.location?.directory).toBe(directory);
});

test('sessions_search spans both servers', async () => {
  const result = await callTool(client, 'sessions_search', {
    query: 'peer-mcp-fixture',
    limit: 20,
  });
  expect(result.isError).not.toBe(true);
  expect(toolText(result)).toContain('alpha');
  expect(toolText(result)).toContain('beta');
});

test('omitting the server fails clearly when multiple servers are available', async () => {
  const result = await callTool(client, 'sessions_list', {});
  expect(result.isError).toBe(true);
  expect(toolText(result)).toMatch(
    /Multiple servers are available: alpha, beta, write\. Pass the "server" argument to choose one\./,
  );
});

test('sessions_compare returns both sessions', async () => {
  const result = await callTool(client, 'sessions_compare', {
    server_a: 'alpha',
    session_a: state.alphaSessionId,
    server_b: 'beta',
    session_b: state.betaSessionId,
  });
  expect(result.isError).not.toBe(true);
  expect(toolText(result)).toContain('alpha');
  expect(toolText(result)).toContain('beta');
});

test('session_prompt creation does not fall back when the directory does not exist', async () => {
  const directory = `${ROOT}/archive/old`;
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory,
    title: 'missing-location-fixture',
    prompt: 'missing-location-fixture',
  });
  expect(result.isError).toBe(true);
  const text = toolText(result);
  expect(text).toContain('Location not found');
  const match = text.match(/created session (\S+):/);
  expect(match).not.toBeNull();
  const sessionId = match?.[1] as string;

  const session = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: sessionId,
  });
  expect(session.isError).not.toBe(true);
  const body = JSON.parse(toolText(session)) as {
    data?: { location?: { directory?: string } };
  };
  expect(body.data?.location?.directory).toBe(directory);
});

test('session_status reports both fixture sessions as idle', async () => {
  for (const [server, sessionId] of [
    ['alpha', state.alphaSessionId],
    ['beta', state.betaSessionId],
  ] as const) {
    const result = await callTool(client, 'session_status', {
      server,
      session_id: sessionId,
    });
    expect(result.isError).not.toBe(true);
    expect(JSON.parse(toolText(result))).toMatchObject({
      status: 'idle',
      session: { data: { id: sessionId } },
    });
  }
});

test('session_messages and session_diff are empty on a fresh fixture session', async () => {
  const messages = await callTool(client, 'session_messages', {
    server: 'beta',
    session_id: state.betaSessionId,
  });
  expect(messages.isError).not.toBe(true);
  expect(JSON.parse(toolText(messages))).toMatchObject({ data: [] });

  const diff = await callTool(client, 'session_diff', {
    server: 'beta',
    session_id: state.betaSessionId,
  });
  expect(diff.isError).not.toBe(true);
  expect(JSON.parse(toolText(diff))).toEqual({ data: [] });
});
