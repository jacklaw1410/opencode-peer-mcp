import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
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

test('session_prompt rejects session_id and directory together', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: 'nope',
    directory: `${ROOT}/alt`,
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('session_id and directory');
});

test('session_prompt rejects creation options together with session_id', async () => {
  const result = await callTool(client, 'session_prompt', {
    server: 'alpha',
    session_id: state.alphaSessionId,
    prompt: 'nope',
    title: 'not allowed',
  });
  expect(result.isError).toBe(true);
  expect(toolText(result)).toContain('create a new session');
});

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
