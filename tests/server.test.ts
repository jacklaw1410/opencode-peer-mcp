import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, mock } from 'bun:test';
import { createMcpServer } from '../src/server.js';

async function connect(service: unknown) {
  const server = createMcpServer(service as never);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client(
    { name: 'test', version: '1.0.0' },
    { capabilities: {} },
  );
  await client.connect(clientTransport);
  return { client, server };
}

describe('createMcpServer', () => {
  it('registers the bootstrap tools and serves servers_list', async () => {
    const service = {
      listServers: mock(() => [
        {
          id: 'local',
          url: 'http://example.test',
          timeoutMs: 1,
          allowlist: [],
        },
      ]),
      listSessions: mock(),
      getSession: mock(),
      getServer: mock(() => ({
        id: 'local',
        url: 'http://example.test',
        timeoutMs: 1,
        allowlist: [],
      })),
    };
    const server = createMcpServer(service as never);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(clientTransport);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual([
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
    ]);

    for (const name of [
      'session_prompt',
      'session_update',
      'session_interrupt',
      'session_schedule',
    ]) {
      const tool = tools.tools.find((item) => item.name === name);
      expect(Object.keys(tool?.inputSchema.properties ?? {})).not.toContain(
        'allowed',
      );
    }

    const updateTool = tools.tools.find(
      (tool) => tool.name === 'session_update',
    );
    expect(updateTool?.inputSchema.description).toContain(
      'directory, title, archived, model, or a combination',
    );
    expect(Object.keys(updateTool?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['directory', 'title', 'archived', 'model']),
    );

    for (const name of ['session_status', 'session_interrupt']) {
      const tool = tools.tools.find((item) => item.name === name);
      expect(tool?.description).toContain(
        'Omit the server argument when exactly one server is available.',
      );
    }
    const statusTool = tools.tools.find(
      (tool) => tool.name === 'session_status',
    );
    expect(statusTool?.description).toContain('time.busy > time.idle');
    expect(statusTool?.description).toContain('otherwise idle');
    const interruptTool = tools.tools.find(
      (tool) => tool.name === 'session_interrupt',
    );
    expect(interruptTool?.description).toContain('Write denied:');
    expect(interruptTool?.description).toContain('null');

    const result = await client.callTool({
      name: 'servers_list',
      arguments: {},
    });
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify(service.listServers(), null, 2) },
    ]);

    await client.close();
    await server.close();
  });
});

describe('empty action response', () => {
  it('serializes an undefined service response as JSON null', async () => {
    const { client, server } = await connect({
      interruptSession: mock(async () => undefined),
    });

    const result = await client.callTool({
      name: 'session_interrupt',
      arguments: { server: 'local', session_id: 'session-1' },
    });

    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: 'null' }]);

    await client.close();
    await server.close();
  });
});

describe('session_prompt creation model parameter', () => {
  it('accepts a Model.Ref object and rejects a bare string', async () => {
    const service = {
      promptSession: mock(() => ({ session_id: 'created', created: true })),
    };
    const server = createMcpServer(service as never);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(clientTransport);

    const ok = await client.callTool({
      name: 'session_prompt',
      arguments: {
        server: 'local',
        prompt: 'hello',
        directory: '/tmp/work',
        model: { providerID: 'fixture', id: 'fixture-model' },
      },
    });
    expect(ok.isError).not.toBe(true);

    const bad = await client.callTool({
      name: 'session_prompt',
      arguments: {
        server: 'local',
        prompt: 'hello',
        directory: '/tmp/work',
        model: 'fixture/fixture-model',
      },
    });
    expect(bad.isError).toBe(true);

    const none = await client.callTool({
      name: 'session_prompt',
      arguments: {
        server: 'local',
        prompt: 'hello',
        directory: '/tmp/work',
      },
    });
    expect(none.isError).not.toBe(true);

    await client.close();
    await server.close();
  });
});

