# Release

Releases are prepared locally with `release-it`, then published by a tag-triggered GitHub Actions workflow. After npm publishes, the same version is published to the [MCP Registry](https://modelcontextprotocol.io/registry). The full sequence is in [mcp-registry.md](mcp-registry.md).

## Prepare a release

Run:

```bash
bun run release
```

This command:

1. Reads Conventional Commits since the last tag.
2. Recommends the next `MAJOR`/`MINOR`/`PATCH` version.
3. Updates `CHANGELOG.md` and `package.json`.
4. Runs the `after:bump` hook, which copies the new version into `server.json`.
5. Commits the release notes, changelog, version bump, and MCP Registry metadata.
6. Creates an annotated `vX.Y.Z` tag.

It does not push. Review the result, then push the commit and tag:

```bash
git push --follow-tags
```

To set the version explicitly (for example the first release), pass it to the command:

```bash
bun run release 0.1.0
```

Commit messages drive the recommended version: `fix:` → `PATCH`, `feat:` → `MINOR`, `BREAKING CHANGE:` or `!` → `MAJOR`. Docs/test/chore commits do not trigger a release. Use `bun run release:dry` for a dry run.

## Tag workflow

Pushing a `v*` tag starts `.github/workflows/release.yml`:

1. **Validate** the tag format, `package.json` version match, annotated tag, and that the tag commit is on `main`.
2. **Verify** with Bun canary and OpenCode 2.4.2: install, typecheck, lint, format check, unit tests, build, and integration tests.
3. **Publish** `dist/` to npm with trusted publishing. Skips the publish when npm already serves the same version.
4. **Create** a GitHub Release using the matching `CHANGELOG.md` section and upload `dist/` assets. Reuses an existing release for the tag.
5. **Publish** `server.json` to the MCP Registry through the reusable `mcp-registry` workflow.

The release steps are rerunnable. A rerun skips already-published npm and GitHub release steps, then reaches the MCP Registry step.

## MCP Registry

The MCP Registry stores metadata and points at the npm package. It does not host code. `.github/workflows/mcp-registry.yml` owns publisher verification, npm readiness, GitHub OIDC, publish, and verification.

The workflow has two entry points:

- Automatic: the `mcp-registry` job in `.github/workflows/release.yml` calls it after npm and the GitHub Release succeed.
- Manual: run it with a release tag to recover a failed publish or publish MCP Registry metadata alone.

```bash
gh workflow run mcp-registry.yml -f tag=v0.2.0
gh run watch
```

The workflow:

1. Validates the tag, version match, annotated tag, and `main` ancestry.
2. Verifies and installs the pinned `mcp-publisher` release.
3. Polls the npm registry for up to 15 minutes until the version and `mcpName` are available.
4. Checks the MCP Registry record. An active matching version is skipped, so reruns are safe.
5. Validates `server.json`, authenticates with `mcp-publisher login github-oidc`, and publishes when the version is missing.
6. Waits for the MCP Registry record to become active and match `server.json`.

The workflow fails when an existing npm package or MCP Registry record has the same identifier but different metadata. Published MCP Registry versions are immutable, so fix the metadata in a new version.

`server.json` at the repository root is the MCP Registry record. Its `name` must equal `mcpName` in `package.json`, and both version fields must match the npm release. `bun run release` keeps the version fields aligned through the `after:bump` hook.

For metadata-only changes, use a prerelease MCP Registry version and leave the npm package version unchanged. See [mcp-registry.md](mcp-registry.md#version-rules) for manual publishes and version rules.

## Configuration

- `.release-it.json`: release preparation. Commits and tags, but does not push, publish npm, or create a GitHub Release. Its `after:bump` hook runs `scripts/sync-server-json-version.mjs`.
- `package.json`: `files: ["dist"]`, `mcpName`, `license`, `repository`, and `publishConfig.access: public`. `prepack` builds `dist/` so packed artifacts contain the entry point.
- `server.json`: MCP Registry metadata for the stdio npm package.
- `.github/workflows/release.yml`: tag verification, npm publish, GitHub Release, and the automatic MCP Registry publish.
- `.github/workflows/mcp-registry.yml`: reusable MCP Registry publish with manual dispatch.
- `scripts/npm-release.mjs`: npm readiness check and 15-minute wait.
- `scripts/mcp-registry-release.mjs`: MCP Registry state check and post-publish verification.

## npm trusted publishing setup

The release job does not use an `NPM_TOKEN`. It authenticates to npm with OpenID Connect (OIDC) trusted publishing.

On [npmjs.com](https://www.npmjs.com), open the package settings for `opencode-peer-mcp` and add a GitHub Actions trusted publisher:

| Field                | Value               |
| -------------------- | ------------------- |
| Organization or user | `jacklaw1410`       |
| Repository           | `opencode-peer-mcp` |
| Workflow filename    | `release.yml`       |
| Allowed action       | `npm publish`       |

The workflow must run on GitHub-hosted runners. The release job grants `id-token: write`, which npm exchanges for a short-lived publish token. npm also generates provenance automatically for this public package.

npm requires npm CLI 11.5.1+ and Node 22.14.0+. The workflow uses Node 26 and `actions/setup-node@v7` without `registry-url`.

## Rules

- Do not hand-edit `CHANGELOG.md` version sections, `package.json` version, or `server.json` versions during a normal release; `bun run release` owns them.
- Do not retag or modify a published version. Use a new version instead.
- The tag must be annotated and point at a commit on `main`.
- Do not publish MCP Registry metadata before npm serves the matching package version. The MCP Registry workflow polls npm for up to 15 minutes.
- Release and MCP Registry workflows are safe to rerun. They skip matching npm versions and GitHub releases, and skip an active matching MCP Registry version.
- Published MCP Registry metadata is immutable. Publish a new version or use `mcp-publisher status` to deprecate an old one.
