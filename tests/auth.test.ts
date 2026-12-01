import { afterEach, describe, expect, it } from 'bun:test';
import {
  OPENCODE_USERNAME,
  resolveAuth,
  toResolvedServer,
} from '../src/auth.js';
import type { ServerConfig } from '../src/types.js';

afterEach(() => {
  delete process.env.TEST_PASSWORD;
});

describe('resolveAuth', () => {
  it('resolves basic auth from env with fixed username', () => {
    process.env.TEST_PASSWORD = 'secret';
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      password_env: 'TEST_PASSWORD',
      auth: 'basic',
    };
    expect(resolveAuth(server)).toEqual({
      auth: 'basic',
      username: OPENCODE_USERNAME,
      password: 'secret',
    });
  });

  it('uses a configured username override', () => {
    process.env.TEST_PASSWORD = 'secret';
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      username: 'custom-user',
      password_env: 'TEST_PASSWORD',
      auth: 'basic',
    };
    expect(resolveAuth(server)).toEqual({
      auth: 'basic',
      username: 'custom-user',
      password: 'secret',
    });
  });

  it('resolves explicit none', () => {
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      auth: 'none',
    };
    expect(resolveAuth(server)).toEqual({ auth: 'none' });
  });

  it('throws when basic auth has no password env', () => {
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      auth: 'basic',
    };
    expect(() => resolveAuth(server)).toThrow(/no password_env/);
  });

  it('throws when the referenced env var is missing', () => {
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      password_env: 'MISSING_PASSWORD',
      auth: 'basic',
    };
    expect(() => resolveAuth(server)).toThrow(/not set/);
  });
});

describe('toResolvedServer', () => {
  it('applies defaults', () => {
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      auth: 'none',
    };
    expect(toResolvedServer(server)).toMatchObject({
      id: 'local',
      url: 'http://example.test',
      auth: 'none',
      timeoutMs: 15000,
      allowlist: [],
    });
  });
});
