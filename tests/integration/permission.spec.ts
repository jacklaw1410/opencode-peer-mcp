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

test('permission denies prompt-first creation by default', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'beta',
    directory: `${ROOT}/work`,
    title: 'should-not-be-created',
    prompt: 'should-not-run',
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('Write denied');
});

test('permission allows create-and-prompt through the write wildcard', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'allowed-write-fixture',
    prompt: 'allowed-write-fixture',
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toMatchObject({ created: true });
});

test('permission denies session_prompt on a non-allowlisted session', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'beta',
    session_id: state.betaSessionId,
    prompt: 'should-not-run',
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('Write denied');
});

test('permission denies session_interrupt on a non-allowlisted session', async () => {
  const result = await callTool(client, 'session_interrupt', {
    server: 'beta',
    session_id: state.betaSessionId,
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('Write denied');
});

test('permission allows session_interrupt through the write wildcard', async () => {
  const created = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'interrupt-via-wildcard',
    prompt: 'interrupt-via-wildcard',
  });
  expect(created.isError).not.toBe(true);
  const { session_id: sessionId } = JSON.parse(toolText(created)) as {
    session_id?: string;
  };
  expect(sessionId).toBeDefined();

  const result = await callTool(client, 'session_interrupt', {
    server: 'alpha',
    session_id: sessionId,
  });
  expect(result.isError).not.toBe(true);
});
