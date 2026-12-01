# Glossary

## Server

An OpenCode instance the peer MCP can address. Either configured in `servers.yaml` with a user-supplied `server_id`, or the implicit `local` server discovered on this machine when no config file exists.

## Local server

The implicit server with id `local`. Available only when no config file exists. Discovered from OpenCode's service registration or the `OPENCODE_PEER_MCP_LOCAL_URL` and `OPENCODE_PEER_MCP_LOCAL_PASSWORD` overrides, then probed before use.

## Discovery

The startup path that finds the local server when no config file exists. Reads the service registration or local environment overrides, probes the server, and starts with no servers on failure.

## Session

An OpenCode session. Addressed externally as `server_id/session_id`. OpenCode sessions do not natively communicate with each other.

## Peer bridge

The external MCP role of this project: list, read, compare, and optionally interact with sessions across available servers. It is a bridge only, not an orchestrator.

## Config

The optional user-supplied registry of servers. When present, it disables discovery. Secrets are referenced by environment variable name, never stored directly.

## Auth mode

How the peer MCP authenticates to a server. Supports `basic` and `none`. Basic auth uses the fixed username `opencode` and an HTTP Basic password.

## Server argument

The optional `server` parameter on server-addressed tools. Omitted when exactly one server is available; required when multiple servers are available.

## Write gate

The condition that must hold before any write operation executes: global write enablement plus a per-session allowlist entry, `*` or `create` where applicable, or the caller's `allowed: true` argument.

## Allowlisted session

A session explicitly permitted for write operations by config or tool argument. Default empty. The implicit `local` server starts with an empty allowlist.

## Audit log

Append-only local record of tool attempts, including denied writes.

## Read-only operation

An operation that lists or reads session state without mutating the target server.
