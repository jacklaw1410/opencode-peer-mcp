# Glossary

## Server

An OpenCode instance the peer MCP can address. Either configured in `servers.yaml` with a user-supplied `server_id`, or the implicit `local` server discovered on this machine when no config file exists. Every server uses HTTP Basic auth with username `opencode`.

## Local server

The implicit server with id `local`. Available only when no config file exists. Discovered from OpenCode's service registration, then probed before use. Uses the registered Basic password and allows all sessions for writes.

## Discovery

The startup path that finds the local server when no config file exists. Reads the service registration, probes the server, and starts with no servers on failure.

## Session

An OpenCode session. Addressed externally as `server_id/session_id`. OpenCode sessions do not natively communicate with each other.

## Session prompt

A write that sends a prompt to a session. Without `session_id`, it creates one new peer session and sends the first prompt to it. The create path accepts `directory`, `title`, `agent`, and `model`; omitting `directory` uses the recipient server's default. Every result includes `session_id` and `created`. It is the only way to create a session.

## Create token

The allowlist entry `create` (or `*`) that permits `session_prompt` to spawn one new session and drive its first prompt, and permits `session_interrupt` on any session. The same create decision authorizes that first prompt. It never authorizes other writes to an existing session (prompting, updating, scheduling), even one whose id is `create`.

## Session update

A write that moves an existing session to another directory, changes its title or archive state, and/or switches its model without sending a prompt. Requires at least one of those changes. Uses the existing-session write gate, so `create` never authorizes it. After the gate it reads the session, writes only fields that differ, and reports `updated` and `unchanged`. Directory equality ignores trailing separators only; archived matching requires a numeric `time.archived`. Updates are non-atomic: the call stops at the first failure with no rollback. Retrying re-reads state and skips fields already at target, so it is safe from duplicate effects. There is no compare-and-swap; concurrent writers are last-write-wins.

## Peer bridge

The external MCP role of this project: list, read, compare, and optionally interact with sessions across available servers. It is a bridge only, not an orchestrator.

## Config

The optional user-supplied registry of servers. When present, it disables discovery. Secrets are referenced by environment variable name, never stored directly.

## Write gate

The condition that must hold before any write operation executes: global write enablement plus a per-session allowlist entry, `*` or `create` where applicable. No tool argument can satisfy it.

## Allowlisted session

A session explicitly permitted for write operations by config. Configured servers default to empty. The implicit `local` server allows all sessions.

## Audit log

Append-only local record of tool attempts, including denied writes.

## MCP Registry

The official metadata registry for publicly available MCP servers. It stores the `server.json` record and points clients at the npm package. It does not host the package.

## Registry metadata

The repository-root `server.json` file. Its `name` matches `mcpName` in `package.json`, and its version matches the npm release. Published versions are immutable.

## Read-only operation

An operation that lists or reads session state without mutating the target server.
