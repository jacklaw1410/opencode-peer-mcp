import { defaultConfigPath, loadConfig } from './config.js';
import { discoverLocalServer, type DiscoverLocalOptions } from './discovery.js';
import type { ResolvedServer } from './types.js';

export interface LoadServersOptions extends Pick<
  DiscoverLocalOptions,
  'env' | 'fetchImpl' | 'log' | 'registrationPath' | 'probeTimeoutMs'
> {
  configPath?: string;
}

/**
 * Load the server registry.
 *
 * A config file always wins and disables discovery. Without a config file the
 * implicit local server is discovered from OpenCode's service registration or
 * the local environment overrides.
 */
export async function loadServers(
  options: LoadServersOptions = {},
): Promise<ResolvedServer[]> {
  const env = options.env ?? process.env;
  const configPath = options.configPath ?? defaultConfigPath(env);
  const configured = await loadConfig(configPath);
  if (configured !== undefined) return configured;
  return discoverLocalServer({ ...options, env, configPath });
}
