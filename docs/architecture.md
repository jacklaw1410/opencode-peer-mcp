# Architecture

This project is an external bridge between an MCP client and one or more OpenCode servers. It does not modify OpenCode configuration and does not provide native session-to-session communication. Same-machine use is the default path; cross-machine servers are optional.

## Components

- **Bootstrap** (`src/index.ts`): loads servers, constructs the service and MCP server, connects a stdio transport. Startup exits with code 1 if config resolution fails.
- **Server loader** (`src/bootstrap.ts`): uses the YAML config when the file exists. When it is missing, falls back to local discovery.
- **Config loader** (`src/config.ts`): reads YAML, validates it, rejects duplicate ids, and produces resolved server records. Every entry requires `password_env`.
- **Local discovery** (`src/discovery.ts`): reads OpenCode's local service registration, probes the server, and returns the implicit `local` server. Discovery failures log an actionable warning and yield no servers.
- **Auth resolver** (`src/auth.ts`): converts `password_env` references into HTTP Basic credentials. The username is fixed to `opencode`; the config schema does not expose a username field.
- **HTTP client** (`src/http.ts`): calls the OpenCode OpenAPI over `fetch`. Applies timeouts, retries GET requests on 5xx responses and network/timeout errors, and caps responses at 5 MiB. Without `content-length`, the cap uses `text.length` (UTF-16 code units), so multi-byte JSON can exceed 5 MiB on the wire.
- **Peer service** (`src/service.ts`): implements the bridge operations and owns the write gate and audit logging. Resolves an omitted `server` argument when exactly one server is available.
- **Permission gate** (`src/permission.ts`): evaluates global write enablement plus session allowlisting.
- **MCP server** (`src/server.ts`): registers tools, parameter schemas, and read/write hints.
- **Logger** (`src/logger.ts`): appends JSON audit records to a local file.

## Startup sequence

1. Read the config file at `OPENCODE_PEER_MCP_CONFIG` or `~/.config/opencode-peer-mcp/servers.yaml`.
2. If the file exists, use its servers and stop. Discovery does not run.
3. Otherwise read `$XDG_STATE_HOME/opencode/service.json` (default `~/.local/state/opencode/service.json`).
4. Probe the candidate server with `GET /api/info` using its registered Basic password. On success, expose it as `local`. On failure, log an actionable warning and start with no servers.

## Trust boundaries

1. **MCP client ↔ bridge**: stdio JSON-RPC. The client supplies tool arguments. All arguments are validated with Zod before reaching the service.
2. **Bridge ↔ OpenCode server**: HTTP with Basic auth. Config credentials come from environment variables named in the config; discovered credentials come from OpenCode's local service registration. Passwords are never logged or returned by a tool.
3. **Write boundary**: mutating tools pass through `evaluatePermission`. A denied write is logged and never sent to OpenCode.

## Server model

Servers come from one of two sources:

- **Config**: explicit entries in `servers.yaml`. A config file always disables discovery, including an empty one.
- **Discovery**: the implicit `local` server, available only when no config file exists. Reads OpenCode's service registration and probes the server before use.

Each server has a stable `id`, an optional `description` of its intended use, a base `url`, Basic credentials, a timeout, and an allowlist. The implicit `local` server allows all sessions.

## Session identity

A session is addressed as `server_id` plus `session_id`. Tools carry the server id in the `server` parameter. The argument is optional when exactly one server is available; with multiple servers the service returns a clear error listing the available ids. Cross-server operations (`sessions_search`, `sessions_compare`) include the server id in their results.

## Write model

Writes are disabled by default. A write executes only when:

1. `OPENCODE_PEER_MCP_WRITE_ENABLED=true`; and
2. the target session is in the server allowlist, the allowlist contains `*`, the write creates a new session and the allowlist contains `create` or `*`, or the write interrupts a session and the allowlist contains `create` or `*`.

`session_prompt` uses the literal allowlist entry `create` when it creates a session, and that decision also authorizes the first prompt to the new session. It uses the target session id when it prompts an existing session, so `create` never authorizes prompting an existing session. `session_interrupt` accepts the target session id, `*`, or `create`; `create` authorizes interrupting any session. `session_update` and `session_schedule` address existing sessions, so they use only the target session id (or `*`); `create` never authorizes them. The implicit `local` server uses `*`, so it allows every session. No tool argument can override the allowlist; only server configuration grants write access.

`session_update` runs the write gate first, then reads the session with `GET /api/session/{sessionID}` and compares each requested field with the current state. Directory equality ignores trailing separators only, preserving the root `/`; symlinks and `..` are not resolved, and the caller's original value is still sent, so server path rewriting can still force a repeat write. Archived matching requires a numeric `time.archived`, so null counts as unarchived. Already-matching fields are skipped. Pending fields are written in this fixed order: move with `POST /api/session/{sessionID}/move`, change title and/or archive state with one `PATCH /api/session/{sessionID}`, then switch model with `POST /api/session/{sessionID}/model`. This order is a policy for deterministic reporting, not an API requirement. If the read fails, no write is attempted and the error and audit report applied=none, unchanged=none, and the planned fields as not_attempted, and say retrying is safe. Updates are non-atomic: there is no rollback or transaction. The call stops at the first failed step, earlier steps remain applied, later steps are not attempted, and the error names the session, failed step, applied, unchanged, failed, and not-attempted fields. A failed title/archived PATCH applies neither field. Retrying re-reads state and skips fields already at the requested value, so it is safe from duplicate effects but not guaranteed to succeed. There is no compare-and-swap: concurrent writers are last-write-wins.

`session_schedule` checks permission when the timer is registered. The timer callback does not re-check permission; disabling writes or editing the allowlist afterwards does not cancel a queued prompt. An invalid `delay` throws before any audit entry is written.

## Audit log

Allowed and denied write attempts are appended as JSON lines to `OPENCODE_PEER_MCP_AUDIT_LOG` or `~/.opencode-peer-mcp/audit.log`. Entries include `timestamp`, `level` (`info`, `warn`, or `error`), `server`, `session`, `tool`, `allowlistDecision`, and `result`. `session_prompt` entries also include `created`. A successful create writes one entry for the new session with `created:true`; a create failure writes `session: "__create__"` with `created:false`. `session_update` writes one entry per attempt. Success results include applied and unchanged context. Failure results include applied, unchanged, failed, and not-attempted context; a read failure records that no writes were attempted. A call that supplies none of the update fields throws before any record is written.

Example:

```json
{
  "timestamp": "2026-11-22T12:00:00.000Z",
  "level": "warn",
  "server": "local",
  "session": "ses_123",
  "tool": "session_prompt",
  "allowlistDecision": "writes disabled",
  "result": "denied",
  "created": false
}
```
