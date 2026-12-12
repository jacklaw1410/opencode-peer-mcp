# Deployment

## Build

```bash
bun install
bun run build
```

The built entry point is `dist/index.js`. It communicates over stdio, so it must be launched by an MCP client.

## Same-machine setup

Start OpenCode normally. Its background service registers itself under `$XDG_STATE_HOME/opencode/service.json`, or `~/.local/state/opencode/service.json` when `XDG_STATE_HOME` is unset.

For OpenCode, register the bridge with `opencode mcp add`:

```bash
opencode mcp add opencode-peer -- npx -y opencode-peer-mcp
```

This writes an `opencode-peer` entry under `mcp.servers` in the project `opencode.json`, with `npx` fetching the published package on first use. The registration applies to this project.

For other MCP clients, or to run a local build, register the bridge manually. For OpenCode, add this entry under `mcp.servers` in `opencode.json`:

```json
{
  "mcp": {
    "servers": {
      "opencode-peer": {
        "type": "local",
        "command": ["node", "/path/to/opencode-peer-mcp/dist/index.js"]
      }
    }
  }
}
```

No `servers.yaml` is needed. The bridge discovers the local server, probes it, and exposes it as `local`.

For a manually started server, add it to `servers.yaml` with its URL and password. Discovery only reads the OpenCode service registration.

## Cross-machine setup

Add a config file only when you need servers on other machines:

```json
{
  "mcp": {
    "servers": {
      "opencode-peer": {
        "type": "local",
        "command": ["node", "/path/to/opencode-peer-mcp/dist/index.js"],
        "environment": {
          "OPENCODE_PEER_MCP_CONFIG": "/home/jack/.config/opencode-peer-mcp/servers.yaml",
          "OPENCODE_PEER_MCP_WRITE_ENABLED": "false"
        }
      }
    }
  }
}
```

A config file disables discovery, so include the local server if you still want it. Secrets stay in the process environment and are referenced by name in the config file.

Set `OPENCODE_PEER_MCP_WRITE_ENABLED` to the exact lowercase string `"true"` only when write access is intended. Values such as `"True"`, `"1"`, or boolean `true` do not enable writes.

## Customized OpenCode configuration

`opencode mcp add` writes the registration; customize it by editing the `opencode-peer` entry it created in the project `opencode.json`. Environment variables can also be passed at add time with repeated `--env` flags, for example `--env OPENCODE_PEER_MCP_WRITE_ENABLED=false` before the `--` separator.

A customized entry looks like this:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "opencode-peer": {
        "type": "local",
        "command": ["npx", "-y", "opencode-peer-mcp"],
        "cwd": ".",
        "environment": {
          "OPENCODE_PEER_MCP_CONFIG": "/home/you/.config/opencode-peer-mcp/servers.yaml",
          "OPENCODE_PEER_MCP_WRITE_ENABLED": "false",
          "OPENCODE_PEER_MCP_AUDIT_LOG": "/home/you/.opencode-peer-mcp/audit.log",
          "OPENCODE_LOCAL_PASSWORD": "{env:OPENCODE_LOCAL_PASSWORD}",
        },
        "disabled": false,
        "timeout": { "startup": 30000, "execution": 120000 },
      },
    },
  },
}
```

- `command` is the executable and its arguments. `npx -y opencode-peer-mcp` fetches the published package; point it at a local build with `["node", "/path/to/opencode-peer-mcp/dist/index.js"]` instead.
- `cwd` sets the server process working directory. Relative paths resolve from the workspace.
- `environment` adds variables to the bridge process environment on top of what OpenCode inherited. Use `{env:NAME}` to substitute a value from the launching environment instead of writing the secret into the file; shell expressions such as `$NAME` are not expanded.
- `disabled: true` keeps the entry configured without connecting it.
- `timeout` sets MCP transport timeouts in milliseconds (`startup`, `catalog`, `execution`). These are independent of the per-request `timeout_ms` in `servers.yaml`; see [Configuration](configuration.md#environment-variables).
- `codemode: false` exposes the bridge tools directly instead of through Code Mode.

Configuration precedence matters when the same server name appears in several files: a higher-precedence file replaces the entire server object for that name, so repeat every field the override needs, or use a different name for a separate connection.

## Filesystem

| Path                 | Purpose                                                                        |
| -------------------- | ------------------------------------------------------------------------------ |
| Config file          | Optional server registry. Default: `~/.config/opencode-peer-mcp/servers.yaml`. |
| Service registration | Read-only discovery input. Default: `~/.local/state/opencode/service.json`.    |
| Audit log            | Append-only write record. Default: `~/.opencode-peer-mcp/audit.log`.           |

The audit log directory is created automatically. Ensure the launching user can write to it.

## Operational notes

- With no config file, the bridge probes the discovered local server before use. A failed discovery logs a warning and starts with no servers.
- With a config file, the bridge does not discover or health-check servers at startup.
- Scheduled prompts are in-process and lost on restart. Use OpenCode automations for recurring work.
- HTTP responses are capped at 5 MiB. The cap uses `content-length` when present; otherwise it uses UTF-16 code-unit length, so multi-byte JSON can exceed 5 MiB on the wire. GET requests retry on 5xx responses, timeouts, and network errors.
- `node dist/index.js` exits with an error if config validation fails.
