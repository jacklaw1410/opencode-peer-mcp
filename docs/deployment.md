# Deployment

## Build

```bash
bun install
bun run build
```

The built entry point is `dist/index.js`. It communicates over stdio, so it must be launched by an MCP client.

## Same-machine setup

Start OpenCode normally. Its background service registers itself under `$XDG_STATE_HOME/opencode/service.json`, or `~/.local/state/opencode/service.json` when `XDG_STATE_HOME` is unset.

Add the bridge to your MCP client configuration. For OpenCode, edit `~/.config/opencode/opencode.json`:

```json
{
  "mcp": {
    "opencode-peer": {
      "type": "local",
      "command": ["node", "/path/to/opencode-peer-mcp/dist/index.js"]
    }
  }
}
```

No `servers.yaml` is needed. The bridge discovers the local server, probes it, and exposes it as `local`.

For a manually started server, set the local overrides in the `environment` block:

```json
{
  "mcp": {
    "opencode-peer": {
      "type": "local",
      "command": ["node", "/path/to/opencode-peer-mcp/dist/index.js"],
      "environment": {
        "OPENCODE_PEER_MCP_LOCAL_URL": "http://127.0.0.1:4096",
        "OPENCODE_PEER_MCP_LOCAL_PASSWORD": "set-in-the-launch-environment"
      }
    }
  }
}
```

Both overrides take precedence over the service registration. The `environment` block is client configuration, not a general secret store. Prefer inheriting secrets from the process environment where the client supports it.

## Cross-machine setup

Add a config file only when you need servers on other machines:

```json
{
  "mcp": {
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
```

A config file disables discovery, so include the local server if you still want it. Secrets stay in the process environment and are referenced by name in the config file.

Set `OPENCODE_PEER_MCP_WRITE_ENABLED` to the exact lowercase string `"true"` only when write access is intended. Values such as `"True"`, `"1"`, or boolean `true` do not enable writes.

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
