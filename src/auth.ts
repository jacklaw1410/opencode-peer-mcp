import type { ResolvedServer, ServerConfig } from './types.js';

export const OPENCODE_USERNAME = 'opencode';
export const DEFAULT_TIMEOUT_MS = 15000;

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

export function resolveCredentials(server: ServerConfig): {
  username: string;
  password: string;
} {
  const password = process.env[server.password_env];
  if (password === undefined) {
    throw new Error(
      `Environment variable "${server.password_env}" is not set for server "${server.id}"`,
    );
  }
  return {
    username: server.username ?? OPENCODE_USERNAME,
    password,
  };
}

export function toResolvedServer(server: ServerConfig): ResolvedServer {
  const credentials = resolveCredentials(server);
  return {
    id: server.id,
    description: server.description,
    url: server.url,
    username: credentials.username,
    password: credentials.password,
    timeoutMs: server.timeout_ms ?? DEFAULT_TIMEOUT_MS,
    allowlist: server.allowlist ?? [],
  };
}