describe('session_update', () => {
  it('forwards directory and model updates', async () => {
    const updateSession = mock(() => ({
      session_id: 'session-1',
      updated: ['directory', 'model'],
    }));
    const { client, server } = await connect({ updateSession });
    const model = { providerID: 'fixture', id: 'fixture-model' };

    const result = await client.callTool({
      name: 'session_update',
      arguments: {
        server: 'local',
        session_id: 'session-1',
        directory: '/tmp/alt',
        title: 'new title',
        archived: false,
        model,
      },
    });

    expect(result.isError).not.toBe(true);
    expect(updateSession).toHaveBeenCalledWith('local', 'session-1', {
      directory: '/tmp/alt',
      title: 'new title',
      archived: false,
      model,
    });

    await client.close();
    await server.close();
  });

  it('rejects a call when neither update is given', async () => {
    const updateSession = mock();
    const { client, server } = await connect({ updateSession });

    const result = await client.callTool({
      name: 'session_update',
      arguments: { server: 'local', session_id: 'session-1' },
    });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: 'text',
        text: expect.stringContaining(
          'session_update requires at least one of directory, title, archived, or model.',
        ),
      },
    ]);
    expect(updateSession).not.toHaveBeenCalled();

    await client.close();
    await server.close();
  });
});

describe('optional server argument', () => {
  it('accepts an omitted server and forwards it as undefined', async () => {
    const service = {
      listSessions: mock(async () => ({ data: [] })),
    };
    const server = createMcpServer(service as never);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(clientTransport);

    const result = await client.callTool({
      name: 'sessions_list',
      arguments: { limit: 5 },
    });

    expect(result.isError).not.toBe(true);
    expect(service.listSessions).toHaveBeenCalledWith(undefined, {
      limit: 5,
      directory: undefined,
      order: undefined,
      search: undefined,
      archived: undefined,
      parentId: undefined,
      cursor: undefined,
      project: undefined,
      subpath: undefined,
    });

    await client.close();
    await server.close();
  });

  it('returns the multiple-server error from the service', async () => {
    const service = {
      listSessions: mock(async () => {
        throw new Error(
          'Multiple servers are available: alpha, beta. Pass the "server" argument to choose one.',
        );
      }),
    };
    const server = createMcpServer(service as never);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(clientTransport);

    const result = await client.callTool({
      name: 'sessions_list',
      arguments: {},
    });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: 'text',
        text: 'Multiple servers are available: alpha, beta. Pass the "server" argument to choose one.',
      },
    ]);

    await client.close();
    await server.close();
  });
});

describe('prompt signature metadata', () => {
  it('passes the caller session id to session_prompt', async () => {
    const promptSession = mock(() => ({ data: { id: 'msg-1' } }));
    const { client, server } = await connect({ promptSession });

    await client.callTool({
      name: 'session_prompt',
      arguments: {
        server: 'local',
        session_id: 'session-1',
        prompt: 'hello',
      },
      _meta: { 'ai.opencode/sessionID': 'ses_caller' },
    });

    expect(promptSession).toHaveBeenCalledWith(
      'local',
      'session-1',
      'hello',
      expect.objectContaining({ callerSessionId: 'ses_caller' }),
    );

    await client.close();
    await server.close();
  });

  it('forwards create-and-prompt options with an omitted session_id', async () => {
    const promptSession = mock(() => ({
      session_id: 'created',
      created: true,
    }));
    const { client, server } = await connect({ promptSession });
    const model = { providerID: 'fixture', id: 'fixture-model' };

    await client.callTool({
      name: 'session_prompt',
      arguments: {
        server: 'local',
        prompt: 'hello',
        directory: '/tmp/work',
        title: 'new title',
        agent: 'build',
        model,
      },
    });

    expect(promptSession).toHaveBeenCalledWith(
      'local',
      undefined,
      'hello',
      expect.objectContaining({
        directory: '/tmp/work',
        title: 'new title',
        agent: 'build',
        model,
      }),
    );

    await client.close();
    await server.close();
  });

  it('passes the caller session id to session_schedule', async () => {
    const schedulePrompt = mock(() => ({
      scheduled: true,
      fires_at: '2026-01-01T00:00:00.000Z',
      delay_ms: 5000,
    }));
    const { client, server } = await connect({ schedulePrompt });

    await client.callTool({
      name: 'session_schedule',
      arguments: {
        server: 'local',
        session_id: 'session-1',
        prompt: 'hello',
        delay: '5s',
      },
      _meta: { 'ai.opencode/sessionID': 'ses_caller' },
    });

    expect(schedulePrompt).toHaveBeenCalledWith(
      'local',
      'session-1',
      'hello',
      '5s',
      expect.objectContaining({ callerSessionId: 'ses_caller' }),
    );

    await client.close();
    await server.close();
  });
});
