import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { HttpClient } from '../../src/http.js';
import { Logger } from '../../src/logger.js';
import { createMcpServer } from '../../src/server.js';
import { PeerService } from '../../src/service.js';
import type { ResolvedServer } from '../../src/types.js';
import { callTool, connectClient, pollTool, toolText } from './client.js';
import { FIXTURE_REPLY } from './fixture-model.js';
import { ROOT, readState } from './fixtures.js';

const state = readState();

let client: Client;
beforeAll(async () => {
  client = await connectClient();
});
afterAll(async () => {
  await client.close();
});

test('session_prompt on alpha returns the fixed reply in session_messages', async () => {
  const callerSessionId = 'ses_integration_caller';
  const prompt = await callTool(
    client,
    'session_prompt',
    {
      server: 'alpha',
      session_id: state.alphaSessionId,
      prompt: 'hello from fixture test',
    },
    { 'ai.opencode/sessionID': callerSessionId },
  );
  expect(prompt.isError).not.toBe(true);

  const messages = await pollTool(
    client,
    'session_messages',
    { server: 'alpha', session_id: state.alphaSessionId },
    (text) => text.includes(FIXTURE_REPLY),
  );
  expect(messages.isError).not.toBe(true);
  expect(toolText(messages)).toContain(FIXTURE_REPLY);
  expect(toolText(messages)).toContain(
    `[opencode-peer-mcp] session=${callerSessionId}`,
  );
});

test('session_prompt with wait_for returns the assistant reply', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: 'hello await from fixture test',
    wait_for: 10000,
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    awaited: boolean;
    timed_out: boolean;
    message: {
      type: string;
      content?: Array<{ type: string; text: string }>;
    } | null;
  };
  expect(parsed.awaited).toBe(true);
  expect(parsed.timed_out).toBe(false);
  expect(parsed.message).not.toBeNull();
});

test('session_schedule sends the prompt only after the delay', async () => {
  const marker = `scheduled marker ${Date.now()}`;
  const callerSessionId = 'ses_scheduled_caller';
  const startedAt = Date.now();
  const result = await callTool(
    client,
    'session_schedule',
    {
      server: 'alpha',
      session_id: state.alphaSessionId,
      prompt: marker,
      delay: '3s',
    },
    { 'ai.opencode/sessionID': callerSessionId },
  );
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    scheduled: boolean;
    delay_ms: number;
  };
  expect(parsed.scheduled).toBe(true);
  expect(parsed.delay_ms).toBe(3000);

  const before = await callTool(client, 'session_messages', {
    server: 'alpha',
    session_id: state.alphaSessionId,
  });
  expect(toolText(before)).not.toContain(marker);

  const after = await pollTool(
    client,
    'session_messages',
    { server: 'alpha', session_id: state.alphaSessionId },
    (text) => text.includes(marker),
    10000,
  );
  expect(toolText(after)).toContain(marker);
  expect(toolText(after)).toContain(
    `[opencode-peer-mcp] session=${callerSessionId}`,
  );
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(3000);
});

test('scripted edit on alpha appears in session_diff', async () => {
  const target = `${ROOT}/work/edited.txt`;
  const prompt = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: `fixture-edit: ${target}`,
  });
  expect(prompt.isError).not.toBe(true);

  const diff = await pollTool(
    client,
    'session_diff',
    { server: 'alpha', session_id: state.alphaSessionId },
    (text) => text.includes('edited.txt'),
  );
  expect(diff.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(diff)) as {
    data: Array<{ file: string; status: string; additions: number }>;
  };
  expect(parsed.data).toEqual([
    expect.objectContaining({
      file: 'edited.txt',
      status: 'added',
      additions: 1,
    }),
  ]);
  expect(readFileSync(target, 'utf8')).toBe('written by fixture-edit\n');
});

function auditEntries(): Array<Record<string, unknown>> {
  return readFileSync(`${ROOT}/audit.log`, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

test('session_prompt creates in an explicit directory with creation options and waits', async () => {
  const directory = `${ROOT}/alt`;
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    prompt: 'hello created session',
    directory,
    title: 'created title',
    agent: 'build',
    model: { providerID: 'fixture', id: 'fixture-model' },
    wait_for: 10000,
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    awaited: boolean;
    timed_out: boolean;
    message: { type: string } | null;
    session_id: string;
    created: boolean;
  };
  expect(parsed.created).toBe(true);
  expect(parsed.session_id).toEqual(expect.any(String));
  expect(parsed.awaited).toBe(true);
  expect(parsed.timed_out).toBe(false);
  expect(parsed.message).not.toBeNull();

  const session = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: parsed.session_id,
  });
  expect(session.isError).not.toBe(true);
  const sessionData = JSON.parse(toolText(session)) as {
    data: { title?: string; location?: { directory?: string } };
  };
  expect(sessionData.data.location?.directory).toBe(directory);
  expect(sessionData.data.title).toBe('created title');

  const messages = await pollTool(
    client,
    'session_messages',
    { server: 'alpha', session_id: parsed.session_id },
    (text) => text.includes(FIXTURE_REPLY),
  );
  expect(toolText(messages)).toContain(FIXTURE_REPLY);

  expect(auditEntries()).toContainEqual(
    expect.objectContaining({
      server: 'alpha',
      session: parsed.session_id,
      tool: 'session_prompt',
      created: true,
      result: 'success',
    }),
  );
});

