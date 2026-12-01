import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { z } from 'zod';
import { toResolvedServer } from './auth.js';
import type { ResolvedServer, ServerConfig } from './types.js';

const ServerSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1).optional(),
  url: z.string().url(),
  password_env: z.string().min(1).optional(),
  auth: z.enum(['basic', 'none']),
  timeout_ms: z.number().int().positive().optional(),
  allowlist: z.array(z.string()).optional(),
});

const ConfigSchema = z.object({
  servers: z.array(ServerSchema).default([]),
});

export function defaultConfigPath(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (
    env.OPENCODE_PEER_MCP_CONFIG ??
    `${env.HOME ?? ''}/.config/opencode-peer-mcp/servers.yaml`
  );
}

function validationError(error: z.ZodError, path: string): Error {
  const details = error.issues
    .map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join('.') : 'config';
      return `${location}: ${issue.message}`;
    })
    .join('; ');
  return new Error(`Invalid config in ${path}: ${details}`, { cause: error });
}

/**
 * Load servers from a YAML config file.
 *
 * Returns `undefined` when the file does not exist so the caller can fall back
 * to local discovery. Returns an empty list when the file exists but declares
 * no servers.
 */
export async function loadConfig(
  path = defaultConfigPath(),
): Promise<ResolvedServer[] | undefined> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = parse(raw);
  } catch (error) {
    throw new Error(
      `Invalid YAML in ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  let config: z.infer<typeof ConfigSchema>;
  try {
    config = ConfigSchema.parse(parsed ?? {});
  } catch (error) {
    if (error instanceof z.ZodError) throw validationError(error, path);
    throw error;
  }

  const ids = new Set<string>();
  for (const server of config.servers) {
    if (ids.has(server.id)) {
      throw new Error(`Duplicate server id: ${server.id}`);
    }
    ids.add(server.id);
  }
  const servers = config.servers.map((server) =>
    toResolvedServer(server as ServerConfig),
  );
  console.error(
    `opencode-peer-mcp: loaded ${servers.length} server(s) from ${path}`,
  );
  return servers;
}
