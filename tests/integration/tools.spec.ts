import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { callTool, connectClient, pollTool, toolText } from './client.js';
import { ROOT, SERVERS, readState } from './fixtures.js';

const state = readState();

async function auditEntries(): Promise<Array<Record<string, unknown>>> {
  const text = await readFile(`${ROOT}/audit.log`, 'utf8');
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

let client: Client;
beforeAll(async () => {
  client = await connectClient();
});
afterAll(async () => {
  await client.close();
});

async function createWriteSession(title: string): Promise<string> {
  const created = await callTool(client, 'session_create', {
    server: 'write',
    directory: `${ROOT}/work`,
    title,
  });
  expect(created.isError).not.toBe(true);
  const sessionId = (
    JSON.parse(toolText(created)) as { data?: { id?: string } }
  ).data?.id;
  expect(sessionId).toBeDefined();
  return sessionId as string;
}

test('lists the expected tools', async () => {
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name);
  const expected = [
    'servers_list',
    'server_get',
    'sessions_list',
    'session_get',
    'session_status',
    'session_messages',
    'session_diff',
    'sessions_search',
    'sessions_compare',
    'session_create',
    'session_prompt',
    'session_update',
    'session_interrupt',
    'session_schedule',
  ];
  expect(names).toEqual(expect.arrayContaining(expected));
  expect(names).toHaveLength(expected.length);
});

test('servers_list returns configured servers', async () => {
  const result = await callTool(client, 'servers_list', {});
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as Array<{
    id: string;
    description?: string;
  }>;
  expect(parsed.map((server) => server.id)).toEqual(['alpha', 'beta', 'write']);
  expect(parsed.map((server) => server.description)).toEqual([
    'General coding and repository work',
    'Data analysis, reporting, and dashboards',
    'Writable scratch environment for eval runs',
  ]);
});

test('server_get returns the details of alpha and beta', async () => {
  const alpha = await callTool(client, 'server_get', { server: 'alpha' });
  expect(alpha.isError).not.toBe(true);
  expect(JSON.parse(toolText(alpha))).toMatchObject({
    id: 'alpha',
    description: 'General coding and repository work',
    url: `http://127.0.0.1:${SERVERS.alpha.port}`,
  });

  const beta = await callTool(client, 'server_get', { server: 'beta' });
  expect(beta.isError).not.toBe(true);
  expect(JSON.parse(toolText(beta))).toMatchObject({
    id: 'beta',
    url: `http://127.0.0.1:${SERVERS.beta.port}`,
  });
});

test('session_create with model uses that model', async () => {
  const result = await callTool(client, 'session_create', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'model-session',
    model: { providerID: 'fixture', id: 'fixture-model' },
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    data?: { model?: { providerID: string; id: string } };
  };
  expect(parsed.data?.model).toMatchObject({
    providerID: 'fixture',
    id: 'fixture-model',
  });
});

test('session_create without model keeps server default', async () => {
  const result = await callTool(client, 'session_create', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'default-model-session',
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as { data?: { model?: unknown } };
  expect(parsed.data?.model).toBeUndefined();
});

test('session_update moves the session before changing its model', async () => {
  const sessionId = await createWriteSession('session-update-fixture');

  const directory = `${ROOT}/alt`;
  const model = { providerID: 'fixture', id: 'fixture-model' };
  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    directory,
    model,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['directory', 'model'],
  });

  const updated = await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) => text.includes(`"directory": "${directory}"`),
  );
  expect(updated.isError).not.toBe(true);
  expect(JSON.parse(toolText(updated))).toMatchObject({
    data: {
      id: sessionId,
      location: { directory },
      model: { providerID: 'fixture', id: 'fixture-model' },
    },
  });
});

