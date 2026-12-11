import { fileURLToPath } from 'node:url';
import { Plugin } from '@opencode/plugin';

export const PLUGIN_ID = 'opencode-peer-mcp';
export const MCP_SERVER_NAME = 'opencode-peer';

export interface PeerPluginOptions {
  configPath?: string;
  writeEnabled?: boolean;
  auditLog?: string;
}

function stringOption(
  options: PeerPluginOptions,
  key: 'configPath' | 'auditLog',
) {
  const value: unknown = options[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Map plugin options to the environment the bundled MCP server reads.
 * Only options the user actually set are forwarded; anything else is
 * inherited from the OpenCode process environment by the MCP transport.
 */
export function peerEnvironment(
  options: PeerPluginOptions = {},
): Record<string, string> {
  const environment: Record<string, string> = {};
  const configPath = stringOption(options, 'configPath');
  if (configPath !== undefined) {
    environment.OPENCODE_PEER_MCP_CONFIG = configPath;
  }
  if (typeof options.writeEnabled === 'boolean') {
    environment.OPENCODE_PEER_MCP_WRITE_ENABLED = String(options.writeEnabled);
  }
  const auditLog = stringOption(options, 'auditLog');
  if (auditLog !== undefined) {
    environment.OPENCODE_PEER_MCP_AUDIT_LOG = auditLog;
  }
  return environment;
}

export function peerMcpCommand(moduleUrl: string = import.meta.url): string[] {
  return ['node', fileURLToPath(new URL('./index.js', moduleUrl))];
}

export default Plugin.define({
  id: PLUGIN_ID,
  async setup(ctx) {
    const options = ctx.options as PeerPluginOptions;
    const environment = peerEnvironment(options);
    await ctx.mcp.transform((editor) => {
      editor.set(MCP_SERVER_NAME, {
        type: 'local',
        command: peerMcpCommand(),
        ...(Object.keys(environment).length > 0 ? { environment } : {}),
      });
    });
  },
});
