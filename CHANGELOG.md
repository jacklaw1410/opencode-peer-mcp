# Changelog

All notable changes to this project will be documented in this file.

This project adheres to [Semantic Versioning](https://semver.org/).

## [0.2.0](https://github.com/jacklaw1410/opencode-peer-mcp/compare/v0.1.0...v0.2.0) (2026-12-01)

### Features

- add local-first zero-config setup ([#64](https://github.com/jacklaw1410/opencode-peer-mcp/issues/64)) ([af01200](https://github.com/jacklaw1410/opencode-peer-mcp/commit/af01200c3e40a72acc819291889c2369b484350a))
- add MCP Registry metadata and publish runbook ([#65](https://github.com/jacklaw1410/opencode-peer-mcp/issues/65)) ([f828353](https://github.com/jacklaw1410/opencode-peer-mcp/commit/f8283538820c377758b9c817ddd1ed93cfe8de96))

### Bug Fixes

- **deps:** update dependency zod to v4 ([#56](https://github.com/jacklaw1410/opencode-peer-mcp/issues/56)) ([ae8f4ca](https://github.com/jacklaw1410/opencode-peer-mcp/commit/ae8f4caba0350ddfe4e430fa3261ab9f74c6037e))

## Unreleased

### Added

- Zero-config local use: when no config file exists, the bridge discovers the local OpenCode server from its service registration, probes it, and exposes it as `local`.
- `OPENCODE_PEER_MCP_LOCAL_URL` and `OPENCODE_PEER_MCP_LOCAL_PASSWORD` overrides for manually started local servers.

### Changed

- Server-addressed tools accept an omitted `server` argument when exactly one server is available.
- The public documentation now leads with same-machine cross-session use and treats cross-machine setup as optional.

### Removed

- Bearer auth support and `token_env`. OpenCode implements HTTP Basic auth only; config accepts `basic` or `none`.

## [0.1.0] - 2026-11-30

### Added

- Read-only MCP tools for listing configured servers and sessions, reading session details, status, messages, diffs, cross-server search, and comparison.
- Gated write tools for creating sessions, prompting, interrupting, and scheduling prompts.
- YAML server configuration with environment-referenced secrets, Basic/Bearer/none auth, per-server timeouts, and write allowlists.
- Append-only JSON audit log for write attempts, including denials.
- Reference documentation for architecture, configuration, tools, testing, deployment, evals, release, versioning, and troubleshooting.
- Tag-triggered release workflow with `release-it`, npm trusted publishing, and generated release notes.

### Changed

- Development toolchain moved to Bun built-ins.

[0.1.0]: https://github.com/jacklaw1410/opencode-peer-mcp/releases/tag/v0.1.0
