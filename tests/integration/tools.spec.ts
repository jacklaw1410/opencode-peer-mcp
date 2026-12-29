import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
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
  const created = await callTool(client, 'session_prompt', {
    server: 'write',
    directory: `${ROOT}/work`,
    title,
    prompt: `create ${title}`,
  });
  expect(created.isError).not.toBe(true);
  const sessionId = (JSON.parse(toolText(created)) as { session_id?: string })
    .session_id;
  expect(sessionId).toBeDefined();
  return sessionId as string;
}

async function withStubPeer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
  run: (client: Client, requests: string[]) => Promise<void>,
): Promise<void> {
  const requests: string[] = [];
  const stub = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    handler(request, response);
  });
  await new Promise<void>((resolve) => {
    stub.listen(0, '127.0.0.1', resolve);
  });
  const address = stub.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Stub peer did not bind a TCP port');
  }

  const configPath = `${ROOT}/stub-servers.yaml`;
  await writeFile(
    configPath,
    [
      'servers:',
      '  - id: stub',
      '    description: Deterministic partial-failure peer',
      `    url: http://127.0.0.1:${address.port}`,
      '    password_env: STUB_PASSWORD',
      '    allowlist:',
      "      - '*'",
      '',
    ].join('\n'),
    'utf8',
  );

  const stubClient = await connectClient({
    OPENCODE_PEER_MCP_CONFIG: configPath,
    STUB_PASSWORD: 'stub-pass',
  });
  try {
    await run(stubClient, requests);
  } finally {
    await stubClient.close();
    await new Promise<void>((resolve, reject) => {
      stub.close((error) => (error ? reject(error) : resolve()));
    });
  }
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

test('session_prompt creation with model uses that model', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'model-session',
    model: { providerID: 'fixture', id: 'fixture-model' },
    prompt: 'model-session',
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
  const parsed = JSON.parse(toolText(session)) as {
    data?: { model?: { providerID: string; id: string } };
  };
  expect(parsed.data?.model).toMatchObject({
    providerID: 'fixture',
    id: 'fixture-model',
  });
});

test('session_prompt creation without model keeps server default', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    directory: `${ROOT}/work`,
    title: 'default-model-session',
    prompt: 'default-model-session',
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
  const parsed = JSON.parse(toolText(session)) as {
    data?: { model?: unknown };
  };
  expect(parsed.data?.model).toBeUndefined();
});

test('session_update moves the session before changing its model', async () => {
  const sessionId = await createWriteSession('session-update-fixture');

  const directory = `${ROOT}/scratch`;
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
    unchanged: [],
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
  const directory = `${ROOT}/scratch`;

  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    directory,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['directory'],
    unchanged: [],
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
      result: 'success: applied=directory; unchanged=none',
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
    unchanged: [],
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
    unchanged: [],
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

test('session_update changes only the title', async () => {
  const created = await callTool(client, 'session_prompt', {
    server: 'write',
    directory: `${ROOT}/work`,
    title: 'title before update',
    model: { providerID: 'fixture', id: 'fixture-model' },
    prompt: 'title before update',
  });
  expect(created.isError).not.toBe(true);
  const sessionId = (JSON.parse(toolText(created)) as { session_id?: string })
    .session_id;
  expect(sessionId).toBeDefined();

  const title = 'title after update';
  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId as string,
    title,
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toEqual({
    session_id: sessionId,
    updated: ['title'],
    unchanged: [],
  });

  const updated = await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) => text.includes(`"title": "${title}"`),
  );
  expect(updated.isError).not.toBe(true);
  const body = JSON.parse(toolText(updated)) as {
    data?: {
      title?: string;
      location?: { directory?: string };
      time?: { archived?: number };
      model?: { providerID?: string; id?: string };
    };
  };
  expect(body.data?.title).toBe(title);
  expect(body.data?.location?.directory).toBe(`${ROOT}/work`);
  expect(body.data?.time?.archived).toBeUndefined();
  expect(body.data?.model).toMatchObject({
    providerID: 'fixture',
    id: 'fixture-model',
  });
});

test('session_update repeats without writing when fields already match', async () => {
  const sessionId = await createWriteSession('session-update-repeat');
  const title = 'repeat target';

  const first = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    title,
  });
  expect(first.isError).not.toBe(true);
  expect(JSON.parse(toolText(first))).toEqual({
    session_id: sessionId,
    updated: ['title'],
    unchanged: [],
  });
  await pollTool(
    client,
    'session_get',
    { server: 'write', session_id: sessionId },
    (text) => text.includes(`"title": "${title}"`),
  );

  const repeat = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    title,
  });
  expect(repeat.isError).not.toBe(true);
  expect(JSON.parse(toolText(repeat))).toEqual({
    session_id: sessionId,
    updated: [],
    unchanged: ['title'],
  });

  const updated = await callTool(client, 'session_get', {
    server: 'write',
    session_id: sessionId,
  });
  expect(updated.isError).not.toBe(true);
  expect(JSON.parse(toolText(updated))).toMatchObject({
    data: { id: sessionId, title },
  });

  const entries = await auditEntries();
  expect(entries).toContainEqual(
    expect.objectContaining({
      server: 'write',
      session: sessionId,
      tool: 'session_update',
      allowlistDecision: 'allowed',
      result: 'success: applied=none; unchanged=title',
    }),
  );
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
    unchanged: [],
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
    unchanged: [],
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

  const literalSession = await callTool(client, 'session_update', {
    server: 'beta',
    session_id: 'create',
    model: { providerID: 'fixture', id: 'fixture-model' },
  });
  expect(literalSession.isError).toBe(true);
  expect(toolText(literalSession)).toMatch(
    /Write denied: session not allowlisted/,
  );
});

