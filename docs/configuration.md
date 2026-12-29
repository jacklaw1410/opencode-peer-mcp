# Configuration

## Zero-config local discovery

A config file is optional. When `servers.yaml` does not exist, the bridge discovers the OpenCode server running on this machine and exposes it as `local`. Listing servers, reading sessions, searching, comparing, and the gated write tools all work without a config file.

Discovery reads OpenCode's local service registration:

- `$XDG_STATE_HOME/opencode/service.json`, or
- `~/.local/state/opencode/service.json` when `XDG_STATE_HOME` is unset.

The registration contains the server URL and its Basic auth password. The bridge probes the server before use. If no healthy local server is found, startup logs an actionable warning and starts with no servers; it does not fail. The password is never logged and never returned by a tool.

The implicit server's allowlist contains `*`, so it does not block any session. As with every server, writes still require `OPENCODE_PEER_MCP_WRITE_ENABLED=true`.

For a server started by hand with `opencode serve`, add it to `servers.yaml` with its URL and password instead of relying on discovery.

## Config file

Create a YAML file to add machines or to control allowlists. Default path: `~/.config/opencode-peer-mcp/servers.yaml`, derived from `$HOME`. If `HOME` is unset, the path becomes `/.config/opencode-peer-mcp/servers.yaml`. Override with `OPENCODE_PEER_MCP_CONFIG`.

When a config file exists, discovery does not run. Only the servers in the file are available, even when the file declares no servers. Duplicate server ids are rejected.

## Server fields

| Field          | Required | Description                                                                                                                                                                                                           |
| -------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | yes      | Stable server identifier used by tools.                                                                                                                                                                               |
| `description`  | no       | What the server is best used for. Agents use it to choose a server.                                                                                                                                                   |
| `url`          | yes      | Base URL of the OpenCode server.                                                                                                                                                                                      |
| `password_env` | yes      | Environment variable holding the Basic auth password.                                                                                                                                                                 |
| `timeout_ms`   | no       | Per-request timeout; defaults to `15000`.                                                                                                                                                                             |
| `allowlist`    | no       | Session ids allowed for writes; `*` allows all sessions and create. `create` lets `session_prompt` create a session and allows `session_interrupt` on any session; it never authorizes other existing-session writes. |

Example:

```yaml
servers:
  - id: local
    description: General coding and repository work
    url: http://127.0.0.1:49374
    password_env: OPENCODE_LOCAL_PASSWORD
    timeout_ms: 10000
    allowlist:
      - '*'
  - id: remote_1
    description: Data analysis, reporting, and dashboards
    url: http://127.0.0.2:49374
    password_env: OPENCODE_REMOTE_PASSWORD
```

## Authentication

Every server uses HTTP Basic auth, because OpenCode always requires it. `password_env` is required and names the environment variable holding the password. The username is fixed to `opencode`; the config schema does not expose a username field.

Secrets are read from the environment at startup. A missing referenced variable aborts startup for all configured servers.

## Choosing a server

Server-addressed tools accept an optional `server` argument:

- With exactly one available server, omit it. The bridge uses that server.
- With multiple servers, pass the server id. Omission returns an error listing the available ids.
- An explicit `server` value behaves as before.

`sessions_search` accepts an optional `servers` array and searches every available server when omitted.

## Environment variables

| Variable                          | Purpose                                                       |
| --------------------------------- | ------------------------------------------------------------- |
| `OPENCODE_PEER_MCP_CONFIG`        | Config file path.                                             |
| `OPENCODE_PEER_MCP_WRITE_ENABLED` | Set to the exact lowercase string `true` to enable writes.    |
| `OPENCODE_PEER_MCP_AUDIT_LOG`     | Audit log path; defaults to `~/.opencode-peer-mcp/audit.log`. |

In OpenCode, these variables are set through the `opencode-peer` entry under `mcp.servers` in `opencode.json` — either with `--env` flags when running `opencode mcp add`, or directly in the entry's `environment` object. Values support `{env:NAME}` substitution from the launching environment, so secrets named by `password_env` can be passed through without being written to the file.

Do not confuse this with OpenCode's own MCP `timeout` setting on the same entry: that bounds the MCP transport (startup, catalog, execution), while `timeout_ms` in `servers.yaml` bounds each HTTP request the bridge makes to an OpenCode server. They are independent.

## Write access

To allow writes:

1. Set `OPENCODE_PEER_MCP_WRITE_ENABLED=true` (exact lowercase string).
2. Allow the target session: configured servers use their allowlist (`*` allows all, `create` lets `session_prompt` create a session and allows `session_interrupt` on any session); `create` never authorizes other existing-session writes. The implicit `local` server allows all sessions.

No tool argument can bypass the allowlist. Denied writes are recorded in the audit log and return an error to the MCP client.