test('session_prompt creates in the server default directory when directory is omitted', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    prompt: 'hello default directory',
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    session_id: string;
    created: boolean;
  };
  expect(parsed.created).toBe(true);

  const session = await callTool(client, 'session_get', {
    server: 'alpha',
    session_id: parsed.session_id,
  });
  const sessionData = JSON.parse(toolText(session)) as {
    data: { location?: { directory?: string } };
  };
  expect(sessionData.data.location?.directory).toBe(`${ROOT}/work`);
});

test('session_prompt moves and applies the model to an existing session before prompting', async () => {
  const created = await callTool(client, 'session_create', {
    server: 'write',
    directory: `${ROOT}/work`,
  });
  expect(created.isError).not.toBe(true);
  const sessionId = (JSON.parse(toolText(created)) as { data: { id: string } })
    .data.id;

  const result = await callTool(client, 'session_prompt', {
    server: 'write',
    session_id: sessionId,
    prompt: 'moved and modeled session',
    directory: `${ROOT}/alt`,
    model: { providerID: 'fixture', id: 'fixture-model' },
    wait_for: 10000,
  });
  expect(result.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(result)) as {
    awaited: boolean;
    session_id: string;
    created: boolean;
    message: { type: string } | null;
  };
  expect(parsed.session_id).toBe(sessionId);
  expect(parsed.created).toBe(false);
  expect(parsed.awaited).toBe(true);
  expect(parsed.message).not.toBeNull();

  const session = await callTool(client, 'session_get', {
    server: 'write',
    session_id: sessionId,
  });
  const sessionData = JSON.parse(toolText(session)) as {
    data: { location?: { directory?: string } };
  };
  expect(sessionData.data.location?.directory).toBe(`${ROOT}/alt`);

  const messages = await pollTool(
    client,
    'session_messages',
    { server: 'write', session_id: sessionId },
    (text) => text.includes(FIXTURE_REPLY),
  );
  expect(toolText(messages)).toContain(FIXTURE_REPLY);
});

for (const [name, options] of [
  ['title', { title: 'not allowed' }],
  ['agent', { agent: 'build' }],
] as const) {
  test(`session_prompt rejects ${name} together with session_id`, async () => {
    const result = await callTool(client, 'session_prompt', {
      server: 'alpha',
      session_id: state.alphaSessionId,
      prompt: 'nope',
      ...options,
    });
    expect(result.isError).toBe(true);
    expect(toolText(result)).toContain('create a new session');
  });
}

test('session_prompt reports created:false for an existing allowlisted session', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: 'existing session shape',
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(toolText(result))).toMatchObject({
    session_id: state.alphaSessionId,
    created: false,
  });
});

test('the create token authorizes the first prompt but not later prompts to that session', async () => {
  const created = await callTool(client, 'session_prompt', {
    server: 'alpha',
    prompt: 'first prompt from create token',
  });
  expect(created.isError).not.toBe(true);
  const parsed = JSON.parse(toolText(created)) as { session_id: string };
  expect(parsed.session_id).toEqual(expect.any(String));

  const again = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: parsed.session_id,
    prompt: 'second prompt from create token',
  });
  expect(again.isError).toBe(true);
  expect(toolText(again)).toContain('Write denied: session not allowlisted');
});

test('the create token does not authorize an existing session id "create"', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: 'create',
    prompt: 'should not reach an existing session',
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('Write denied: session not allowlisted');
});

test('create denial on a non-allowlisted server records __create__ with created:false', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'beta',
    prompt: 'should not create',
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('Write denied');
  expect(auditEntries()).toContainEqual(
    expect.objectContaining({
      server: 'beta',
      session: '__create__',
      tool: 'session_prompt',
      created: false,
      result: 'denied',
    }),
  );
});

test('session_interrupt stops a slow prompt and the session goes idle', async () => {
  const prompt = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: 'fixture-slow',
  });
  expect(prompt.isError).not.toBe(true);

  const busy = await pollTool(
    client,
    'session_status',
    { server: 'alpha', session_id: state.alphaSessionId },
    (text) => text.includes('"busy"'),
  );
  expect(toolText(busy)).toContain('"busy"');

  const interrupt = await callTool(client, 'session_interrupt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
  });
  expect(interrupt.isError).not.toBe(true);

  const idle = await pollTool(
    client,
    'session_status',
    { server: 'alpha', session_id: state.alphaSessionId },
    (text) => text.includes('"idle"'),
  );
  expect(toolText(idle)).toContain('"idle"');
});

