# Changelog

All notable changes to this project will be documented in this file.

This project adheres to [Semantic Versioning](https://semver.org/).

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
