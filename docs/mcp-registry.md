# MCP Registry

Publishes npm package metadata to the [MCP Registry](https://modelcontextprotocol.io/registry). The registry stores metadata and points clients at the npm package. It does not host code.

`.github/workflows/release.yml` publishes the registry record on each `v*` tag. Use this guide to verify the release, recover a failed publish, or publish a metadata-only update. The release order is version bump, npm publish, registry publish, verification.

## Setup

The release workflow uses GitHub OIDC and needs no secret. The following setup is only for manual recovery and metadata-only publishes. Install the publisher:

```bash
curl -fsSL "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_$(uname -s | tr '[:upper:]' '[:lower:]')_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/').tar.gz" | tar xz mcp-publisher
sudo mv mcp-publisher /usr/local/bin/
```

Authenticate once. GitHub login grants the `io.github.jacklaw1410/` namespace.

```bash
mcp-publisher login github
```

The npm side uses trusted publishing and needs no `NPM_TOKEN`. See [release.md](release.md#npm-trusted-publishing-setup).

## Publish

### 1. Version bump

Start from a clean `main` that matches `origin/main`:

```bash
git switch main
git pull --ff-only
bun install
bun run release
```

`bun run release` updates `package.json`, `CHANGELOG.md`, and the release commit and tag. The `after:bump` hook runs `scripts/sync-server-json-version.mjs` and updates `server.json` and its npm package entry.

Check the release:

```bash
git show --stat HEAD
git show HEAD:server.json
```

`server.json` must have the same version as `package.json`, and its `name` must equal `mcpName`. Check the packed artifact before pushing the tag:

```bash
npm pack
tar -tzf opencode-peer-mcp-<version>.tgz | grep -E '^package/(dist/index\.js|package\.json)$'
tar -xzOf opencode-peer-mcp-<version>.tgz package/package.json | jq -r .mcpName
```

The last command must print `io.github.jacklaw1410/opencode-peer-mcp`. Install the packed artifact and start it:

```bash
tmp="$(mktemp -d)"
npm install --prefix "$tmp" ./opencode-peer-mcp-<version>.tgz
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1.0.0"}}}' \
  | "$tmp/node_modules/.bin/opencode-peer-mcp"
rm -rf "$tmp" opencode-peer-mcp-<version>.tgz
```

The server returns an `initialize` result. A warning and no servers are expected when no config file or local OpenCode server is available.

Push the release commit and annotated tag:

```bash
git push --follow-tags
```

### 2. npm publish

The tag starts `.github/workflows/release.yml`. The workflow validates the release, runs the test suite, builds `dist/`, publishes to npm, and creates the GitHub Release. The `mcp-registry` job then runs.

```bash
gh run watch
npm view "opencode-peer-mcp@<version>" version mcpName --json
```

Both values must match `server.json`.

### 3. Registry publish

The `mcp-registry` job publishes registry metadata after the GitHub Release. It uses GitHub OIDC and needs no secret. The job:

1. Verifies and installs the pinned `mcp-publisher` release.
2. Waits for the npm version.
3. Validates `server.json`.
4. Authenticates with `mcp-publisher login github-oidc`.
5. Publishes with `mcp-publisher publish`.

The registry reads `mcpName` from the published npm package. A missing or stale npm version fails this step. Rerun the failed job after npm is available, or use the manual procedure below.

### 4. Verify through the registry API

```bash
curl -fsS "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.jacklaw1410%2Fopencode-peer-mcp" \
  | jq '.servers[] | {
      name: .server.name,
      version: .server.version,
      status: ._meta["io.modelcontextprotocol.registry/official"].status,
      packages: .server.packages
    }'
```

Check the exact name, released version, `active` status, npm package version, and `stdio` transport. Wait and retry if the entry is missing.

## Manual registry publish

Use this after a failed workflow publish or for a metadata-only change. Confirm npm serves the matching package version first.

```bash
mcp-publisher validate server.json
mcp-publisher login github
mcp-publisher publish
```

## Version rules

- Each registry publication needs a version that has never been published before.
- Published metadata is immutable. Do not edit or reuse a published version.
- For a metadata-only change, use a prerelease registry version. For example, keep `packages[0].version` at `0.1.0` and set the top-level version to `0.1.0-1`. Use the manual procedure above instead of a full npm release.
- A prerelease sorts before the matching final version and is not marked latest.
- Deprecate old versions instead of editing them:

  ```bash
  mcp-publisher status --status deprecated \
    --message "Upgrade to <version>" \
    io.github.jacklaw1410/opencode-peer-mcp <old-version>
  ```

- Use `--status deleted` only for a security or safety problem. The record stays in the registry with the new status.

## Troubleshooting

| Symptom                                             | Cause                                                              | Fix                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `Registry validation failed for package`            | npm does not serve `mcpName`, or the version is not published yet. | Wait for npm. Confirm with `npm view`, then publish again.                      |
| `You do not have permission to publish this server` | The GitHub account does not own `io.github.jacklaw1410`.           | Log in with the correct account.                                                |
| `Invalid or expired Registry JWT token`             | The login session expired.                                         | Run `mcp-publisher login github` again.                                         |
| npm workflow fails before publish                   | Tests, tag, or version validation failed.                          | Fix the cause and release a new version. Do not move the tag.                   |
| `mcp-registry` job fails                            | npm propagation, OIDC, or package ownership check failed.          | Confirm with `npm view`, check the log, then rerun the job or publish manually. |
| Registry lists an old version                       | The query matched an earlier record, or the new publish failed.    | Query by exact name and inspect the version and package entries.                |
