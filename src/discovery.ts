import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  basicAuthHeader,
  DEFAULT_TIMEOUT_MS,
  OPENCODE_USERNAME,
} from './auth.js';
import type { ResolvedServer } from './types.js';

export const LOCAL_SERVER_ID = 'local';
export const LOCAL_SERVER_DESCRIPTION = 'Local OpenCode server on this machine';

const RegistrationSchema = z.object({
  url: z.string().url(),
  password: z.string().min(1).optional(),
});

export interface DiscoverLocalOptions {
  env?: NodeJS.ProcessEnv;
  configPath?: string;
  registrationPath?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  probeTimeoutMs?: number;
}

export function defaultRegistrationPath(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const stateHome = env.XDG_STATE_HOME || `${env.HOME ?? ''}/.local/state`;
  return join(stateHome, 'opencode', 'service.json');
}

export function localServer(url: string, password?: string): ResolvedServer {
  const base = {
    id: LOCAL_SERVER_ID,
    description: LOCAL_SERVER_DESCRIPTION,
    url,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    allowlist: [] as string[],
  };
  if (password === undefined) {
    return { ...base, auth: 'none' };
  }
  return {
    ...base,
    auth: 'basic',
    username: OPENCODE_USERNAME,
    password,
  };
}

async function probe(
  server: ResolvedServer,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ ok: boolean; reason?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (server.auth === 'basic') {
      headers.authorization = basicAuthHeader(server.username, server.password);
    }
    const response = await fetchImpl(new URL('/api/info', server.url), {
      headers,
      signal: controller.signal,
    });
    if (response.ok) return { ok: true };
    return { ok: false, reason: `HTTP ${response.status}` };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

function warning(message: string): string {
  return `opencode-peer-mcp: ${message}`;
}

function actionHint(configPath: string | undefined, registrationPath: string) {
  return (
    'Start OpenCode with `opencode serve --service`, ' +
    'set OPENCODE_PEER_MCP_LOCAL_URL (and OPENCODE_PEER_MCP_LOCAL_PASSWORD), ' +
    `or create ${configPath ?? 'a servers.yaml config file'}. ` +
    `Local registration is read from ${registrationPath}.`
  );
}

/**
 * Discover the local OpenCode server for zero-config use.
 *
 * Environment overrides win over the service registration. Any failure is
 * logged as an actionable warning and yields no servers; discovery never
 * throws. Passwords are never included in log messages.
 */
export async function discoverLocalServer(
  options: DiscoverLocalOptions = {},
): Promise<ResolvedServer[]> {
  const env = options.env ?? process.env;
  const log = options.log ?? ((message: string) => console.error(message));
  const fetchImpl = options.fetchImpl ?? fetch;
  const registrationPath =
    options.registrationPath ?? defaultRegistrationPath(env);
  const probeTimeoutMs = options.probeTimeoutMs ?? 2000;
  const hint = actionHint(options.configPath, registrationPath);

  const overrideUrl = env.OPENCODE_PEER_MCP_LOCAL_URL;
  if (overrideUrl !== undefined && overrideUrl !== '') {
    let url: string;
    try {
      url = new URL(overrideUrl).toString();
    } catch {
      log(
        warning(
          `OPENCODE_PEER_MCP_LOCAL_URL is not a valid URL; starting with no servers. ${hint}`,
        ),
      );
      return [];
    }
    const server = localServer(url, env.OPENCODE_PEER_MCP_LOCAL_PASSWORD);
    const result = await probe(server, fetchImpl, probeTimeoutMs);
    if (result.ok) {
      log(
        warning(
          `using local OpenCode server from environment at ${server.url}`,
        ),
      );
      return [server];
    }
    log(
      warning(
        `local OpenCode server from OPENCODE_PEER_MCP_LOCAL_URL at ${server.url} is not healthy (${result.reason}); starting with no servers. ${hint}`,
      ),
    );
    return [];
  }

  let raw: string;
  try {
    raw = await readFile(registrationPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      log(
        warning(
          `no config file and no local OpenCode service registration at ${registrationPath}; starting with no servers. ${hint}`,
        ),
      );
      return [];
    }
    log(
      warning(
        `could not read local OpenCode service registration at ${registrationPath}: ${
          error instanceof Error ? error.message : String(error)
        }; starting with no servers. ${hint}`,
      ),
    );
    return [];
  }

  let registration: z.infer<typeof RegistrationSchema>;
  try {
    registration = RegistrationSchema.parse(JSON.parse(raw));
  } catch {
    log(
      warning(
        `invalid local OpenCode service registration at ${registrationPath}; starting with no servers. ${hint}`,
      ),
    );
    return [];
  }

  const server = localServer(registration.url, registration.password);
  const result = await probe(server, fetchImpl, probeTimeoutMs);
  if (!result.ok) {
    log(
      warning(
        `local OpenCode server at ${server.url} did not answer its health probe (${result.reason}); starting with no servers. ${hint}`,
      ),
    );
    return [];
  }
  log(warning(`discovered local OpenCode server at ${server.url}`));
  return [server];
}
