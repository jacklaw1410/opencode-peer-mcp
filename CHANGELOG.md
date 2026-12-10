# Changelog

All notable changes to this project will be documented in this file.

This project adheres to [Semantic Versioning](https://semver.org/).

## [0.4.0](https://github.com/jacklaw1410/opencode-peer-mcp/compare/v0.3.0...v0.4.0) (2026-12-10)

### Features

- **session_prompt:** add create-and-prompt ([#81](https://github.com/jacklaw1410/opencode-peer-mcp/issues/81)) ([9e2abf8](https://github.com/jacklaw1410/opencode-peer-mcp/commit/9e2abf8ffa486a89e95854b74bd10c37a199e03f)), references [#83](https://github.com/jacklaw1410/opencode-peer-mcp/issues/83)
- **session_update:** add existing-session directory and model updates ([#84](https://github.com/jacklaw1410/opencode-peer-mcp/issues/84)) ([d069d1a](https://github.com/jacklaw1410/opencode-peer-mcp/commit/d069d1ad1d1740aec0b76c2a91da26a3095240e4))

### Bug Fixes

- place created sessions in the requested directory ([#77](https://github.com/jacklaw1410/opencode-peer-mcp/issues/77)) ([ba1a031](https://github.com/jacklaw1410/opencode-peer-mcp/commit/ba1a031d0802fb81c171062f13696a2c4c528ac9))

## [0.3.0](https://github.com/jacklaw1410/opencode-peer-mcp/compare/v0.2.0...v0.3.0) (2026-12-06)

### ⚠ BREAKING CHANGES

- callers can no longer pass `allowed: true` to bypass the server allowlist. Configured servers must list the session id or `*`.

  - test: remove cases for deleted allowed argument

  ***

### Features

- sign outgoing peer prompts ([#72](https://github.com/jacklaw1410/opencode-peer-mcp/issues/72)) ([fdc03f7](https://github.com/jacklaw1410/opencode-peer-mcp/commit/fdc03f7d12639ef1640ee96e1c9d5ce1f3c2999f))

### Bug Fixes

- remove caller write override from write tools ([#76](https://github.com/jacklaw1410/opencode-peer-mcp/issues/76))
- state sessions_list search matches titles only ([#74](https://github.com/jacklaw1410/opencode-peer-mcp/issues/74)) ([acd1429](https://github.com/jacklaw1410/opencode-peer-mcp/commit/acd14290f1ae2cc6d9887b99ed4b57d2ad5f83c9)), closes [#71](https://github.com/jacklaw1410/opencode-peer-mcp/issues/71)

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