test('session_update moves only the directory', async () => {
  const sessionId = await createWriteSession('session-update-move-only');
  const directory = `${ROOT}/alt`;

  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    directory,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['directory'],
  });

  const updated = await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) => text.includes(`"directory": "${directory}"`),
  );
  expect(updated.isError).not.toBe(true);
  expect(JSON.parse(toolText(updated))).toMatchObject({
    data: { id: sessionId, location: { directory } },
  });

  const entries = await auditEntries();
  expect(entries).toContainEqual(
    expect.objectContaining({
      server: 'write',
      session: sessionId,
      tool: 'session_update',
      allowlistDecision: 'allowed',
      result: 'success: applied=directory',
    }),
  );
});

test('session_update changes only the model', async () => {
  const sessionId = await createWriteSession('session-update-model-only');
  const model = {
    providerID: 'fixture',
    id: 'fixture-model',
    variant: 'default',
  };

  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    model,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['model'],
  });

  const updated = await callTool(client, 'session_get', {
    server: 'write',
    session_id: sessionId,
  });
  expect(updated.isError).not.toBe(true);
  expect(JSON.parse(toolText(updated))).toMatchObject({
    data: { id: sessionId, model },
  });
});

test('session_update allows an exact allowlisted session id', async () => {
  const model = {
    providerID: 'fixture',
    id: 'fixture-model',
    variant: 'default',
  };
  const result = await callTool(client, 'session_update', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    model,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: state.alphaSessionId,
    updated: ['model'],
  });

  const updated = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: state.alphaSessionId,
  });
  expect(updated.isError).not.toBe(true);
  expect(JSON.parse(toolText(updated))).toMatchObject({
    data: { id: state.alphaSessionId, model },
  });
});

test('session_update applies title and archived in one patch and restores', async () => {
  const sessionId = await createWriteSession('session-update-metadata');
  const title = 'renamed session';

  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    title,
    archived: true,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['title', 'archived'],
  });

  const archived = await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) =>
      text.includes(`"title": "${title}"`) && text.includes('"archived":'),
  );
  expect(archived.isError).not.toBe(true);
  const archivedBody = JSON.parse(toolText(archived)) as {
    data?: { title?: string; time?: { archived?: number } };
  };
  expect(archivedBody.data?.title).toBe(title);
  expect(typeof archivedBody.data?.time?.archived).toBe('number');

  const restored = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    archived: false,
  });
  expect(restored.isError).not.toBe(true);
  expect(JSON.parse(toolText(restored))).toEqual({
    session_id: sessionId,
    updated: ['archived'],
  });

  const afterRestore = await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) => !text.includes('"archived":'),
  );
  expect(afterRestore.isError).not.toBe(true);
  const restoredBody = JSON.parse(toolText(afterRestore)) as {
    data?: { title?: string; time?: { archived?: number } };
  };
  expect(restoredBody.data?.title).toBe(title);
  expect(restoredBody.data?.time?.archived).toBeUndefined();
});

test('session_update requires an update and uses the existing-session gate', async () => {
  const neither = await callTool(client, 'session_update', {
    server: 'write',
    session_id: state.writeSessionId,
  });
  expect(neither.isError).toBe(true);
  expect(toolText(neither)).toMatch(
    /at least one of directory, title, archived, or model/,
  );

  const notAllowlisted = await callTool(client, 'session_update', {
    server: 'beta',
    session_id: state.betaSessionId,
    model: { providerID: 'fixture', id: 'fixture-model' },
  });
  expect(notAllowlisted.isError).toBe(true);
  expect(toolText(notAllowlisted)).toMatch(
    /Write denied: session not allowlisted/,
  );

  const createToken = await callTool(client, 'session_update', {
    server: 'alpha',
    session_id: 'create',
    model: { providerID: 'fixture', id: 'fixture-model' },
  });
  expect(createToken.isError).toBe(true);
  expect(toolText(createToken)).toMatch(
    /Write denied: session not allowlisted/,
  );
});

test('session_update names the failed step and session id', async () => {
  const sessionId = 'ses_missing';
  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    directory: `${ROOT}/alt`,
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain(sessionId);
  expect(toolText(result)).toMatch(/directory update failed/);
});
