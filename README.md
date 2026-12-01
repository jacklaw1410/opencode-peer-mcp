<h1 align="center">OpenCode Peer MCP</h1>

<p align="center">
  <strong>Bridge OpenCode sessions across machines, so one agent can search, compare, and prompt remote work.</strong>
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
- **Work across machines.** Your laptop session can read, search, and compare sessions on a workstation without copying context by hand.

## Demo

Illustrative session with two configured servers:

```text
> List my servers, then find sessions about the billing migration.

servers_list
  laptop       General coding and repository work
  workstation  Data analysis, reporting, and dashboards

sessions_search  query="billing migration"
  laptop/ses_4f2a       Refactor invoice retry logic
  workstation/ses_9c1d  Billing migration rollout plan
```

## Quickstart

1. Install the CLI:

   ```bash
   npm install -g opencode-peer-mcp
   ```

2. Create the config file at `~/.config/opencode-peer-mcp/servers.yaml`:

   ```yaml
   servers:
     - id: laptop
       description: General coding and repository work
       url: http://127.0.0.1:49374
       auth: none
     - id: workstation
       description: Data analysis, reporting, and dashboards
       url: http://127.0.0.2:49374
       auth: basic
       password_env: OPENCODE_WORKSTATION_PASSWORD
   ```

   Secrets are referenced by environment variable name, never stored in the file. `auth: none` is typical for a local OpenCode server.

   > [!IMPORTANT]
   > Keep OpenCode servers on a trusted private network. We highly recommend [Tailscale](https://tailscale.com/) or a similar private subnetting service for cross-machine access. Do not expose an OpenCode server directly to the public internet.

3. Add the bridge to your MCP client. For OpenCode, edit `~/.config/opencode/opencode.json`:

   ```json
   {
     "mcp": {
       "opencode-peer": {
         "type": "local",
         "command": ["opencode-peer-mcp"],
         "environment": {
           "OPENCODE_PEER_MCP_CONFIG": "/home/you/.config/opencode-peer-mcp/servers.yaml"
         }
       }
     }
   }
   ```

4. Restart your client and ask:

   > List my configured servers, then find sessions about the billing migration on both.

## What you get

| Group         | Tools                                                                                                                       | Notes                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Servers       | `servers_list`, `server_get`                                                                                                | Discover configured targets and descriptions. |
| Read          | `sessions_list`, `session_get`, `session_status`, `session_messages`, `session_diff`, `sessions_search`, `sessions_compare` | Never mutate OpenCode state.                  |
| Write (gated) | `session_create`, `session_prompt`, `session_interrupt`, `session_schedule`                                                 | Require the write gate and allowlist.         |

Full parameters and return shapes: [docs/tools.md](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/docs/tools.md).

## Write access and audit

Writes are disabled by default. To enable them:

1. Set `OPENCODE_PEER_MCP_WRITE_ENABLED=true` (exact lowercase string).
2. Allowlist target sessions in the config, use `*` for all sessions, or add `create` for `session_create`.

Each write tool also accepts `allowed: true`. That flag is caller-supplied and bypasses the allowlist, so do not expose write tools to untrusted clients.

Denied and allowed writes go to `~/.opencode-peer-mcp/audit.log`. Override the path with `OPENCODE_PEER_MCP_AUDIT_LOG`.

## FAQ

### Does an agent get write access by default?

No. Write tools are disabled unless `OPENCODE_PEER_MCP_WRITE_ENABLED=true` is set and the target session is allowlisted.

### Can two OpenCode sessions share context directly?

No. Sessions are isolated, even on the same machine. The bridge lets one agent read, search, compare, and prompt another session.

### Does it work with MCP clients other than OpenCode?

Yes. It is a standard MCP server over stdio, so any MCP client can connect. OpenCode is just the common case.

### Is it safe to expose an OpenCode server to the internet?

No. Keep OpenCode servers on a trusted private network such as Tailscale. The bridge does not add transport security.

### Can one client reach both local and remote machines?

Yes. Each configured server points at a URL, so `127.0.0.1` and a private network address work the same way.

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
- [Examples](https://github.com/jacklaw1410/opencode-peer-mcp/tree/main/examples)

## Development

Use the Bun canary build. `bun lint` exists only in canary builds: `bun upgrade --canary`.

- `bun install`: installs dependencies and points Git at the committed `.githooks/` directory.
- `bun run test`: unit tests.
- `bun run test:integration`: starts two OpenCode servers. Requires `opencode` on `PATH`.
- `bun run typecheck`, `bun run lint`, `bun run format:check`: static checks.

The pre-commit hook runs `bun fmt --staged`, `bun lint --staged --fix`, `bun check`, and `bun check -p tsconfig.tests.json`. Run the commit with the canary `bun` first on `PATH`.

## Contributing

See [CONTRIBUTING.md](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See [LICENSE](https://github.com/jacklaw1410/opencode-peer-mcp/blob/main/LICENSE).
