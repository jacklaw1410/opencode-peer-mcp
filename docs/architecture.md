# Architecture

This project is an external bridge between an MCP client and one or more OpenCode servers. It does not modify OpenCode configuration and does not provide native session-to-session communication. Same-machine use is the default path; cross-machine servers are optional.

## Components

- **Bootstrap** (`src/index.ts`): loads servers, constructs the service and MCP server, connects a stdio transport. Startup exits with code 1 if config resolution fails.
- **Server loader** (`src/bootstrap.ts`): uses the YAML config when the file exists. When it is missing, falls back to local discovery.
- **Config loader** (`src/config.ts`): reads YAML, validates it, rejects duplicate ids, and produces resolved server records. Accepts only `basic` and `none` auth.
- **Local discovery** (`src/discovery.ts`): reads OpenCode's local service registration or the local environment overrides, probes the server, and returns the implicit `local` server. Discovery failures log an actionable warning and yield no servers.
- **Auth resolver** (`src/auth.ts`): converts secret references into runtime credentials. Supports `basic` and `none`. Basic auth uses the fixed username `opencode`; the config schema does not expose a username field.
- **HTTP client** (`src/http.ts`): calls the OpenCode OpenAPI over `fetch`. Applies timeouts, retries GET requests on 5xx responses and network/timeout errors, and caps responses at 5 MiB. Without `content-length`, the cap uses `text.length` (UTF-16 code units), so multi-byte JSON can exceed 5 MiB on the wire.
- **Peer service** (`src/service.ts`): implements the bridge operations and owns the write gate and audit logging. Resolves an omitted `server` argument when exactly one server is available.
- **Permission gate** (`src/permission.ts`): evaluates global write enablement plus session allowlisting.
- **MCP server** (`src/server.ts`): registers tools, parameter schemas, and read/write hints.
- **Logger** (`src/logger.ts`): appends JSON audit records to a local file.

## Startup sequence

1. Read the config file at `OPENCODE_PEER_MCP_CONFIG` or `~/.config/opencode-peer-mcp/servers.yaml`.
2. If the file exists, use its servers and stop. Discovery does not run.
3. If the file is missing, apply `OPENCODE_PEER_MCP_LOCAL_URL` and `OPENCODE_PEER_MCP_LOCAL_PASSWORD` when set.
4. Otherwise read `$XDG_STATE_HOME/opencode/service.json` (default `~/.local/state/opencode/service.json`).
5. Probe the candidate server with `GET /api/info`. On success, expose it as `local`. On failure, log an actionable warning and start with no servers.

## Trust boundaries

1. **MCP client ↔ bridge**: stdio JSON-RPC. The client supplies tool arguments. All arguments are validated with Zod before reaching the service.
2. **Bridge ↔ OpenCode server**: HTTP with optional Basic auth. Config credentials come from environment variables named in the config; discovered credentials come from OpenCode's local service registration or the local environment overrides. Passwords are never logged or returned by a tool.
3. **Write boundary**: mutating tools pass through `evaluatePermission`. A denied write is logged and never sent to OpenCode.

## Server model

Servers come from one of two sources:

- **Config**: explicit entries in `servers.yaml`. A config file always disables discovery, including an empty one.
- **Discovery**: the implicit `local` server, available only when no config file exists. Discovery honors the local environment overrides first, then OpenCode's service registration, and probes the server before use.

Each server has a stable `id`, an optional `description` of its intended use, a base `url`, an auth mode, a timeout, and an allowlist. The implicit `local` server has an empty allowlist.

## Session identity

A session is addressed as `server_id` plus `session_id`. Tools carry the server id in the `server` parameter. The argument is optional when exactly one server is available; with multiple servers the service returns a clear error listing the available ids. Cross-server operations (`sessions_search`, `sessions_compare`) include the server id in their results.

## Write model

Writes are disabled by default. A write executes only when:

1. `OPENCODE_PEER_MCP_WRITE_ENABLED=true`; and
2. the target session is in the server allowlist, the allowlist contains `*`, or the caller passes `allowed: true`.

`session_create` uses the literal allowlist entry `create`; `*` covers create as well. `allowed` is a caller-supplied argument that bypasses the allowlist, so the allowlist is not a security boundary against clients that can supply it.

`session_schedule` checks permission when the timer is registered. The timer callback does not re-check permission; disabling writes or editing the allowlist afterwards does not cancel a queued prompt. An invalid `delay` throws before any audit entry is written.

## Audit log

Allowed and denied write attempts are appended as JSON lines to `OPENCODE_PEER_MCP_AUDIT_LOG` or `~/.opencode-peer-mcp/audit.log`. Entries include `timestamp`, `level` (`info`, `warn`, or `error`), `server`, `session`, `tool`, `allowlistDecision`, and `result`.

Example:

```json
{
  "timestamp": "2026-11-22T12:00:00.000Z",
  "level": "warn",
  "server": "local",
  "session": "ses_123",
  "tool": "session_prompt",
  "allowlistDecision": "writes disabled",
  "result": "denied"
}
```
