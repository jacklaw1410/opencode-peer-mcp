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
5. Commits the release notes, changelog, version bump, and registry metadata.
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
3. **Publish** `dist/` to npm with trusted publishing.
4. **Create** a GitHub Release using the matching `CHANGELOG.md` section and upload `dist/` assets.

## MCP Registry

The registry stores metadata and points at the npm package. It does not host code. A release is not complete until the registry record exists for the npm version.

After the tag workflow succeeds, follow [mcp-registry.md](mcp-registry.md):

1. Validate `server.json` with `mcp-publisher validate`.
2. Authenticate with `mcp-publisher login github`.
3. Publish with `mcp-publisher publish`.
4. Verify the name, version, package, and transport through the registry API.

`server.json` at the repository root is the registry record. Its `name` must equal `mcpName` in `package.json`, and both version fields must match the npm release. `bun run release` keeps the version fields aligned through the `after:bump` hook. Do not publish registry metadata until npm serves the matching package version.

Registry versions are immutable. Each publication needs a new version. For metadata-only changes, use a prerelease registry version and leave the npm package version unchanged. See [mcp-registry.md](mcp-registry.md#version-rules).

## Configuration

- `.release-it.json`: release preparation. Commits and tags, but does not push, publish npm, or create a GitHub Release. Its `after:bump` hook runs `scripts/sync-server-json-version.mjs`.
- `package.json`: `files: ["dist"]`, `mcpName`, `license`, `repository`, and `publishConfig.access: public`. `prepack` builds `dist/` so packed artifacts contain the entry point.
- `server.json`: MCP Registry metadata for the stdio npm package.
- `.github/workflows/release.yml`: tag verification, npm publish, and GitHub Release.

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
- Do not publish registry metadata before npm serves the matching package version.
- Published registry metadata is immutable. Publish a new version or use `mcp-publisher status` to deprecate an old one.
