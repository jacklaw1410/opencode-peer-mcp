import { describe, expect, it, mock } from 'bun:test';
import { PeerService } from '../src/service.js';
import type { ResolvedServer } from '../src/types.js';

const servers: ResolvedServer[] = [
  {
    id: 'local',
    description: 'Local test server',
    url: 'http://example.test/',
    username: 'opencode',
    password: 'secret',
    timeoutMs: 1000,
    allowlist: ['session-1'],
  },
];

describe('PeerService', () => {
  describe('listServers', () => {
    it('lists servers without exposing secrets', () => {
      const http = { request: mock() };
      const service = new PeerService({ servers, http: http as never });
      expect(service.listServers()).toEqual([
        {
          id: 'local',
          description: 'Local test server',
          url: 'http://example.test/',
          timeoutMs: 1000,
          allowlist: ['session-1'],
        },
      ]);
    });

    it('returns one server with its description', () => {
      const http = { request: mock() };
      const service = new PeerService({ servers, http: http as never });
      expect(service.getServer('local')).toEqual({
        id: 'local',
        description: 'Local test server',
        url: 'http://example.test/',
        timeoutMs: 1000,
        allowlist: ['session-1'],
      });
    });

    it('returns the only server when the id is omitted', () => {
      const http = { request: mock() };
      const service = new PeerService({ servers, http: http as never });
      expect(service.getServer()).toMatchObject({ id: 'local' });
    });
  });

  describe('listSessions', () => {
    it('throws for an unknown server', async () => {
      const http = { request: mock() };
      const service = new PeerService({ servers, http: http as never });
      await expect(service.listSessions('missing')).rejects.toThrow(
        /Unknown server/,
      );
    });

    it('uses the only server when the server argument is omitted', async () => {
      const http = { request: mock(async () => ({ data: [] })) };
      const service = new PeerService({ servers, http: http as never });
      await service.listSessions(undefined);
      expect(http.request).toHaveBeenCalledWith(servers[0], '/api/session', {
        query: { limit: 50 },
      });
    });

    it('asks for a server when multiple are available', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers: [...servers, { ...servers[0]!, id: 'remote' }],
        http: http as never,
      });
      await expect(service.listSessions(undefined)).rejects.toThrow(
        /Multiple servers are available: local, remote\. Pass the "server" argument to choose one\./,
      );
      expect(http.request).not.toHaveBeenCalled();
    });

    it('reports when no servers are available', async () => {
      const http = { request: mock() };
      const service = new PeerService({ servers: [], http: http as never });
      await expect(service.listSessions(undefined)).rejects.toThrow(
        /No servers are available/,
      );
    });

    it('clamps session list limit and passes directory', async () => {
      const http = { request: mock(async () => ({ data: [] })) };
      const service = new PeerService({ servers, http: http as never });
      await service.listSessions('local', { limit: 500, directory: '/tmp' });
      expect(http.request).toHaveBeenCalledWith(servers[0], '/api/session', {
        query: { limit: 100, directory: '/tmp' },
      });
    });
  });

  describe('getSession', () => {
    it('encodes session IDs when fetching a session', async () => {
      const http = { request: mock(async () => ({ data: { id: 'a/b' } })) };
      const service = new PeerService({ servers, http: http as never });
      await service.getSession('local', 'a/b');
      expect(http.request).toHaveBeenCalledWith(
        servers[0],
        '/api/session/a%2Fb',
      );
    });
  });

  describe('getSessionStatus', () => {
    it('derives session status from timing', async () => {
      const http = {
        request: mock(async () => ({ data: { time: { busy: 10, idle: 5 } } })),
      };
      const service = new PeerService({ servers, http: http as never });
      await expect(
        service.getSessionStatus('local', 'session-1'),
      ).resolves.toMatchObject({ status: 'busy' });
    });
  });

  describe('getSessionMessages', () => {
    it('passes message filters', async () => {
      const http = { request: mock(async () => ({ data: [] })) };
      const service = new PeerService({ servers, http: http as never });
      await service.getSessionMessages('local', 'session-1', {
        limit: 10,
        order: 'desc',
        type: 'user',
      });
      expect(http.request).toHaveBeenCalledWith(
        servers[0],
        '/api/session/session-1/message',
        {
          query: { limit: 10, order: 'desc', type: 'user' },
        },
      );
    });
  });

  describe('getSessionDiff', () => {
    it('passes diff options', async () => {
      const http = { request: mock(async () => ({ data: [] })) };
      const service = new PeerService({ servers, http: http as never });
      await service.getSessionDiff('local', 'session-1', {
        from: 'm1',
        to: 'm2',
        context: 3,
      });
      expect(http.request).toHaveBeenCalledWith(
        servers[0],
        '/api/session/session-1/diff',
        {
          query: { from: 'm1', to: 'm2', context: 3 },
        },
      );
    });
  });

  describe('searchSessions', () => {
    it('searches selected servers', async () => {
      const http = { request: mock(async () => ({ data: [{ id: 's1' }] })) };
      const service = new PeerService({ servers, http: http as never });
      const result = await service.searchSessions(['local'], 'foo', 5);
      expect(result).toEqual([{ server: 'local', session: { id: 's1' } }]);
    });
  });

  describe('compareSessions', () => {
    it('compares two sessions', async () => {
      const http = { request: mock(async () => ({ data: { id: 's1' } })) };
      const service = new PeerService({ servers, http: http as never });
      const result = (await service.compareSessions(
        'local',
        'a',
        'local',
        'b',
      )) as { a: unknown; b: unknown };
      expect(result.a).toMatchObject({ server: 'local' });
      expect(result.b).toMatchObject({ server: 'local' });
    });

    it('uses the only server when both server arguments are omitted', async () => {
      const http = { request: mock(async () => ({ data: { id: 's1' } })) };
      const service = new PeerService({ servers, http: http as never });
      const result = (await service.compareSessions(
        undefined,
        'a',
        undefined,
        'b',
      )) as { a: { server: string }; b: { server: string } };
      expect(result.a.server).toBe('local');
      expect(result.b.server).toBe('local');
    });

    it('asks for each server by name when multiple are available', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers: [...servers, { ...servers[0]!, id: 'remote' }],
        http: http as never,
      });
      await expect(
        service.compareSessions(undefined, 'a', 'remote', 'b'),
      ).rejects.toThrow(/Pass the "server_a" argument to choose one/);
    });
  });

  describe('promptSession', () => {
    it('denies writes when the gate is closed', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: false,
        logger: logger as never,
      });
      await expect(
        service.promptSession('local', 'session-1', 'hello'),
      ).rejects.toThrow(/Write denied/);
      expect(http.request).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('allows writes when enabled and allowlisted', async () => {
      const http = { request: mock(async () => ({ ok: true })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await service.promptSession('local', 'session-1', 'hello');
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('signs the prompt with the caller session id', async () => {
      const http = { request: mock(async () => ({ ok: true })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await service.promptSession('local', 'session-1', 'hello', {
        callerSessionId: 'ses_caller',
      });
      expect(http.request).toHaveBeenCalledWith(
        servers[0],
        '/api/session/session-1/prompt',
        {
          method: 'POST',
          body: { text: 'hello\n\n[opencode-peer-mcp] session=ses_caller' },
        },
      );
    });

    it('awaits remote response when wait_for is set', async () => {
      let callCount = 0;
      const http = {
        request: mock(async (server: unknown, path: string) => {
          if (path.includes('/prompt')) return { data: { id: 'msg-1' } };
          if (path.includes('/message')) {
            return {
              data: [
                {
                  type: 'assistant',
                  content: [{ type: 'text', text: 'done' }],
                },
              ],
            };
          }
          if (path.includes('/session/')) {
            callCount++;
            if (callCount >= 2) {
              return { data: { time: { busy: 1, idle: 2 } } };
            }
            return { data: { time: { busy: 2, idle: 1 } } };
          }
          return { data: [] };
        }),
      };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const result = (await service.promptSession(
        'local',
        'session-1',
        'hello',
        { waitFor: 5000 },
      )) as { awaited: boolean; timed_out: boolean; message: unknown };
      expect(result.awaited).toBe(true);
      expect(result.timed_out).toBe(false);
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('returns timed_out when await exceeds timeout', async () => {
      const http = {
        request: mock(async (server: unknown, path: string) => {
          if (path.includes('/prompt')) return { data: { id: 'msg-1' } };
          if (path.includes('/message')) return { data: [] };
          return { data: { time: { busy: 10, idle: 1 } } };
        }),
      };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const result = (await service.promptSession(
        'local',
        'session-1',
        'hello',
        { waitFor: 1000 },
      )) as { awaited: boolean; timed_out: boolean };
      expect(result.awaited).toBe(true);
      expect(result.timed_out).toBe(true);
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('returns immediately when wait_for is null', async () => {
      const http = { request: mock(async () => ({ data: { id: 'msg-1' } })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const result = await service.promptSession(
        'local',
        'session-1',
        'hello',
        {
          waitFor: null,
        },
      );
      expect((result as { awaited?: boolean }).awaited).toBeUndefined();
      expect((result as { timed_out?: boolean }).timed_out).toBeUndefined();
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });
  });

  describe('promptSession create-and-prompt', () => {
    function createServer(allowlist: string[] = ['create']): ResolvedServer {
      return { ...servers[0], allowlist };
    }

    function httpFor(
      options: { createFails?: boolean; promptFails?: boolean } = {},
    ) {
      const request = mock(async (_server: unknown, path: string) => {
        if (path === '/api/session') {
          if (options.createFails) throw new Error('create boom');
          return { data: { id: 'created-session' } };
        }
        if (path.endsWith('/prompt')) {
          if (options.promptFails) throw new Error('prompt boom');
          return { data: { id: 'msg-1' }, extra: 'kept' };
        }
        if (path.includes('/message')) {
          return {
            data: [
              {
                type: 'assistant',
                content: [{ type: 'text', text: 'done' }],
              },
            ],
          };
        }
        return { data: { time: { busy: 1, idle: 2 } } };
      });
      return { request };
    }

    it('creates at the server default directory when none is given', async () => {
      const server = createServer();
      const http = httpFor();
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });

      const result = await service.promptSession('local', undefined, 'hello');

      expect(http.request).toHaveBeenNthCalledWith(1, server, '/api/session', {
        method: 'POST',
        body: {},
      });
      expect(http.request).toHaveBeenNthCalledWith(
        2,
        server,
        '/api/session/created-session/prompt',
        {
          method: 'POST',
          body: { text: 'hello\n\n[opencode-peer-mcp]' },
        },
      );
      expect(result).toMatchObject({
        session_id: 'created-session',
        created: true,
      });
    });

    it('places the new session in an explicit directory', async () => {
      const server = createServer();
      const http = httpFor();
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });

      await service.promptSession('local', undefined, 'hello', {
        directory: '/tmp/work',
      });

      expect(http.request).toHaveBeenNthCalledWith(1, server, '/api/session', {
        method: 'POST',
        body: { location: { directory: '/tmp/work' } },
      });
    });

    it('passes title, agent, and model as creation options', async () => {
      const server = createServer();
      const http = httpFor();
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });
      const model = { providerID: 'fixture', id: 'fixture-model' };

      await service.promptSession('local', undefined, 'hello', {
        title: 'new title',
        agent: 'build',
        model,
      });

      expect(http.request).toHaveBeenNthCalledWith(1, server, '/api/session', {
        method: 'POST',
        body: { title: 'new title', agent: 'build', model },
      });
    });

    it('rejects session_id and directory together', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
      });

      await expect(
        service.promptSession('local', 'session-1', 'hello', {
          directory: '/tmp/work',
        }),
      ).rejects.toThrow(/session_id and directory/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it.each([
      ['title', { title: 'nope' }],
      ['agent', { agent: 'build' }],
      ['model', { model: { providerID: 'fixture', id: 'fixture-model' } }],
    ])('rejects %s together with session_id', async (_name, options) => {
      const http = { request: mock() };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
      });

      await expect(
        service.promptSession('local', 'session-1', 'hello', options),
      ).rejects.toThrow(/create a new session/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('allows create when the allowlist has the create token', async () => {
      const server = createServer(['create']);
      const http = httpFor();
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });

      await service.promptSession('local', undefined, 'hello');

      expect(http.request).toHaveBeenCalledTimes(2);
    });

    it('denies create when the allowlist lacks the create token', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['session-1'])],
        http: http as never,
        writable: true,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello'),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: '__create__',
          created: false,
          result: 'denied',
        }),
      );
    });

    it('does not treat the create token as authorization for an existing session', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: http as never,
        writable: true,
      });

      await expect(
        service.promptSession('local', 'session-1', 'hello'),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('does not let the create token authorize an existing session id "create"', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: http as never,
        writable: true,
      });

      await expect(
        service.promptSession('local', 'create', 'hello'),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('allows the existing session id "create" only through the wildcard', async () => {
      const http = httpFor();
      const service = new PeerService({
        servers: [createServer(['*'])],
        http: http as never,
        writable: true,
      });

      const result = await service.promptSession('local', 'create', 'hello');

      expect(result).toMatchObject({ session_id: 'create', created: false });
    });

    it('allows an existing session when the allowlist has its id', async () => {
      const server = createServer(['session-1']);
      const http = httpFor();
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });

      const result = await service.promptSession('local', 'session-1', 'hello');

      expect(http.request).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        session_id: 'session-1',
        created: false,
      });
    });

    it('keeps the immediate response payload and adds result fields', async () => {
      const http = httpFor();
      const service = new PeerService({
        servers: [createServer(['session-1'])],
        http: http as never,
        writable: true,
      });

      const result = await service.promptSession('local', 'session-1', 'hello');

      expect(result).toEqual({
        data: { id: 'msg-1' },
        extra: 'kept',
        session_id: 'session-1',
        created: false,
      });
    });

    it('returns created session fields after wait_for', async () => {
      const http = httpFor();
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: http as never,
        writable: true,
      });

      const result = (await service.promptSession('local', undefined, 'hello', {
        waitFor: 1000,
      })) as {
        awaited: boolean;
        session_id: string;
        created: boolean;
        message: unknown;
      };

      expect(result.awaited).toBe(true);
      expect(result.session_id).toBe('created-session');
      expect(result.created).toBe(true);
      expect(result.message).toMatchObject({ type: 'assistant' });
      expect(http.request).toHaveBeenCalledWith(
        expect.anything(),
        '/api/session/created-session/message',
        expect.anything(),
      );
    });

    it('returns result fields after wait_for on an existing session', async () => {
      const http = httpFor();
      const service = new PeerService({
        servers: [createServer(['session-1'])],
        http: http as never,
        writable: true,
      });

      const result = (await service.promptSession(
        'local',
        'session-1',
        'hello',
        { waitFor: 1000 },
      )) as {
        awaited: boolean;
        session_id: string;
        created: boolean;
        message: unknown;
      };

      expect(result.awaited).toBe(true);
      expect(result.session_id).toBe('session-1');
      expect(result.created).toBe(false);
      expect(result.message).toMatchObject({ type: 'assistant' });
    });

    it('logs one created session_prompt entry and no __create__ entry on success', async () => {
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: httpFor() as never,
        writable: true,
        logger: logger as never,
      });

      await service.promptSession('local', undefined, 'hello');

      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'created-session',
          tool: 'session_prompt',
          created: true,
          result: 'success',
        }),
      );
    });

    it('logs __create__ with created:false when creation fails', async () => {
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: httpFor({ createFails: true }) as never,
        writable: true,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello'),
      ).rejects.toThrow(/create boom/);

      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: '__create__',
          tool: 'session_prompt',
          created: false,
          result: 'error: create boom',
        }),
      );
    });

    it('includes the created session id when the prompt fails', async () => {
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: httpFor({ promptFails: true }) as never,
        writable: true,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello'),
      ).rejects.toThrow(/created-session/);

      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'created-session',
          tool: 'session_prompt',
          created: true,
        }),
      );
    });

    it('reports a distinct error when waiting fails after a created prompt succeeds', async () => {
      const request = mock(async (_server: unknown, path: string) => {
        if (path === '/api/session') {
          return { data: { id: 'created-session' } };
        }
        if (path.endsWith('/prompt')) {
          return { data: { id: 'msg-1' } };
        }
        throw new Error('wait boom');
      });
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: { request } as never,
        writable: true,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello', { waitFor: 1000 }),
      ).rejects.toThrow(
        /Created session created-session, but waiting failed: error: wait boom/,
      );

      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'created-session',
          tool: 'session_prompt',
          created: true,
          result:
            'Created session created-session, but waiting failed: error: wait boom',
        }),
      );
    });

    it('logs __create__ when the create response has no id', async () => {
      const http = {
        request: mock(async (_server: unknown, path: string) =>
          path === '/api/session' ? { data: {} } : { data: { id: 'msg-1' } },
        ),
      };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: http as never,
        writable: true,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello'),
      ).rejects.toThrow(/did not include an id/);

      expect(http.request).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: '__create__',
          tool: 'session_prompt',
          created: false,
          result: 'error: Session creation response did not include an id',
        }),
      );
    });

    it('denies create with __create__ audit when writes are disabled', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [createServer(['create'])],
        http: http as never,
        writable: false,
        logger: logger as never,
      });

      await expect(
        service.promptSession('local', undefined, 'hello'),
      ).rejects.toThrow(/Write denied: writes disabled/);
      expect(http.request).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: '__create__',
          created: false,
          result: 'denied',
        }),
      );
    });
  });

  describe('createSession', () => {
    it('denies create when the gate is closed', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers: [{ ...servers[0], allowlist: ['create'] }],
        http: http as never,
        writable: false,
      });
      await expect(
        service.createSession('local', { directory: '/tmp' }),
      ).rejects.toThrow(/Write denied: writes disabled/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('allows create when enabled and allowlisted', async () => {
      const http = {
        request: mock(async () => ({ data: { id: 'created' } })),
      };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers: [{ ...servers[0], allowlist: ['create'] }],
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const result = await service.createSession('local', {
        directory: '/tmp',
      });
      expect(result.data.id).toBe('created');
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('sends a missing directory as the session location', async () => {
      const http = {
        request: mock(async () => ({ data: { id: 'created' } })),
      };
      const server = { ...servers[0], allowlist: ['create'] };
      const service = new PeerService({
        servers: [server],
        http: http as never,
        writable: true,
      });
      const directory = '/tmp/opencode/missing-directory';
      await service.createSession('local', {
        directory,
        title: 'probe',
      });
      expect(http.request).toHaveBeenCalledWith(server, '/api/session', {
        method: 'POST',
        body: {
          title: 'probe',
          location: { directory },
        },
      });
    });
  });

  describe('interruptSession', () => {
    it('denies interrupt when the gate is closed', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: false,
      });
      await expect(
        service.interruptSession('local', 'session-1'),
      ).rejects.toThrow(/Write denied: writes disabled/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('allows interrupt when enabled and allowlisted', async () => {
      const http = { request: mock(async () => ({ ok: true })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await service.interruptSession('local', 'session-1');
      expect(http.request).toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalled();
    });

    it('denies interrupt for a non-allowlisted session', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
      });
      await expect(
        service.interruptSession('local', 'session-2'),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
    });
  });

  describe('updateSession', () => {
    const model = { providerID: 'fixture', id: 'fixture-model' };

    type SessionSnapshot = {
      directory?: string;
      title?: string;
      archived?: boolean | null;
      model?: { providerID: string; id: string; variant?: string };
    };

    function sessionResponse(snapshot: SessionSnapshot) {
      const data: Record<string, unknown> = {};
      if (snapshot.directory !== undefined) {
        data.location = { directory: snapshot.directory };
      }
      if (snapshot.title !== undefined) data.title = snapshot.title;
      if (snapshot.archived === true) data.time = { archived: 1 };
      if (snapshot.archived === null) data.time = { archived: null };
      if (snapshot.model !== undefined) data.model = snapshot.model;
      return { data };
    }

    function setup(
      request: ReturnType<typeof mock>,
      options: {
        writable?: boolean;
        allowlist?: string[];
        current?: SessionSnapshot | (() => SessionSnapshot);
        readError?: Error;
      } = {},
    ) {
      const server = {
        ...servers[0],
        allowlist: options.allowlist ?? ['session-1'],
      };
      const logger = { log: mock(async () => undefined) };
      const order: string[] = [];
      const currentOption = options.current;
      const snapshot: () => SessionSnapshot =
        typeof currentOption === 'function'
          ? currentOption
          : () => currentOption ?? {};
      const readRequest = mock(
        async (_server: unknown, path: string, init?: { method?: string }) => {
          if ((init?.method ?? 'GET') === 'GET') {
            order.push('read');
            if (options.readError) throw options.readError;
            return sessionResponse(snapshot());
          }
          order.push(`write ${path}`);
          return request(_server, path, init);
        },
      );
      const service = new PeerService({
        servers: [server],
        http: { request: readRequest } as never,
        writable: options.writable ?? true,
        logger: logger as never,
      });
      return { server, service, logger, readRequest, order };
    }

    it('moves a session when only directory is given', async () => {
      const request = mock(async () => undefined);
      const { server, service, logger, order } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
      });

      expect(order).toEqual(['read', 'write /api/session/session-1/move']);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        server,
        '/api/session/session-1/move',
        { method: 'POST', body: { directory: '/tmp/alt' } },
      );
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['directory'],
        unchanged: [],
      });
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'info',
          server: 'local',
          session: 'session-1',
          tool: 'session_update',
          allowlistDecision: 'allowed',
          result: 'success: applied=directory; unchanged=none',
        }),
      );
    });

    it('changes the model when only model is given', async () => {
      const request = mock(async () => undefined);
      const { server, service, logger } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        model,
      });

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model } },
      );
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['model'],
        unchanged: [],
      });
      expect(logger.log).toHaveBeenCalledTimes(1);
    });

    it('forwards the model variant when supplied', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request);
      const variantModel = { ...model, variant: 'fast' };

      await service.updateSession('local', 'session-1', {
        model: variantModel,
      });

      expect(request).toHaveBeenCalledWith(
        server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model: variantModel } },
      );
    });

    it('changes only the title', async () => {
      const request = mock(async () => undefined);
      const { server, service, logger } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        title: 'new title',
      });

      expect(request).toHaveBeenCalledWith(server, '/api/session/session-1', {
        method: 'PATCH',
        body: { title: 'new title' },
      });
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['title'],
        unchanged: [],
      });
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tool: 'session_update',
          result: 'success: applied=title; unchanged=none',
        }),
      );
    });

    it('archives with archived true', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        archived: true,
      });

      expect(request).toHaveBeenCalledWith(server, '/api/session/session-1', {
        method: 'PATCH',
        body: { archived: true },
      });
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['archived'],
        unchanged: [],
      });
    });

    it('restores with archived false and accepts false as the only update', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request, {
        current: { archived: true },
      });

      const result = await service.updateSession('local', 'session-1', {
        archived: false,
      });

      expect(request).toHaveBeenCalledWith(server, '/api/session/session-1', {
        method: 'PATCH',
        body: { archived: false },
      });
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['archived'],
        unchanged: [],
      });
    });

    it('applies title and archived in one PATCH', async () => {
      const request = mock(async () => undefined);
      const { server, service, logger } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        title: 'new title',
        archived: true,
      });

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(server, '/api/session/session-1', {
        method: 'PATCH',
        body: { title: 'new title', archived: true },
      });
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['title', 'archived'],
        unchanged: [],
      });
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          result: 'success: applied=title, archived; unchanged=none',
        }),
      );
    });

    it('applies directory, title, archived, then model', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request, {
        current: { archived: true },
      });

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
        title: 'new title',
        archived: false,
        model,
      });

      expect(request).toHaveBeenNthCalledWith(
        1,
        server,
        '/api/session/session-1/move',
        { method: 'POST', body: { directory: '/tmp/alt' } },
      );
      expect(request).toHaveBeenNthCalledWith(
        2,
        server,
        '/api/session/session-1',
        {
          method: 'PATCH',
          body: { title: 'new title', archived: false },
        },
      );
      expect(request).toHaveBeenNthCalledWith(
        3,
        server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model } },
      );
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['directory', 'title', 'archived', 'model'],
        unchanged: [],
      });
    });

    it('moves before changing the model when both are given', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
        model,
      });

      expect(request).toHaveBeenNthCalledWith(
        1,
        server,
        '/api/session/session-1/move',
        { method: 'POST', body: { directory: '/tmp/alt' } },
      );
      expect(request).toHaveBeenNthCalledWith(
        2,
        server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model } },
      );
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['directory', 'model'],
        unchanged: [],
      });
    });

    it('sends no writes when every requested field is unchanged', async () => {
      const request = mock();
      const { service, logger } = setup(request, {
        current: {
          directory: '/tmp/alt',
          title: 'new title',
          archived: true,
          model: { ...model, variant: 'fast' },
        },
      });

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
        title: 'new title',
        archived: true,
        model,
      });

      expect(request).not.toHaveBeenCalled();
      expect(result).toEqual({
        session_id: 'session-1',
        updated: [],
        unchanged: ['directory', 'title', 'archived', 'model'],
      });
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'info',
          result:
            'success: applied=none; unchanged=directory, title, archived, model',
        }),
      );
    });

    it('writes only pending fields and sends only pending metadata', async () => {
      const request = mock(async () => undefined);
      const { server, service } = setup(request, {
        current: { directory: '/tmp/alt', title: 'new title' },
      });

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
        title: 'new title',
        archived: true,
        model,
      });

      expect(request).toHaveBeenNthCalledWith(
        1,
        server,
        '/api/session/session-1',
        { method: 'PATCH', body: { archived: true } },
      );
      expect(request).toHaveBeenNthCalledWith(
        2,
        server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model } },
      );
      expect(request).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        session_id: 'session-1',
        updated: ['archived', 'model'],
        unchanged: ['directory', 'title'],
      });
    });

    it('excludes unchanged fields from not_attempted on failure', async () => {
      const request = mock(async (_server: unknown, path: string) => {
        if (path === '/api/session/session-1') {
          throw new Error('metadata boom');
        }
        throw new Error(`unexpected write: ${path}`);
      });
      const { service, logger } = setup(request, {
        current: { directory: '/tmp/alt' },
      });

      await expect(
        service.updateSession('local', 'session-1', {
          directory: '/tmp/alt',
          archived: true,
          model,
        }),
      ).rejects.toThrow(
        /failed at metadata.*failed fields: archived.*applied: none.*unchanged: directory.*not attempted: model.*retrying is safe.*metadata update failed: metadata boom/,
      );
      expect(request).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'error',
          result:
            'error: failed=archived; applied=none; unchanged=directory; not_attempted=model; metadata update failed: metadata boom',
        }),
      );
    });

    it('ignores trailing separators when comparing directories', async () => {
      const request = mock();
      const { service, logger } = setup(request, {
        current: { directory: '/tmp/alt/' },
      });

      const result = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
      });

      expect(request).not.toHaveBeenCalled();
      expect(result).toEqual({
        session_id: 'session-1',
        updated: [],
        unchanged: ['directory'],
      });
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          result: 'success: applied=none; unchanged=directory',
        }),
      );
    });

    it('treats a repeated archived true call as unchanged', async () => {
      const request = mock();
      const { service } = setup(request, { current: { archived: true } });

      const result = await service.updateSession('local', 'session-1', {
        archived: true,
      });

      expect(request).not.toHaveBeenCalled();
      expect(result).toEqual({
        session_id: 'session-1',
        updated: [],
        unchanged: ['archived'],
      });
    });

    it('treats a repeated archived false call as unchanged', async () => {
      const request = mock();
      const { service } = setup(request);

      const result = await service.updateSession('local', 'session-1', {
        archived: false,
      });

      expect(request).not.toHaveBeenCalled();
      expect(result).toEqual({
        session_id: 'session-1',
        updated: [],
        unchanged: ['archived'],
      });
    });

    it('does not treat a null archived value as archived', async () => {
      const request = mock();
      const { service } = setup(request, { current: { archived: null } });

      const result = await service.updateSession('local', 'session-1', {
        archived: false,
      });

      expect(request).not.toHaveBeenCalled();
      expect(result).toEqual({
        session_id: 'session-1',
        updated: [],
        unchanged: ['archived'],
      });
    });

    it('treats an omitted variant as matching any current variant', async () => {
      const request = mock();
      const { service } = setup(request, {
        current: { model: { ...model, variant: 'fast' } },
      });

      const result = await service.updateSession('local', 'session-1', {
        model,
      });

      expect(request).not.toHaveBeenCalled();
      expect(result.updated).toEqual([]);
      expect(result.unchanged).toEqual(['model']);
    });

    it('requires a supplied variant to match exactly', async () => {
      const sameRequest = mock();
      const same = setup(sameRequest, {
        current: { model: { ...model, variant: 'fast' } },
      });
      const sameResult = await same.service.updateSession(
        'local',
        'session-1',
        { model: { ...model, variant: 'fast' } },
      );
      expect(sameRequest).not.toHaveBeenCalled();
      expect(sameResult.unchanged).toEqual(['model']);

      const differentRequest = mock(async () => undefined);
      const different = setup(differentRequest, {
        current: { model: { ...model, variant: 'fast' } },
      });
      const changed = { ...model, variant: 'slow' };
      const differentResult = await different.service.updateSession(
        'local',
        'session-1',
        { model: changed },
      );
      expect(differentRequest).toHaveBeenCalledWith(
        different.server,
        '/api/session/session-1/model',
        { method: 'POST', body: { model: changed } },
      );
      expect(differentResult).toEqual({
        session_id: 'session-1',
        updated: ['model'],
        unchanged: [],
      });
    });

    it('retries after a partial failure by skipping the already-applied field', async () => {
      let current: SessionSnapshot = {};
      let failModel = true;
      const request = mock(async (_server: unknown, path: string) => {
        if (path.endsWith('/move')) {
          current = { ...current, directory: '/tmp/alt' };
          return undefined;
        }
        if (path.endsWith('/model')) {
          if (failModel) throw new Error('model boom');
          current = { ...current, model };
          return undefined;
        }
        throw new Error(`unexpected write: ${path}`);
      });
      const { service, logger } = setup(request, {
        current: () => current,
      });

      await expect(
        service.updateSession('local', 'session-1', {
          directory: '/tmp/alt',
          model,
        }),
      ).rejects.toThrow(/failed at model/);
      expect(request).toHaveBeenCalledTimes(2);

      failModel = false;
      const retried = await service.updateSession('local', 'session-1', {
        directory: '/tmp/alt',
        model,
      });

      expect(retried).toEqual({
        session_id: 'session-1',
        updated: ['model'],
        unchanged: ['directory'],
      });
      expect(request).toHaveBeenCalledTimes(3);
      expect(logger.log).toHaveBeenCalledTimes(2);
      expect(logger.log).toHaveBeenLastCalledWith(
        expect.objectContaining({
          level: 'info',
          result: 'success: applied=model; unchanged=directory',
        }),
      );
    });

    it('audits a read failure and attempts no writes', async () => {
      const request = mock();
      const { service, logger, readRequest } = setup(request, {
        readError: new Error('read boom'),
      });

      await expect(
        service.updateSession('local', 'session-1', { model }),
      ).rejects.toThrow(
        /Session session-1 read failed; applied: none; unchanged: none; not attempted: model; no writes were attempted; retrying is safe: read boom/,
      );
      expect(readRequest).toHaveBeenCalledTimes(1);
      expect(request).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'error',
          session: 'session-1',
          tool: 'session_update',
          allowlistDecision: 'allowed',
          result:
            'error: read failed; applied=none; unchanged=none; not_attempted=model; no writes were attempted; retrying is safe: read boom',
        }),
      );
    });

    it('rejects a call with no update fields', async () => {
      const request = mock();
      const { service, logger } = setup(request);

      await expect(
        service.updateSession('local', 'session-1', {}),
      ).rejects.toThrow(/at least one of directory, title, archived, or model/);
      expect(request).not.toHaveBeenCalled();
      expect(logger.log).not.toHaveBeenCalled();
    });

    it('denies the update when writes are disabled', async () => {
      const request = mock();
      const { service, logger, readRequest } = setup(request, {
        writable: false,
      });

      await expect(
        service.updateSession('local', 'session-1', { directory: '/tmp/alt' }),
      ).rejects.toThrow(/Write denied: writes disabled/);
      expect(request).not.toHaveBeenCalled();
      expect(readRequest).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'session-1',
          tool: 'session_update',
          result: 'denied',
        }),
      );
    });

    it('denies the update for a non-allowlisted session', async () => {
      const request = mock();
      const { service, logger, readRequest } = setup(request, {
        allowlist: ['other'],
      });

      await expect(
        service.updateSession('local', 'session-1', { model }),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(request).not.toHaveBeenCalled();
      expect(readRequest).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledTimes(1);
    });

    it('does not let the create token authorize an update', async () => {
      const request = mock();
      const { service, readRequest } = setup(request, {
        allowlist: ['create'],
      });

      await expect(
        service.updateSession('local', 'session-1', { model }),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(request).not.toHaveBeenCalled();
      expect(readRequest).not.toHaveBeenCalled();
    });

    it('does not let the create token authorize the literal session id "create"', async () => {
      const request = mock();
      const { service, readRequest } = setup(request, {
        allowlist: ['create'],
      });

      await expect(
        service.updateSession('local', 'create', { model }),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(request).not.toHaveBeenCalled();
      expect(readRequest).not.toHaveBeenCalled();
    });

    it('allows the literal session id "create" through the wildcard', async () => {
      const request = mock(async () => undefined);
      const { service } = setup(request, { allowlist: ['*'] });

      await expect(
        service.updateSession('local', 'create', { model }),
      ).resolves.toEqual({
        session_id: 'create',
        updated: ['model'],
        unchanged: [],
      });
    });

    it('reports a directory failure and does not attempt later steps', async () => {
      const request = mock(async () => {
        throw new Error('move boom');
      });
      const { service, logger } = setup(request);

      await expect(
        service.updateSession('local', 'session-1', {
          directory: '/tmp/alt',
          title: 'new title',
          archived: true,
          model,
        }),
      ).rejects.toThrow(
        /session-1.*failed at directory.*failed fields: directory.*applied: none.*unchanged: none.*not attempted: title, archived, model.*no rollback was performed.*retrying is safe because fields already at the requested value are skipped.*directory update failed: move boom/,
      );
      expect(request).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'session-1',
          tool: 'session_update',
          result:
            'error: failed=directory; applied=none; unchanged=none; not_attempted=title, archived, model; directory update failed: move boom',
        }),
      );
    });

    it('reports a metadata failure after the move and skips the model step', async () => {
      const request = mock(async (_server: unknown, path: string) => {
        if (path.endsWith('/move')) return undefined;
        if (path === '/api/session/session-1') {
          throw new Error('metadata boom');
        }
        throw new Error('model should not be attempted');
      });
      const { service, logger } = setup(request);

      await expect(
        service.updateSession('local', 'session-1', {
          directory: '/tmp/alt',
          title: 'new title',
          archived: true,
          model,
        }),
      ).rejects.toThrow(
        /session-1.*failed at metadata.*failed fields: title, archived.*applied: directory.*unchanged: none.*not attempted: model.*no rollback was performed.*retrying is safe because fields already at the requested value are skipped.*metadata update failed: metadata boom/,
      );
      expect(request).toHaveBeenCalledTimes(2);
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'session-1',
          tool: 'session_update',
          result:
            'partial: failed=title, archived; applied=directory; unchanged=none; not_attempted=model; metadata update failed: metadata boom',
        }),
      );
    });

    it('reports a model failure when only model is given', async () => {
      const request = mock(async () => {
        throw new Error('model boom');
      });
      const { service, logger } = setup(request);

      await expect(
        service.updateSession('local', 'session-1', { model }),
      ).rejects.toThrow(
        /session-1.*failed at model.*failed fields: model.*applied: none.*unchanged: none.*not attempted: none.*no rollback was performed.*retrying is safe because fields already at the requested value are skipped.*model update failed: model boom/,
      );
      expect(request).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'session-1',
          tool: 'session_update',
          result:
            'error: failed=model; applied=none; unchanged=none; not_attempted=none; model update failed: model boom',
        }),
      );
    });

    it('reports partial success when prior steps apply and model fails', async () => {
      const request = mock(async (_server: unknown, path: string) => {
        if (path.endsWith('/move')) return undefined;
        if (path === '/api/session/session-1') return undefined;
        throw new Error('model boom');
      });
      const { service, logger } = setup(request);

      const error = await service
        .updateSession('local', 'session-1', {
          directory: '/tmp/alt',
          title: 'new title',
          archived: true,
          model,
        })
        .then(
          () => undefined,
          (reason: unknown) => reason as Error,
        );

      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain('session-1');
      expect(message).toContain('failed at model');
      expect(message).toContain('applied: directory, title, archived');
      expect(message).toContain('unchanged: none');
      expect(message).toContain('not attempted: none');
      expect(message).toContain('retrying is safe');
      expect(message).not.toMatch(/success/);
      expect(request).toHaveBeenCalledTimes(3);
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          session: 'session-1',
          tool: 'session_update',
          result:
            'partial: failed=model; applied=directory, title, archived; unchanged=none; not_attempted=none; model update failed: model boom',
        }),
      );
    });
  });

  describe('schedulePrompt', () => {
    it('schedules a prompt with a relative delay', async () => {
      const http = { request: mock(async () => ({ ok: true })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const result = (await service.schedulePrompt(
        'local',
        'session-1',
        'hello',
        '5s',
      )) as { scheduled: boolean; delay_ms: number };
      expect(result.scheduled).toBe(true);
      expect(result.delay_ms).toBe(5000);
      expect(logger.log).toHaveBeenCalled();
    });

    it('schedules a prompt with an absolute timestamp', async () => {
      const http = { request: mock(async () => ({ ok: true })) };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      const future = new Date(Date.now() + 30000).toISOString();
      const result = (await service.schedulePrompt(
        'local',
        'session-1',
        'hello',
        future,
      )) as { scheduled: boolean; delay_ms: number };
      expect(result.scheduled).toBe(true);
      expect(result.delay_ms).toBeGreaterThan(0);
    });

    it('rejects invalid delay', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await expect(
        service.schedulePrompt('local', 'session-1', 'hello', 'not-a-delay'),
      ).rejects.toThrow(/Cannot parse delay/);
    });

    it('rejects delay over 1 hour', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await expect(
        service.schedulePrompt('local', 'session-1', 'hello', '2h'),
      ).rejects.toThrow(/Delay exceeds 1 hour/);
    });

    it('denies schedule when gate is closed', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: false,
        logger: logger as never,
      });
      await expect(
        service.schedulePrompt('local', 'session-1', 'hello', '5s'),
      ).rejects.toThrow(/Write denied/);
      expect(http.request).not.toHaveBeenCalled();
    });

    it('denies schedule for a non-allowlisted session', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await expect(
        service.schedulePrompt('local', 'session-2', 'hello', '5s'),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
    });
  });
});
