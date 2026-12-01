# Troubleshooting

## No local server discovered

Symptom: `opencode-peer-mcp: no config file and no local OpenCode service registration at ...; starting with no servers`.

Fix: start OpenCode with `opencode serve --service` so it writes `$XDG_STATE_HOME/opencode/service.json` (default `~/.local/state/opencode/service.json`). If you start a server manually, set `OPENCODE_PEER_MCP_LOCAL_URL` and, when the server has a password, `OPENCODE_PEER_MCP_LOCAL_PASSWORD`.

## Local server found but not healthy

Symptom: `... did not answer its health probe (HTTP 401)` or a connection error.

Fix: check that the registered URL is reachable and that the registered password is current. For a manual server, verify `OPENCODE_PEER_MCP_LOCAL_URL` and `OPENCODE_PEER_MCP_LOCAL_PASSWORD`. The password is never printed in the warning.

## Bearer auth rejected

Symptom: `Bearer auth is not supported by OpenCode` or `Bearer tokens are not supported`.

Fix: OpenCode implements HTTP Basic auth only. Replace `auth: bearer` with `auth: basic` plus `password_env`, or use `auth: none`. Remove `token_env`.

## Missing environment variable

Symptom: `Environment variable "..." is not set for server "..."`.

Fix: set the referenced variable in the process that launches the MCP server. One missing secret aborts startup for all configured servers.

## Server argument required

Symptom: `Multiple servers are available: alpha, beta. Pass the "server" argument to choose one.`

Fix: pass `server` with one of the listed ids. With exactly one available server, the argument can be omitted. For `sessions_compare`, pass `server_a` and `server_b` as needed.

## Unknown server

Symptom: `Unknown server: <id>`.

Fix: check `servers_list` and pass an exact id. A config file disables local discovery, so the implicit `local` server exists only when no config file is present.

## Write denied

Symptom: `Write denied: writes disabled` or `Write denied: session not allowlisted`.

Fix: set `OPENCODE_PEER_MCP_WRITE_ENABLED=true` (exact lowercase string), then add the session id or `*` to the server allowlist. `session_create` needs the `create` token or `*`. You can also pass `allowed: true` on the tool call, but that bypasses the allowlist; withhold it from untrusted clients. The implicit `local` server has an empty allowlist. Denials are recorded in the audit log.

## Scheduled prompt did not fire

`session_schedule` is in-process and fire-and-forget. It does not survive a restart and is not re-checked against the write gate when the timer fires. Use OpenCode automations for recurring or durable work.

## Response exceeds limit

Symptom: `Response exceeds 5242880 bytes`.

Fix: reduce requested `limit`, narrow the query, or inspect the session directly on the OpenCode server.

## Integration tests fail

Fix: ensure `opencode` is on `PATH`. Fixtures use disposable directories under `/tmp` (override with `OPENCODE_PEER_MCP_INTEGRATION_ROOT`) and fixed ports `49421`–`49424`. The release workflow sets `OPENCODE_PASSWORD` for fixture servers.

## Audit log location

Default: `~/.opencode-peer-mcp/audit.log`. Override with `OPENCODE_PEER_MCP_AUDIT_LOG`.
