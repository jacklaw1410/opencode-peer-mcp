<h1 align="center">OpenCode Peer MCP</h1>

<p align="center">
  <strong>Let one OpenCode agent read, search, compare, and prompt other OpenCode sessions — on this machine first, across machines when you need it.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/opencode-peer-mcp"><img alt="npm version" src="https://img.shields.io/npm/v/opencode-peer-mcp?style=flat-square&color=0550ae"></a>
  <a href="https://github.com/jacklaw1410/opencode-peer-mcp/actions/workflows/ci.yml"><img alt="CI status" src="https://img.shields.io/github/actions/workflow/status/jacklaw1410/opencode-peer-mcp/ci.yml?branch=main&style=flat-square&color=1a7f37"></a>
  <a href="https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/jacklaw1410/opencode-peer-mcp?style=flat-square&color=57606a"></a>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/tools.md">Tools</a> ·
  <a href="https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/configuration.md">Configuration</a>
</p>

## Why this exists

- **Sessions are isolated.** OpenCode sessions cannot share context, even on the same machine.
- **Same machine, no setup.** Without a config file, the bridge discovers the local OpenCode server from its service registration and exposes it as `local`.
- **Across machines, when needed.** Add remote servers in config to read, search, and compare sessions on a workstation without copying context by hand.

## Demo

Two OpenCode servers, each with its own session:

