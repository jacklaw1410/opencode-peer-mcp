import { afterEach, describe, expect, it } from 'bun:test';
import {
  OPENCODE_USERNAME,
  resolveCredentials,
  toResolvedServer,
} from '../src/auth.js';
import type { ServerConfig } from '../src/types.js';

afterEach(() => {
  delete process.env.TEST_PASSWORD;
});

describe('resolveCredentials', () => {
  it('resolves the password from env with the fixed username', () => {
    process.env.TEST_PASSWORD = 'secret';
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      password_env: 'TEST_PASSWORD',
    };
    expect(resolveCredentials(server)).toEqual({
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
    };
    expect(resolveCredentials(server)).toEqual({
      username: 'custom-user',
      password: 'secret',
    });
  });

  it('throws when the referenced env var is missing', () => {
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      password_env: 'MISSING_PASSWORD',
    };
    expect(() => resolveCredentials(server)).toThrow(/not set/);
  });
});

describe('toResolvedServer', () => {
  it('applies defaults', () => {
    process.env.TEST_PASSWORD = 'secret';
    const server: ServerConfig = {
      id: 'local',
      url: 'http://example.test',
      password_env: 'TEST_PASSWORD',
    };
    expect(toResolvedServer(server)).toMatchObject({
      id: 'local',
      url: 'http://example.test',
      username: 'opencode',
      password: 'secret',
      timeoutMs: 15000,
      allowlist: [],
    });
    expect(toResolvedServer(server)).not.toHaveProperty('auth');
  });
});
