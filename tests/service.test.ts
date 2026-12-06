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

    it('ignores a caller-supplied allowed flag for a non-allowlisted session', async () => {
      const http = { request: mock() };
      const logger = { log: mock(async () => undefined) };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
        logger: logger as never,
      });
      await expect(
        service.promptSession('local', 'session-2', 'hello', {
          allowed: true,
        } as never),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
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

    it('ignores a caller-supplied allowed flag when create is not allowlisted', async () => {
      const http = { request: mock() };
      const service = new PeerService({
        servers,
        http: http as never,
        writable: true,
      });
      await expect(
        service.createSession(
          'local',
          { directory: '/tmp' },
          // @ts-expect-error write options were removed
          { allowed: true },
        ),
      ).rejects.toThrow(/Write denied: session not allowlisted/);
      expect(http.request).not.toHaveBeenCalled();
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