![Terminal recording: servers_list lists laptop and workstation, sessions_search finds a billing migration session on each, and session_get opens the workstation session.](https://github.com/jacklaw1410/opencode-peer-mcp/raw/main/docs/assets/demo.gif?raw=true)

## Quickstart

1. OpenCode (V2): install the bridge as an OpenCode plugin.

   ```bash
   opencode plugin add opencode-peer-mcp
   ```

   This installs the package and registers the bundled MCP server as `opencode-peer` in your global OpenCode configuration. No separate MCP entry is needed — do not add one as well. Settings that were environment variables can be passed as plugin options:

   ```jsonc
   {
     "plugins": [
       {
         "package": "opencode-peer-mcp",
         "options": {
           "configPath": "/home/you/.config/opencode-peer-mcp/servers.yaml",
           "writeEnabled": false,
           "auditLog": "/home/you/.opencode-peer-mcp/audit.log",
         },
       },
     ],
   }
   ```

   To remove it again: `opencode plugin remove opencode-peer-mcp`.

2. Other MCP clients, or manual OpenCode setup: install the CLI and register it as a local MCP server.

   ```bash
   npm install -g opencode-peer-mcp
   ```

   For OpenCode, edit `~/.config/opencode/opencode.json`:

   ```json
   {
     "mcp": {
       "opencode-peer": {
         "type": "local",
         "command": ["opencode-peer-mcp"]
       }
     }
   }
   ```

   Without a `servers.yaml`, the bridge discovers the OpenCode server running on this machine and calls it `local`.

3. Restart your client and ask:

   > List my servers, then find sessions about the billing migration.

Discovery reads OpenCode's service registration at `$XDG_STATE_HOME/opencode/service.json`, or `~/.local/state/opencode/service.json` when `XDG_STATE_HOME` is unset. For a server started manually, add it to `servers.yaml` with its URL and password.

## Prompt workflows

The basic workflow is create-and-prompt: call `session_prompt` without `session_id` to create a new peer session and send the first prompt in one call. Pass `directory` to choose the working directory; omit it to use the recipient server's default directory. `title`, `agent`, and `model` are optional creation settings.

To prompt an existing session, pass its `session_id`. `session_id` and `directory` are mutually exclusive, and creation settings cannot be combined with `session_id`.

Creating needs global write enablement plus the `create` allowlist token (or `*`). That create decision also authorizes the first prompt. The `create` token never authorizes an existing session. Every result includes `session_id` and `created`.

## Update workflows

Update an existing session with `session_update` when you need to change its working directory, title, archive state, or model without sending a prompt. Pass at least one of `directory`, `title`, `archived`, or `model`. `archived: true` archives the session and `archived: false` restores it. Title and archive changes go in one session PATCH when both are supplied. It uses the existing-session write gate, so the `create` token never authorizes an update.

After the gate, the tool reads the session with `GET /api/session/{sessionID}` and compares each requested field with the current state. Directory equality ignores trailing separators only, preserving the root `/`; the caller's original value is still sent, so server path rewriting can still force a repeat write. Already-matching fields are skipped, so only differing fields are written. Pending writes keep the fixed order directory, title/archive PATCH, then model. Success returns `session_id`, `updated` in applied order, and `unchanged` in canonical directory, title, archived, model field order. A repeated identical call returns `updated: []`. If the read fails, no write is attempted and the error says retrying is safe.

Updates remain non-atomic with no rollback. The call stops at the first failure, earlier writes remain applied, and later fields are not attempted. The error and audit entry report applied, unchanged, failed, and not-attempted fields. Retrying after a partial failure re-reads state and skips fields already at the requested value, so it is safe from duplicate effects, but success is not guaranteed. There is no compare-and-swap: concurrent writers are last-write-wins.

## Cross-machine use

Create `~/.config/opencode-peer-mcp/servers.yaml` only when you want additional machines:

```yaml
servers:
  - id: laptop
    description: General coding and repository work
    url: http://127.0.0.1:49374
    password_env: OPENCODE_LOCAL_PASSWORD
  - id: workstation
    description: Data analysis, reporting, and dashboards
    url: http://127.0.0.2:49374
    password_env: OPENCODE_WORKSTATION_PASSWORD
```

Every server uses HTTP Basic auth. `password_env` names the environment variable holding its password; the username is fixed to `opencode`. Secrets are referenced by name, never stored in the file.

When a config file exists, discovery does not run and only configured servers are used. With multiple servers, pass `server` on server-addressed tools. With exactly one server, you can omit it. `sessions_search` always searches every server unless you pass `servers`.

> [!IMPORTANT]
> Keep OpenCode servers on a trusted private network. We highly recommend [Tailscale](https://tailscale.com/) or a similar private subnetting service for cross-machine access. Do not expose an OpenCode server directly to the public internet.

## What you get

| Group         | Tools                                                                                                                       | Notes                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Servers       | `servers_list`, `server_get`                                                                                                | Discover available targets and descriptions. |
| Read          | `sessions_list`, `session_get`, `session_status`, `session_messages`, `session_diff`, `sessions_search`, `sessions_compare` | Never mutate OpenCode state.                 |
| Write (gated) | `session_prompt`, `session_update`, `session_interrupt`, `session_schedule`                                                 | Require the write gate and allowlist.        |

Full parameters and return shapes: [docs/tools.md](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/tools.md).

## Write access and audit

Writes are disabled by default. To enable them:

1. Set `OPENCODE_PEER_MCP_WRITE_ENABLED=true` (exact lowercase string).
2. Configure the allowlist:
   - Add `create` (or `*`) to allow new sessions created through `session_prompt`. The create token covers that new session and its first prompt.
   - Add a session id (or `*`) to allow writes to an existing session.
   - `create` never authorizes an existing session, even one whose id is `create`.

The implicit `local` server allows all sessions. Configured servers use their own allowlists. No tool argument can bypass an allowlist; only server configuration grants write access.

Denied and allowed writes go to `~/.opencode-peer-mcp/audit.log`. Override the path with `OPENCODE_PEER_MCP_AUDIT_LOG`.

## Documentation

- [Architecture](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/architecture.md)
- [Configuration](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/configuration.md)
- [MCP tools](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/tools.md)
- [Deployment](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/deployment.md)
- [Testing](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/testing.md)
- [Evals](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/evals.md)
- [Troubleshooting](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/troubleshooting.md)
- [Versioning](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/versioning.md)
- [Release](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/release.md)
- [MCP Registry](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/mcp-registry.md)
- [Examples](https://github.com/jacklaw1410/opencode-peer-mcp/tree/main/examples)

## Development

Use the Bun canary build. `bun lint` exists only in canary builds: `bun upgrade --canary`.

- `bun install`: installs dependencies and points Git at the committed `.githooks/` directory.
- `bun run test`: unit tests.
- `bun run test:integration`: starts fixture OpenCode servers. Requires `opencode` on `PATH`.
- `bun run typecheck`, `bun run lint`, `bun run format:check`: static checks.

The pre-commit hook runs `bun fmt --staged`, `bun lint --staged --fix`, `bun check`, and `bun check -p tsconfig.tests.json`. Run the commit with the canary `bun` first on `PATH`.

## Contributing

See [CONTRIBUTING.md](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See [LICENSE](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/LICENSE).