test('session_update reports a read failure before any write', async () => {
  const sessionId = 'ses_missing';
  const result = await callTool(client, 'session_update', {
    server: 'write',
    session_id: sessionId,
    directory: `${ROOT}/scratch`,
  });
  expect(result.isError).toBe(true);
  const text = toolText(result);
  expect(text).toContain(sessionId);
  expect(text).toContain('read failed');
  expect(text).toContain('applied: none');
  expect(text).toContain('unchanged: none');
  expect(text).toContain('not attempted: directory');
  expect(text).toContain('no writes were attempted');
  expect(text).toContain('retrying is safe');

  const entries = await auditEntries();
  expect(entries).toContainEqual(
    expect.objectContaining({
      server: 'write',
      session: sessionId,
      tool: 'session_update',
      allowlistDecision: 'allowed',
      level: 'error',
      result: expect.stringContaining(
        'error: read failed; applied=none; unchanged=none; not_attempted=directory; no writes were attempted; retrying is safe:',
      ),
    }),
  );
});

test('session_update reports an applied move when the model step fails', async () => {
  await withStubPeer(
    (request, response) => {
      if (
        request.method === 'GET' &&
        request.url === '/api/session/sess_move_then_model'
      ) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({ data: { location: { directory: `${ROOT}/work` } } }),
        );
        return;
      }
      if (
        request.method === 'POST' &&
        request.url === '/api/session/sess_move_then_model/move'
      ) {
        response.writeHead(204);
        response.end();
        return;
      }
      if (
        request.method === 'POST' &&
        request.url === '/api/session/sess_move_then_model/model'
      ) {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            message: 'Invalid model: fixture/no-such-model',
          }),
        );
        return;
      }
      response.writeHead(404);
      response.end();
    },
    async (stubClient, requests) => {
      const sessionId = 'sess_move_then_model';
      const result = await callTool(stubClient, 'session_update', {
        server: 'stub',
        session_id: sessionId,
        directory: `${ROOT}/stub-alt`,
        model: { providerID: 'fixture', id: 'no-such-model' },
      });

      expect(result.isError).toBe(true);
      const text = toolText(result);
      expect(text).toContain(sessionId);
      expect(text).toContain('failed at model');
      expect(text).toContain('failed fields: model');
      expect(text).toContain('applied: directory');
      expect(text).toContain('unchanged: none');
      expect(text).toContain('not attempted: none');
      expect(text).toContain('no rollback was performed');
      expect(text).toContain('retrying is safe');
      expect(requests).toEqual([
        `GET /api/session/${sessionId}`,
        `POST /api/session/${sessionId}/move`,
        `POST /api/session/${sessionId}/model`,
      ]);

      const entries = await auditEntries();
      expect(entries).toContainEqual(
        expect.objectContaining({
          server: 'stub',
          session: sessionId,
          tool: 'session_update',
          allowlistDecision: 'allowed',
          result: expect.stringContaining(
            'partial: failed=model; applied=directory; unchanged=none; not_attempted=none; model update failed: HTTP 400:',
          ),
        }),
      );
    },
  );
});

test('session_update reports an applied move when the metadata patch fails', async () => {
  await withStubPeer(
    (request, response) => {
      if (
        request.method === 'GET' &&
        request.url === '/api/session/sess_move_then_metadata'
      ) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({ data: { location: { directory: `${ROOT}/work` } } }),
        );
        return;
      }
      if (
        request.method === 'POST' &&
        request.url === '/api/session/sess_move_then_metadata/move'
      ) {
        response.writeHead(204);
        response.end();
        return;
      }
      if (
        request.method === 'PATCH' &&
        request.url === '/api/session/sess_move_then_metadata'
      ) {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ message: 'Invalid title' }));
        return;
      }
      response.writeHead(404);
      response.end();
    },
    async (stubClient, requests) => {
      const sessionId = 'sess_move_then_metadata';
      const result = await callTool(stubClient, 'session_update', {
        server: 'stub',
        session_id: sessionId,
        directory: `${ROOT}/stub-alt`,
        title: 'new title',
        archived: true,
        model: { providerID: 'fixture', id: 'fixture-model' },
      });

      expect(result.isError).toBe(true);
      const text = toolText(result);
      expect(text).toContain(sessionId);
      expect(text).toContain('failed at metadata');
      expect(text).toContain('failed fields: title, archived');
      expect(text).toContain('applied: directory');
      expect(text).toContain('unchanged: none');
      expect(text).toContain('not attempted: model');
      expect(text).toContain('no rollback was performed');
      expect(text).toContain('retrying is safe');
      expect(requests).toEqual([
        `GET /api/session/${sessionId}`,
        `POST /api/session/${sessionId}/move`,
        `PATCH /api/session/${sessionId}`,
      ]);

      const entries = await auditEntries();
      expect(entries).toContainEqual(
        expect.objectContaining({
          server: 'stub',
          session: sessionId,
          tool: 'session_update',
          allowlistDecision: 'allowed',
          result: expect.stringContaining(
            'partial: failed=title, archived; applied=directory; unchanged=none; not_attempted=model; metadata update failed: HTTP 400:',
          ),
        }),
      );
    },
  );
});
