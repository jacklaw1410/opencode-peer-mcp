import type { AuthMode, ResolvedServer, ServerConfig } from './types.js';

export const OPENCODE_USERNAME = 'opencode';
export const DEFAULT_TIMEOUT_MS = 15000;

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

export function resolveAuth(server: ServerConfig): {
  auth: AuthMode;
  username?: string;
  password?: string;
} {
  if (server.auth === 'basic') {
    if (!server.password_env) {
      throw new Error(
        `Server "${server.id}" uses basic auth but has no password_env`,
      );
    }
    const password = process.env[server.password_env];
    if (password === undefined) {
      throw new Error(
        `Environment variable "${server.password_env}" is not set for server "${server.id}"`,
      );
    }
    return {
      auth: 'basic',
      username: server.username ?? OPENCODE_USERNAME,
      password,
    };
  }

  return { auth: 'none' };
}

export function toResolvedServer(server: ServerConfig): ResolvedServer {
  const auth = resolveAuth(server);
  const timeoutMs = server.timeout_ms ?? DEFAULT_TIMEOUT_MS;
  if (auth.auth === 'basic') {
    return {
      id: server.id,
      description: server.description,
      url: server.url,
      auth: 'basic',
      username: auth.username ?? OPENCODE_USERNAME,
      password: auth.password!,
      timeoutMs,
      allowlist: server.allowlist ?? [],
    };
  }
  return {
    id: server.id,
    description: server.description,
    url: server.url,
    auth: 'none',
    timeoutMs,
    allowlist: server.allowlist ?? [],
  };
}
