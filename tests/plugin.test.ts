import { describe, expect, test } from 'bun:test';
import plugin, {
  MCP_SERVER_NAME,
  peerEnvironment,
  peerMcpCommand,
} from '../src/plugin.js';

describe('peerEnvironment', () => {
  test('forwards nothing when no options are set', () => {
    expect(peerEnvironment()).toEqual({});
    expect(peerEnvironment({})).toEqual({});
  });

  test('maps options to the MCP server environment variables', () => {
    expect(
      peerEnvironment({
        configPath: '/tmp/servers.yaml',
        writeEnabled: true,
        auditLog: '/tmp/audit.log',
      }),
    ).toEqual({
      OPENCODE_PEER_MCP_CONFIG: '/tmp/servers.yaml',
      OPENCODE_PEER_MCP_WRITE_ENABLED: 'true',
      OPENCODE_PEER_MCP_AUDIT_LOG: '/tmp/audit.log',
    });
  });

  test('maps an explicit writeEnabled false and ignores invalid values', () => {
    expect(
      peerEnvironment({
        writeEnabled: false,
        configPath: '',
        auditLog: 42 as unknown as string,
      }),
    ).toEqual({ OPENCODE_PEER_MCP_WRITE_ENABLED: 'false' });
  });
});

describe('peerMcpCommand', () => {
  test('runs the MCP entry beside the plugin module with node', () => {
    expect(peerMcpCommand('file:///pkg/dist/plugin.js')).toEqual([
      'node',
      '/pkg/dist/index.js',
    ]);
  });
});

describe('plugin setup', () => {
  test('registers the bundled MCP server', async () => {
    const registered: Record<string, unknown>[] = [];
    const ctx = {
      options: { writeEnabled: true },
      mcp: {
        transform: async (
          callback: (editor: {
            set: (name: string, config: Record<string, unknown>) => void;
          }) => void,
        ) => {
          callback({
            set: (name, config) => {
              registered.push({ name, ...config });
            },
          });
          return { dispose: async () => {} };
        },
      },
    };

    await plugin.setup(ctx as never);

    expect(registered).toHaveLength(1);
    expect(registered[0].name).toBe(MCP_SERVER_NAME);
    expect(registered[0].type).toBe('local');
    const command = registered[0].command as string[];
    expect(command[0]).toBe('node');
    expect(command[1]).toMatch(/index\.js$/);
    expect(registered[0].environment).toEqual({
      OPENCODE_PEER_MCP_WRITE_ENABLED: 'true',
    });
  });

  test('omits environment when no options are set', async () => {
    const registered: Record<string, unknown>[] = [];
    const ctx = {
      options: {},
      mcp: {
        transform: async (
          callback: (editor: {
            set: (name: string, config: Record<string, unknown>) => void;
          }) => void,
        ) => {
          callback({
            set: (name, config) => {
              registered.push({ name, ...config });
            },
          });
          return { dispose: async () => {} };
        },
      },
    };

    await plugin.setup(ctx as never);

    expect(registered[0].environment).toBeUndefined();
  });
});