describe('stub server failure paths', () => {
  let httpServer: Server;
  let server: ResolvedServer;
  let auditDir: string;
  let auditPath: string;
  let requests: string[];
  let failCreate = false;
  let failPrompt = false;
  let failMove = false;
  let failModel = false;

  beforeAll(async () => {
    httpServer = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      requests.push(req.url ?? '');
      if (req.method === 'POST' && req.url === '/api/session') {
        if (failCreate) {
          res.statusCode = 500;
          res.end('create failed');
          return;
        }
        res.end(JSON.stringify({ data: { id: 'created-session' } }));
        return;
      }
      if (req.method === 'POST' && req.url?.endsWith('/move')) {
        if (failMove) {
          res.statusCode = 500;
          res.end('move failed');
          return;
        }
        res.end(JSON.stringify({ data: {} }));
        return;
      }
      if (req.method === 'POST' && req.url?.endsWith('/model')) {
        if (failModel) {
          res.statusCode = 500;
          res.end('model failed');
          return;
        }
        res.end(JSON.stringify({ data: {} }));
        return;
      }
      if (req.method === 'POST' && req.url?.endsWith('/prompt')) {
        if (failPrompt) {
          res.statusCode = 500;
          res.end('prompt failed');
          return;
        }
        res.end(JSON.stringify({ data: { id: 'msg-1' } }));
        return;
      }
      res.statusCode = 404;
      res.end('not found');
    });
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    const { port } = httpServer.address() as AddressInfo;
    server = {
      id: 'fake',
      url: `http://127.0.0.1:${port}/`,
      username: '',
      password: '',
      timeoutMs: 5000,
      allowlist: ['*'],
    };
    auditDir = await mkdtemp(path.join(tmpdir(), 'peer-mcp-prompt-failure-'));
    auditPath = path.join(auditDir, 'audit.log');
  });

  beforeEach(async () => {
    requests = [];
    failCreate = false;
    failPrompt = false;
    failMove = false;
    failModel = false;
    await writeFile(auditPath, '');
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
    await rm(auditDir, { recursive: true, force: true });
  });

  async function callStub(
    args: Record<string, unknown>,
  ): Promise<{ isError?: boolean; text: string }> {
    const service = new PeerService({
      servers: [server],
      http: new HttpClient(),
      writable: true,
      logger: new Logger(auditPath),
    });
    const mcp = createMcpServer(service);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await mcp.connect(serverTransport);
    const stubClient = new Client({ name: 'test', version: '1.0.0' });
    await stubClient.connect(clientTransport);
    const result = await stubClient.callTool({
      name: 'session_prompt',
      arguments: args,
    });
    const text = (result.content as Array<{ text: string }>)
      .map((item) => item.text)
      .join('');
    await stubClient.close();
    await mcp.close();
    return { isError: result.isError === true, text };
  }

  async function auditLines(): Promise<Array<Record<string, unknown>>> {
    const content = await readFile(auditPath, 'utf8');
    if (content.trim() === '') return [];
    return content
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  test('a prompt failure after create includes the created session id and logs created:true', async () => {
    failPrompt = true;

    const result = await callStub({ server: 'fake', prompt: 'hello' });

    expect(result.isError).toBe(true);
    expect(result.text).toContain(
      'Prompt failed for created session created-session',
    );

    const entries = await auditLines();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      server: 'fake',
      session: 'created-session',
      tool: 'session_prompt',
      created: true,
    });
    expect(entries[0]?.session).not.toBe('__create__');
  });

  test('a create HTTP failure logs __create__ with created:false', async () => {
    failCreate = true;

    const result = await callStub({ server: 'fake', prompt: 'hello' });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('create failed');

    const entries = await auditLines();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      server: 'fake',
      session: '__create__',
      tool: 'session_prompt',
      created: false,
      result: expect.stringContaining('create failed'),
    });
  });

  test('a move failure does not send the prompt and logs created:false', async () => {
    failMove = true;

    const result = await callStub({
      server: 'fake',
      session_id: 'existing-session',
      prompt: 'hello',
      directory: '/tmp/moved',
    });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('Failed to move session existing-session');
    expect(requests).toEqual(['/api/session/existing-session/move']);
    const entries = await auditLines();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      session: 'existing-session',
      created: false,
      result: expect.stringContaining('Failed to move session'),
    });
  });

  test('a model failure does not send the prompt and logs created:false', async () => {
    failModel = true;

    const result = await callStub({
      server: 'fake',
      session_id: 'existing-session',
      prompt: 'hello',
      model: { providerID: 'fixture', id: 'fixture-model' },
    });

    expect(result.isError).toBe(true);
    expect(result.text).toContain(
      'Failed to set model for session existing-session',
    );
    expect(requests).toEqual(['/api/session/existing-session/model']);
    const entries = await auditLines();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      session: 'existing-session',
      created: false,
      result: expect.stringContaining('Failed to set model'),
    });
  });
});
