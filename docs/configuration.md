# Configuration

## Zero-config local discovery

A config file is optional. When `servers.yaml` does not exist, the bridge discovers the OpenCode server running on this machine and exposes it as `local`. Listing servers, reading sessions, searching, comparing, and the gated write tools all work without a config file.

Discovery reads OpenCode's local service registration:

- `$XDG_STATE_HOME/opencode/service.json`, or
- `~/.local/state/opencode/service.json` when `XDG_STATE_HOME` is unset.

The registration contains the server URL and, when the server has a password, its Basic auth password. The bridge probes the server before use. If no healthy local server is found, startup logs an actionable warning and starts with no servers; it does not fail. The password is never logged and never returned by a tool.

The implicit server has an empty write allowlist. Use `allowed: true` on a write call, or create a config file with an allowlist, to permit writes.

### Manual local server

For a server started by hand with `opencode serve`, set:

| Variable                           | Purpose                                              |
| ---------------------------------- | ---------------------------------------------------- |
| `OPENCODE_PEER_MCP_LOCAL_URL`      | Base URL of the local server.                        |
| `OPENCODE_PEER_MCP_LOCAL_PASSWORD` | Optional Basic auth password. Omit for `auth: none`. |

These overrides take precedence over the service registration. The same probe runs before the server is used.

## Config file

Create a YAML file to add machines or to control allowlists. Default path: `~/.config/opencode-peer-mcp/servers.yaml`, derived from `$HOME`. If `HOME` is unset, the path becomes `/.config/opencode-peer-mcp/servers.yaml`. Override with `OPENCODE_PEER_MCP_CONFIG`.

When a config file exists, discovery does not run. Only the servers in the file are available, even when the file declares no servers. Duplicate server ids are rejected.

## Server fields

| Field          | Required | Description                                                                                           |
| -------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `id`           | yes      | Stable server identifier used by tools.                                                               |
| `description`  | no       | What the server is best used for. Agents use it to choose a server.                                   |
| `url`          | yes      | Base URL of the OpenCode server.                                                                      |
| `password_env` | no       | Environment variable holding the Basic auth password. Required when `auth` is `basic`.                |
| `auth`         | yes      | Authentication mode: `basic` or `none`.                                                               |
| `timeout_ms`   | no       | Per-request timeout; defaults to `15000`.                                                             |
| `allowlist`    | no       | Session ids allowed for writes; `*` allows all sessions and create. `create` allows session creation. |

Example:

```yaml
servers:
  - id: local
    description: General coding and repository work
    url: http://127.0.0.1:49374
    auth: none
    timeout_ms: 10000
    allowlist:
      - '*'
  - id: remote_1
    description: Data analysis, reporting, and dashboards
    url: http://100.64.0.12:49374
    password_env: OPENCODE_REMOTE_PASSWORD
    auth: basic
```

## Authentication

`auth` is required on every server entry. `basic` requires `password_env` and uses the fixed username `opencode`; the config schema does not expose a username field. `none` sends no credentials and is typical for a local OpenCode server.

OpenCode implements HTTP Basic auth only. The config schema accepts only `basic` and `none`. `auth: bearer` and `token_env` are rejected with a validation error.

Secrets are read from the environment at startup. A missing referenced variable aborts startup for all configured servers.

## Choosing a server

Server-addressed tools accept an optional `server` argument:

- With exactly one available server, omit it. The bridge uses that server.
- With multiple servers, pass the server id. Omission returns an error listing the available ids.
- An explicit `server` value behaves as before.

`sessions_search` accepts an optional `servers` array and searches every available server when omitted.

## Environment variables

| Variable                           | Purpose                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------ |
| `OPENCODE_PEER_MCP_CONFIG`         | Config file path.                                                        |
| `OPENCODE_PEER_MCP_LOCAL_URL`      | Local server URL override. Takes precedence over registration discovery. |
| `OPENCODE_PEER_MCP_LOCAL_PASSWORD` | Local server Basic auth password override.                               |
| `OPENCODE_PEER_MCP_WRITE_ENABLED`  | Set to the exact lowercase string `true` to enable writes.               |
| `OPENCODE_PEER_MCP_AUDIT_LOG`      | Audit log path; defaults to `~/.opencode-peer-mcp/audit.log`.            |

## Write access

To allow writes:

1. Set `OPENCODE_PEER_MCP_WRITE_ENABLED=true` (exact lowercase string).
2. Add the target session id to the server allowlist, use `*`, or pass `allowed: true` on the write tool call. For `session_create`, allowlist `create` or use `*`.

`allowed: true` is caller-supplied and bypasses the allowlist, so the allowlist is not a security boundary against clients that can set it. Denied writes are recorded in the audit log and return an error to the MCP client.
